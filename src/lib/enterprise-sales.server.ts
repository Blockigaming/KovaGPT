import type Stripe from "stripe";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdministrator } from "./administrator.server";
import { requireVerifiedUser } from "./api-auth.server";
import { readAccountIdentity } from "./account-identity.server.mjs";
import { isCrossSiteMutation } from "./auth-security.mjs";
import { readBoundedJsonObject, BoundedJsonError } from "./bounded-json.server.mjs";
import { consumeApplicationRateLimit } from "./distributed-rate-limit.server";
import {
  enterpriseOfferSchema,
  enterprisePlanSchema,
  enterprisePrice,
  supportsEnterpriseOverage,
} from "./enterprise-sales-plan";
import { createStripeClient, type StripeEnv, type VerifiedStripeEvent } from "./stripe.server";
import { loose } from "./supabase-loose";
import {
  overageInvoiceMatches,
  overageInvoicePaymentAt,
  overageInvoicePriorStates,
  overageSendAllowed,
  paidEnterprisePeriod,
  recoverOverageInvoice,
} from "./enterprise-invoice-policy.mjs";
import {
  enterpriseBillingAllowed,
  type EnterpriseBillingSummary,
} from "./enterprise-billing-access";

const responses = () => loose(supabaseAdmin);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu;
const states = [
  "submitted",
  "reviewing",
  "negotiating",
  "offered",
  "accepted",
  "awaiting_payment",
  "active",
  "suspended",
  "canceled",
  "rejected",
];
const requestFields = "id,email,organization_name,contact_name,details,created_at,email_status";
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

function identityOf(value: unknown) {
  return typeof value === "string"
    ? value
    : value && typeof value === "object" && "id" in value
      ? value.id
      : null;
}
function statusError(status: number, code: string) {
  return Object.assign(new Error(code), { status });
}
function billingEnvironment(): StripeEnv {
  const env = process.env.KOVA_ENTERPRISE_STRIPE_ENV;
  if (env === "sandbox") return env;
  if (env === "live" && process.env.KOVA_ENTERPRISE_LIVE_BILLING === "true") return env;
  throw statusError(503, "enterprise_billing_unavailable");
}
export function enterpriseSalesOrigin() {
  const url = new URL(process.env.KOVA_ENTERPRISE_PUBLIC_ORIGIN ?? "https://kovagpt.com");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("enterprise_origin");
  return url.origin;
}
async function transition(
  requestId: string,
  revision: number,
  action: string,
  actor: string | null,
  payload: object,
) {
  const { data, error } = await responses()
    .rpc("kova_enterprise_sales_apply", {
      p_request: requestId,
      p_revision: revision,
      p_action: action,
      p_actor: actor,
      p_payload: payload,
    })
    .abortSignal(AbortSignal.timeout(10_000));
  if (error) {
    if (error.code === "40001") throw statusError(409, "enterprise_revision_changed");
    if (error.code === "42501") throw statusError(403, "enterprise_sales_forbidden");
    if (error.code === "22023") throw statusError(409, "enterprise_sales_transition_unavailable");
    throw statusError(503, "enterprise_sales_unavailable");
  }
  return data;
}
async function proposalForAccount(proposalId: string, userId: string) {
  const result = await responses()
    .from("kova_enterprise_sales")
    .select(`*, request:kova_enterprise_requests(${requestFields})`)
    .eq("proposal_id", proposalId)
    .maybeSingle();
  if (result.error) throw statusError(503, "enterprise_sales_unavailable");
  const row = result.data;
  if (
    !row ||
    !["offered", "accepted", "awaiting_payment", "active", "suspended", "canceled"].includes(
      row.state,
    )
  )
    throw statusError(404, "enterprise_proposal_unavailable");
  const account = await readAccountIdentity(supabaseAdmin, userId);
  if (
    !account ||
    account.email.toLowerCase() !== row.request.email.toLowerCase() ||
    (row.accepted_owner && row.accepted_owner !== userId)
  )
    throw statusError(404, "enterprise_proposal_unavailable");
  return row;
}
function address(path: string, proposalId: string) {
  const url = new URL(path, enterpriseSalesOrigin());
  url.searchParams.set("proposal", proposalId);
  return url.href;
}

async function openCheckout(
  row: Awaited<ReturnType<typeof proposalForAccount>>,
  userId: string,
): Promise<{ url: string }> {
  const env = billingEnvironment();
  const stripe = createStripeClient(env);
  if (row.state === "awaiting_payment") {
    if (row.stripe_environment !== env || !row.checkout_id)
      throw statusError(409, "enterprise_checkout_pending");
    const old = await stripe.checkout.sessions.retrieve(row.checkout_id);
    if (old.status === "expired") {
      const reset = await transition(row.request_id, row.revision, "checkout_expired", userId, {
        checkoutId: old.id,
      });
      return openCheckout({ ...row, ...reset }, userId);
    }
    if (old.status !== "open" || !old.url) throw statusError(409, "enterprise_checkout_pending");
    return { url: old.url };
  }
  if (row.state !== "accepted") throw statusError(409, "enterprise_proposal_not_accepted");
  const plan = enterprisePlanSchema.parse(row.plan);
  const amountCents = enterprisePrice(plan);
  if (
    amountCents < 100 ||
    (plan.overages.length &&
      (process.env.KOVA_ENTERPRISE_METERING_ENABLED !== "true" ||
        !supportsEnterpriseOverage(plan))) ||
    amountCents !== row.amount_cents
  )
    throw statusError(409, "enterprise_contract_billing_required");
  const binding = {
    kovaEnterpriseProposal: row.proposal_id,
    kovaEnterpriseRequest: row.request_id,
  };
  const landing = address("/enterprise-sales", row.proposal_id);
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer_email: row.request.email,
      client_reference_id: row.proposal_id,
      metadata: binding,
      subscription_data: {
        metadata: binding,
        ...(plan.trialDays ? { trial_period_days: plan.trialDays } : {}),
      },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: plan.currency,
            unit_amount: amountCents,
            recurring: { interval: plan.interval },
            product_data: { name: plan.name },
          },
        },
      ],
      success_url: landing,
      cancel_url: landing,
    },
    { idempotencyKey: `kova-enterprise:${env}:${row.proposal_id}:${row.revision}` },
  );
  if (session.status !== "open" || !session.url || session.livemode !== (env === "live"))
    throw statusError(503, "enterprise_checkout_unavailable");
  try {
    await transition(row.request_id, row.revision, "checkout", userId, {
      checkoutId: session.id,
      environment: env,
    });
  } catch (error) {
    const current = await proposalForAccount(row.proposal_id, userId);
    if (current.checkout_id !== session.id) throw error;
  }
  return { url: session.url };
}

async function draftOverageInvoice(requestId: string, periodId: string) {
  if (!uuid.test(periodId) || process.env.KOVA_ENTERPRISE_METERING_ENABLED !== "true")
    throw statusError(409, "enterprise_overage_unavailable");
  // The normal live billing gate applies even though this action creates only a draft.
  const environment = billingEnvironment();
  const { data: period, error } = await responses().rpc("claim_enterprise_overage_invoice", {
    p_request: requestId,
    p_period: periodId,
  });
  if (error?.code === "40001") throw statusError(409, "enterprise_overage_pending_usage");
  if (error || !period || period.stripe_environment !== environment)
    throw statusError(409, "enterprise_overage_unavailable");
  const amount = period.invoice_amount_cents;
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw statusError(503, "enterprise_overage_invalid_amount");
  if (amount === 0) return { state: "no_overage" as const };
  const stripe = createStripeClient(environment);
  // Once the safe retry window expires, look for an existing invoice by its
  // exact contractual binding. Never issue a new invoice for an uncertain claim.
  const retryWindow = 20 * 60 * 60 * 1000;
  const claimedAt = Date.parse(period.invoice_requested_at);
  const elapsed = Date.now() - claimedAt;
  if (!Number.isFinite(elapsed) || elapsed < 0)
    throw statusError(409, "enterprise_overage_reconciliation_required");
  const fresh = elapsed < retryWindow;
  const invoice = period.stripe_invoice_id
    ? await stripe.invoices.retrieve(period.stripe_invoice_id)
    : !fresh
      ? recoverOverageInvoice(
          await stripe.invoices.list({
            customer: period.stripe_customer_id,
            collection_method: "send_invoice",
            created: {
              gte: Math.floor(claimedAt / 1000) - 60,
              lte: Math.ceil((claimedAt + retryWindow) / 1000) + 60,
            },
            limit: 100,
          }),
          period,
          environment,
        )
      : await stripe.invoices.create(
          {
            customer: period.stripe_customer_id,
            currency: "usd",
            auto_advance: false,
            collection_method: "send_invoice",
            days_until_due: period.invoice_due_days,
            pending_invoice_items_behavior: "exclude",
            metadata: { kovaEnterpriseOveragePeriod: periodId, kovaEnterpriseRequest: requestId },
          },
          { idempotencyKey: `kova-enterprise-overage-invoice:${periodId}` },
        );
  if (!invoice) throw statusError(409, "enterprise_overage_reconciliation_required");
  const paidAt = overageInvoicePaymentAt(invoice, amount);
  if (!invoice.status || (invoice.status === "paid" && !paidAt))
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
  if (
    invoice.status !== "draft" &&
    !overageInvoiceMatches(invoice, { ...period, stripe_invoice_id: invoice.id }, environment)
  )
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");

  if (
    invoice.metadata?.kovaEnterpriseOveragePeriod !== periodId ||
    invoice.metadata?.kovaEnterpriseRequest !== requestId ||
    identityOf(invoice.customer) !== period.stripe_customer_id ||
    invoice.livemode !== (environment === "live")
  )
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
  if (!period.stripe_invoice_id) {
    const saved = await responses()
      .from("enterprise_overage_periods")
      .update({
        stripe_invoice_id: invoice.id,
        stripe_invoice_status: invoice.status,
        stripe_paid_at: paidAt,
      })
      .eq("id", periodId)
      .is("stripe_invoice_id", null)
      .select("stripe_invoice_id")
      .maybeSingle();
    if (saved.error) throw statusError(503, "enterprise_overage_unavailable");
    if (!saved.data) {
      const recorded = await responses()
        .from("enterprise_overage_periods")
        .select("stripe_invoice_id")
        .eq("id", periodId)
        .maybeSingle();
      if (recorded.error || recorded.data?.stripe_invoice_id !== invoice.id)
        throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
    }
  }
  if (invoice.status !== "draft") {
    const prior = overageInvoicePriorStates(invoice.status);
    if (!prior.length) throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
    const saved = await responses()
      .from("enterprise_overage_periods")
      .update({ stripe_invoice_status: invoice.status, stripe_paid_at: paidAt })
      .eq("id", periodId)
      .eq("stripe_invoice_id", invoice.id)
      .in("stripe_invoice_status", prior);
    if (saved.error) throw statusError(503, "enterprise_overage_unavailable");
    return { state: invoice.status, invoiceId: invoice.id };
  }
  const alreadyBilled =
    !invoice.lines.has_more &&
    invoice.lines.data.length === 1 &&
    invoice.lines.data[0].metadata?.kovaEnterpriseOveragePeriod === periodId &&
    invoice.lines.data[0].amount === amount;
  if (!alreadyBilled) {
    if (!fresh) throw statusError(409, "enterprise_overage_reconciliation_required");
    if (invoice.lines.has_more || invoice.lines.data.length)
      throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
    await stripe.invoiceItems.create(
      {
        customer: period.stripe_customer_id,
        invoice: invoice.id,
        currency: "usd",
        amount,
        description: "Enterprise workspace usage overage",
        metadata: { kovaEnterpriseOveragePeriod: periodId },
      },
      { idempotencyKey: `kova-enterprise-overage-line:${periodId}` },
    );
  }
  return { state: "draft" as const, invoiceId: invoice.id };
}
async function finalizeOverageInvoice(requestId: string, periodId: string) {
  // Verify or repair the single contractual line before finalizing. Collection is
  // manual through Stripe and finalization never attempts a payment or sends mail.
  const draft = await draftOverageInvoice(requestId, periodId);
  if (draft.state !== "draft" || !draft.invoiceId) return draft;
  const environment = billingEnvironment();
  const stripe = createStripeClient(environment);
  const invoice = await stripe.invoices.retrieve(draft.invoiceId);
  const { data: period, error } = await responses()
    .from("enterprise_overage_periods")
    .select(
      "id,request_id,invoice_amount_cents,stripe_invoice_id,stripe_customer_id,stripe_environment",
    )
    .eq("request_id", requestId)
    .eq("id", periodId)
    .maybeSingle();
  if (error || !overageInvoiceMatches(invoice, period, environment))
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
  const result =
    invoice.status === "draft"
      ? await stripe.invoices.finalizeInvoice(
          invoice.id,
          { auto_advance: false },
          {
            idempotencyKey: `kova-enterprise-overage-finalize:${periodId}`,
          },
        )
      : invoice;
  const paidAt = overageInvoicePaymentAt(result, invoice.total);
  if (
    !result.status ||
    (result.status === "paid" && !paidAt) ||
    !overageInvoiceMatches(result, period, environment)
  )
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
  const saved = await responses()
    .from("enterprise_overage_periods")
    .update({ stripe_invoice_status: result.status, stripe_paid_at: paidAt })
    .eq("id", periodId)
    .eq("stripe_invoice_id", result.id)
    .eq("stripe_invoice_status", "draft");
  if (saved.error) throw statusError(503, "enterprise_overage_unavailable");
  return { state: result.status, invoiceId: result.id };
}

async function sendOverageInvoice(requestId: string, periodId: string) {
  if (!uuid.test(periodId) || process.env.KOVA_ENTERPRISE_METERING_ENABLED !== "true")
    throw statusError(409, "enterprise_overage_unavailable");
  const environment = billingEnvironment();
  const db = responses();
  const readPeriod = () =>
    db
      .from("enterprise_overage_periods")
      .select("*")
      .eq("request_id", requestId)
      .eq("id", periodId)
      .maybeSingle();
  const result = await readPeriod();
  if (result.error) throw statusError(503, "enterprise_overage_unavailable");
  let period = result.data;
  if (!period?.stripe_invoice_id || period.stripe_environment !== environment)
    throw statusError(409, "enterprise_overage_unavailable");

  const stripe = createStripeClient(environment);
  const invoice = await stripe.invoices.retrieve(period.stripe_invoice_id);
  if (!overageInvoiceMatches(invoice, period, environment))
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
  if (period.stripe_send_accepted_at)
    return { state: invoice.status, invoiceId: invoice.id, sendAccepted: true };
  if (invoice.status !== "open" || !overageSendAllowed(period))
    throw statusError(409, "enterprise_overage_send_unavailable");

  // Freeze the first attempt before contacting Stripe. A retry after the
  // idempotency window must be reconciled rather than risking a second email.
  if (!period.invoice_send_requested_at) {
    const claim = await db
      .from("enterprise_overage_periods")
      .update({ invoice_send_requested_at: new Date().toISOString() })
      .eq("id", periodId)
      .eq("request_id", requestId)
      .eq("stripe_invoice_id", invoice.id)
      .eq("stripe_invoice_status", "open")
      .is("invoice_send_requested_at", null)
      .is("stripe_send_accepted_at", null)
      .select("*")
      .maybeSingle();
    if (claim.error) throw statusError(503, "enterprise_overage_unavailable");
    if (claim.data) period = claim.data;
    else {
      const current = await readPeriod();
      if (current.error || !current.data) throw statusError(503, "enterprise_overage_unavailable");
      period = current.data;
    }
  }
  if (period.stripe_send_accepted_at)
    return { state: invoice.status, invoiceId: invoice.id, sendAccepted: true };
  if (!overageSendAllowed(period))
    throw statusError(409, "enterprise_overage_reconciliation_required");
  const currentInvoice = await stripe.invoices.retrieve(invoice.id);
  if (
    currentInvoice.status !== "open" ||
    !overageInvoiceMatches(currentInvoice, period, environment)
  )
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");

  // Sending a manual invoice is separate from collecting a payment.
  const sent = await stripe.invoices.sendInvoice(
    invoice.id,
    {},
    { idempotencyKey: `kova-enterprise-overage-send:${periodId}` },
  );
  if (!overageInvoiceMatches(sent, period, environment))
    throw statusError(409, "enterprise_overage_invoice_binding_mismatch");
  const saved = await db
    .from("enterprise_overage_periods")
    .update({ stripe_send_accepted_at: new Date().toISOString() })
    .eq("id", periodId)
    .eq("request_id", requestId)
    .eq("stripe_invoice_id", sent.id)
    .is("stripe_send_accepted_at", null);
  if (saved.error) throw statusError(503, "enterprise_overage_unavailable");
  return { state: sent.status, invoiceId: sent.id, sendAccepted: true };
}

async function readOrganizationBilling(request: Request, organizationId: string) {
  if (request.method !== "GET") return reply({ error: "enterprise_billing_read_only" }, 405);
  const caller = await requireVerifiedUser(request);
  if (caller instanceof Response) return caller;
  const allowance = await consumeApplicationRateLimit({
    identity: `user:${caller.userId}`,
    action: "enterprise_organization_billing",
    limit: 30,
    windowSeconds: 60,
  });
  if (!allowance.allowed)
    return reply({ error: "enterprise_rate_limited" }, allowance.status === "limited" ? 429 : 503);

  const db = loose(caller.supabaseAdmin);
  const readScope = () =>
    db
      .rpc("read_enterprise_organization_scope", {
        p_actor: caller.userId,
        p_organization_id: organizationId,
      })
      .abortSignal(AbortSignal.timeout(10_000));
  const readContract = () =>
    db
      .from("enterprise_workspace_contracts")
      .select("organization_id,state,plan,revision,valid_until")
      .eq("organization_id", organizationId)
      .maybeSingle();

  const scope = await readScope();
  if (scope.error) throw statusError(503, "enterprise_billing_unavailable");
  if (
    !enterpriseBillingAllowed(scope.data, organizationId, {
      features: { billing: true },
      administration: ["billing"],
    })
  )
    throw statusError(403, "enterprise_billing_forbidden");

  const contract = await readContract();
  if (contract.error) throw statusError(503, "enterprise_billing_unavailable");
  const plan = enterprisePlanSchema.safeParse(contract.data?.plan);
  if (
    !plan.success ||
    contract.data?.state !== "active" ||
    !enterpriseBillingAllowed(scope.data, organizationId, plan.data.entitlements)
  )
    throw statusError(403, "enterprise_billing_forbidden");

  const sale = await db
    .from("kova_enterprise_sales")
    .select(
      "request_id,proposal_id,accepted_owner,state,amount_cents,stripe_environment,stripe_customer_id,stripe_subscription_id",
    )
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (sale.error) throw statusError(503, "enterprise_billing_unavailable");
  const row = sale.data;
  if (!row || row.state !== "active" || row.amount_cents !== enterprisePrice(plan.data))
    throw statusError(409, "enterprise_billing_unavailable");

  const history = await db
    .from("enterprise_overage_periods")
    .select(
      "period_end,invoice_amount_cents,stripe_invoice_status,stripe_paid_at,invoice_breakdown",
    )
    .eq("organization_id", organizationId)
    .eq("request_id", row.request_id)
    .lte("period_end", new Date().toISOString())
    .order("period_end", { ascending: false })
    .limit(24);
  if (history.error) throw statusError(503, "enterprise_billing_unavailable");

  // Recheck authorization and the contract revision before disclosing financial data.
  const [currentScope, currentContract] = await Promise.all([readScope(), readContract()]);
  if (currentScope.error || currentContract.error)
    throw statusError(503, "enterprise_billing_unavailable");
  if (
    currentContract.data?.revision !== contract.data.revision ||
    currentContract.data?.state !== "active" ||
    !enterpriseBillingAllowed(currentScope.data, organizationId, plan.data.entitlements)
  )
    throw statusError(403, "enterprise_billing_forbidden");

  const purchaser =
    row.accepted_owner === caller.userId &&
    currentScope.data[0].role === "owner" &&
    row.stripe_customer_id &&
    row.stripe_subscription_id &&
    typeof row.proposal_id === "string" &&
    uuid.test(row.proposal_id);
  const summary: EnterpriseBillingSummary = {
    organizationId,
    state: contract.data.state,
    amountCents: row.amount_cents,
    currency: plan.data.currency,
    interval: plan.data.interval,
    validUntil: contract.data.valid_until,
    apiCreditsCents: plan.data.entitlements.apiCredits,
    spendingCapCents: plan.data.entitlements.spendCapCents,
    // Existing quote route verifies the original purchaser and email again.
    portalProposal: purchaser ? row.proposal_id : null,
    environment: row.stripe_environment,
    overages: (history.data ?? []).map(
      (period: {
        period_end: string;
        invoice_amount_cents: number | null;
        stripe_invoice_status: EnterpriseBillingSummary["overages"][number]["status"];
        stripe_paid_at: string | null;
        invoice_breakdown: EnterpriseBillingSummary["overages"][number]["breakdown"];
      }) => ({
        periodEnd: period.period_end,
        amountCents: period.invoice_amount_cents,
        status: period.stripe_invoice_status,
        paidAt: period.stripe_paid_at,
        breakdown: period.invoice_breakdown,
      }),
    ),
  };
  return reply(summary);
}

export async function handleEnterpriseSales(request: Request) {
  const url = new URL(request.url);
  const proposal = url.searchParams.get("proposal");
  const requestId = url.searchParams.get("request");
  const organizationId = url.searchParams.get("organization");
  if (
    (proposal && !uuid.test(proposal)) ||
    (requestId && !uuid.test(requestId)) ||
    (organizationId !== null &&
      (!uuid.test(organizationId) || proposal !== null || requestId !== null))
  )
    return reply({ error: "enterprise_invalid_identifier" }, 400);
  if (request.method === "POST" && isCrossSiteMutation(request))
    return reply({ error: "cross_site_request_blocked" }, 403);
  try {
    if (organizationId) return await readOrganizationBilling(request, organizationId);
    if (proposal) {
      const caller = await requireVerifiedUser(request);
      if (caller instanceof Response) return caller;
      const row = await proposalForAccount(proposal, caller.userId);
      if (request.method === "GET") {
        return reply({
          proposal: {
            id: row.proposal_id,
            state: row.state,
            revision: row.revision,
            plan: row.plan,
            amountCents: row.amount_cents,
            organizationId: row.organization_id,
            onlineBilling: Boolean(row.stripe_customer_id),
          },
        });
      }
      const allowance = await consumeApplicationRateLimit({
        identity: `user:${caller.userId}`,
        action: "enterprise_proposal_action",
        limit: 15,
        windowSeconds: 60,
      });
      if (!allowance.allowed)
        return reply(
          { error: "enterprise_rate_limited" },
          allowance.status === "limited" ? 429 : 503,
        );
      const body = await readBoundedJsonObject(request, 1024);
      if (body.action === "checkout") return reply(await openCheckout(row, caller.userId));
      if (body.action === "billing_portal") {
        const env = billingEnvironment();
        if (
          row.stripe_environment !== env ||
          !row.stripe_customer_id ||
          row.accepted_owner !== caller.userId
        )
          return reply({ error: "enterprise_billing_unavailable" }, 409);
        const session = await createStripeClient(env).billingPortal.sessions.create({
          customer: row.stripe_customer_id,
          return_url: address("/enterprise-sales", row.proposal_id),
        });
        return reply({ url: session.url });
      }
      if (body.action !== "accept" || body.revision !== row.revision)
        return reply({ error: "enterprise_revision_changed" }, 409);
      await transition(row.request_id, row.revision, "accept", caller.userId, {});
      return reply({ accepted: true });
    }
    const authorization = await requireAdministrator(request);
    if ("response" in authorization) return authorization.response;
    const owner = authorization.caller;
    if (!owner.emailVerified) return reply({ error: "enterprise_sales_forbidden" }, 403);
    if (request.method === "GET") {
      if (requestId) {
        const [details, history, overages] = await Promise.all([
          responses()
            .from("kova_enterprise_requests")
            .select(
              `${requestFields},sales:kova_enterprise_sales(*,quoteEmails:kova_enterprise_quote_emails(proposal_id,state))`,
            )
            .eq("id", requestId)
            .maybeSingle(),
          responses()
            .from("kova_enterprise_sales_history")
            .select("id,action,actor,private_note,created_at")
            .eq("request_id", requestId)
            .order("id", { ascending: false })
            .limit(100),
          responses()
            .from("enterprise_overage_periods")
            .select(
              "id,period_end,invoice_amount_cents,stripe_invoice_id,stripe_invoice_status,invoice_send_requested_at,stripe_send_accepted_at",
            )
            .eq("request_id", requestId)
            .lte("period_end", new Date().toISOString())
            .order("period_end", { ascending: false })
            .limit(24),
        ]);
        if (details.error || history.error || overages.error)
          throw statusError(503, "enterprise_sales_unavailable");
        if (!details.data) throw statusError(404, "enterprise_request_unavailable");
        const periodIds = (overages.data ?? []).map((period: { id: string }) => period.id);
        const unresolved = periodIds.length
          ? await responses()
              .from("enterprise_workspace_usage")
              .select(
                "request_id,overage_period_id,state,input_tokens,output_tokens,cost_micros,created_at,feature_units",
              )
              .in("overage_period_id", periodIds)
              .in("state", ["reserved", "uncertain"])
              .order("created_at", { ascending: true })
              .limit(100)
          : { data: [], error: null };
        if (unresolved.error) throw statusError(503, "enterprise_sales_unavailable");
        return reply({
          request: details.data,
          history: history.data,
          overages: overages.data,
          unresolvedUsage: unresolved.data,
        });
      }
      const query = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
      const state = url.searchParams.get("state");
      const before = url.searchParams.get("before");
      if (
        (state && !states.includes(state)) ||
        (before &&
          (!/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/u.test(before) ||
            !Number.isFinite(Date.parse(before))))
      )
        return reply({ error: "enterprise_invalid_filters" }, 400);
      const relation =
        state && state !== "submitted" ? "kova_enterprise_sales!inner" : "kova_enterprise_sales";
      let rows = responses()
        .from("kova_enterprise_requests")
        .select(
          `id,organization_name,contact_name,email,created_at,email_status,sales:${relation}(state,revision)`,
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(50);
      if (query) rows = rows.ilike("organization_name", `%${query.replace(/[\\%_]/gu, "\\$&")}%`);
      if (state === "submitted") rows = rows.is("sales", null);
      else if (state) rows = rows.eq("sales.state", state);
      if (before) rows = rows.lt("created_at", before);
      const result = await rows;
      if (result.error) throw statusError(503, "enterprise_sales_unavailable");
      return reply({ requests: result.data });
    }
    const allowance = await consumeApplicationRateLimit({
      identity: `user:${owner.userId}`,
      action: "enterprise_sales_admin",
      limit: 35,
      windowSeconds: 60,
    });
    if (!allowance.allowed)
      return reply(
        { error: "enterprise_rate_limited" },
        allowance.status === "limited" ? 429 : 503,
      );
    const body = await readBoundedJsonObject(request, 80_000);
    const action = body.action;
    const revision = Number(body.revision);
    if (
      !requestId ||
      !Number.isSafeInteger(body.revision) ||
      revision < 0 ||
      typeof action !== "string" ||
      ![
        "proposal",
        "draft_overage_invoice",
        "finalize_overage_invoice",
        "send_overage_invoice",
        "reconcile_overage_usage",
        "note",
        "offer",
        "send_quote",
        "reject",
        "activate_contract",
        "amend_contract",
        "renew_contract",
        "suspend",
        "resume",
        "cancel",
      ].includes(action)
    )
      return reply({ error: "enterprise_invalid_mutation" }, 400);
    if (action === "reconcile_overage_usage") {
      const { periodId, usageId, inputTokens, outputTokens, costMicros, evidence, featureUnits } =
        body;
      if (
        typeof periodId !== "string" ||
        !uuid.test(periodId) ||
        typeof usageId !== "string" ||
        !uuid.test(usageId) ||
        typeof inputTokens !== "number" ||
        !Number.isSafeInteger(inputTokens) ||
        inputTokens < 0 ||
        inputTokens > 250000 ||
        typeof outputTokens !== "number" ||
        !Number.isSafeInteger(outputTokens) ||
        outputTokens < 0 ||
        outputTokens > 16384 ||
        typeof costMicros !== "number" ||
        !Number.isSafeInteger(costMicros) ||
        costMicros < 0 ||
        costMicros > 100000000 ||
        typeof evidence !== "string" ||
        evidence.trim().length < 10 ||
        evidence.trim().length > 2500 ||
        (featureUnits !== undefined &&
          (!featureUnits ||
            typeof featureUnits !== "object" ||
            Array.isArray(featureUnits) ||
            Object.keys(featureUnits).length > 2 ||
            Object.values(featureUnits).some(
              (value) =>
                typeof value !== "number" ||
                !Number.isSafeInteger(value) ||
                value < 0 ||
                value > 1_000_000_000_000,
            )))
      )
        return reply({ error: "enterprise_reconciliation_invalid" }, 400);
      const settled = await responses().rpc("reconcile_enterprise_overage_usage", {
        p_request: requestId,
        p_period: periodId,
        p_usage: usageId,
        p_actor: owner.userId,
        p_input: inputTokens,
        p_output: outputTokens,
        p_cost: costMicros,
        p_evidence: evidence.trim(),
        p_feature_units: featureUnits ?? null,
      });
      if (settled.error) {
        if (settled.error.code === "22023")
          throw statusError(400, "enterprise_reconciliation_invalid");
        if (["40001", "P0002"].includes(settled.error.code))
          throw statusError(409, "enterprise_reconciliation_unavailable");
        throw statusError(503, "enterprise_sales_unavailable");
      }
      return reply({ reconciled: true });
    }
    if (
      action === "draft_overage_invoice" ||
      action === "finalize_overage_invoice" ||
      action === "send_overage_invoice"
    ) {
      if (typeof body.periodId !== "string")
        return reply({ error: "enterprise_invalid_mutation" }, 400);
      const overage =
        action === "send_overage_invoice"
          ? await sendOverageInvoice(requestId, body.periodId)
          : action === "finalize_overage_invoice"
            ? await finalizeOverageInvoice(requestId, body.periodId)
            : await draftOverageInvoice(requestId, body.periodId);
      return reply({ overage });
    }
    const result = ["proposal", "amend_contract", "renew_contract"].includes(action)
      ? enterpriseOfferSchema.safeParse(body.plan)
      : null;
    if (result && !result.success)
      return reply(
        {
          error: "enterprise_invalid_plan",
          fields: result.error.issues.map(({ path }) => path.join(".")),
        },
        400,
      );
    if (
      action === "activate_contract" ||
      action === "amend_contract" ||
      action === "renew_contract"
    ) {
      let plan = result?.success ? result.data : null;
      if (!plan) {
        const stored = await responses()
          .from("kova_enterprise_sales")
          .select("plan")
          .eq("request_id", requestId)
          .maybeSingle();
        if (stored.error) throw statusError(503, "enterprise_sales_unavailable");
        plan = enterprisePlanSchema.safeParse(stored.data?.plan).data ?? null;
      }
      if (plan?.overages.length)
        return reply({ error: "enterprise_metering_requires_verified_recurring_billing" }, 409);
    }
    if (action === "offer" || action === "send_quote") {
      const stored = await responses()
        .from("kova_enterprise_sales")
        .select("plan,amount_cents,revision")
        .eq("request_id", requestId)
        .maybeSingle();
      if (stored.error) throw statusError(503, "enterprise_sales_unavailable");
      if (!stored.data || stored.data.revision !== revision)
        throw statusError(409, "enterprise_revision_changed");
      const checked = enterpriseOfferSchema.safeParse(stored.data.plan);
      if (!checked.success)
        return reply(
          {
            error: "enterprise_invalid_plan",
            fields: checked.error.issues.map(({ path }) => path.join(".")),
          },
          400,
        );
      if (checked.data.overages.length && process.env.KOVA_ENTERPRISE_METERING_ENABLED !== "true")
        throw statusError(409, "enterprise_overage_unavailable");
      if (enterprisePrice(checked.data) !== stored.data.amount_cents)
        throw statusError(409, "enterprise_revision_changed");
    }
    const note = typeof body.note === "string" ? body.note.trim() : "";
    if (note.length > 4000) return reply({ error: "enterprise_invalid_note" }, 400);
    const row = await transition(requestId, revision, action, owner.userId, {
      ...(note ? { note } : {}),
      ...(result?.success ? { plan: result.data, amountCents: enterprisePrice(result.data) } : {}),
    });
    return reply({
      sales: row,
      ...(action === "offer" ? { quoteUrl: address("/enterprise-sales", row.proposal_id) } : {}),
    });
  } catch (error) {
    if (error instanceof BoundedJsonError) return reply({ error: error.code }, error.status);
    const status = (error as { status?: number }).status;
    return reply(
      { error: status ? (error as Error).message : "enterprise_sales_unavailable" },
      status ?? 503,
    );
  }
}

async function projectEnterpriseOverageInvoice(event: VerifiedStripeEvent, environment: StripeEnv) {
  const object = event.data.object as { id?: string; metadata?: Record<string, string> };
  const marker = object.metadata?.kovaEnterpriseOveragePeriod;
  if (!event.type.startsWith("invoice.") || !object.id) return false;
  // Stripe invoice IDs are persisted before finalization. Metadata in an event
  // is a discovery hint, never the sole ownership proof.
  const lookup = responses().from("enterprise_overage_periods").select("*");
  const result = await (
    marker && uuid.test(marker)
      ? lookup.eq("id", marker)
      : lookup.eq("stripe_invoice_id", object.id)
  ).maybeSingle();
  if (result.error) throw new Error("enterprise_overage_lookup");
  const period = result.data;
  if (!period) return Boolean(marker);
  const periodId = period.id;
  if (
    !period ||
    period.stripe_environment !== environment ||
    period.stripe_invoice_id !== object.id
  )
    return true;
  // Retrieve current provider state rather than applying potentially stale webhook snapshots.
  const invoice = await createStripeClient(environment).invoices.retrieve(object.id);
  const paidAt = overageInvoicePaymentAt(invoice, period.invoice_amount_cents);
  if (
    !overageInvoiceMatches(invoice, period, environment) ||
    (invoice.status === "paid" && !paidAt)
  )
    return true;
  if (event.type === "invoice.sent" && period.invoice_send_requested_at) {
    const delivered = await responses()
      .from("enterprise_overage_periods")
      .update({ stripe_send_accepted_at: new Date().toISOString() })
      .eq("id", periodId)
      .eq("stripe_invoice_id", invoice.id)
      .is("stripe_send_accepted_at", null);
    if (delivered.error) throw new Error("enterprise_overage_send_projection");
  }
  const state = invoice.status;
  if (!state) return true;
  const priorStates = overageInvoicePriorStates(state);
  if (!priorStates.length) return true;
  const saved = await responses()
    .from("enterprise_overage_periods")
    .update({
      stripe_invoice_status: invoice.status,
      stripe_paid_at: paidAt,
    })
    .eq("id", periodId)
    .eq("stripe_invoice_id", invoice.id)
    .in("stripe_invoice_status", priorStates);
  if (saved.error) throw new Error("enterprise_overage_projection");
  return true;
}

export async function projectEnterpriseStripeEvent(event: VerifiedStripeEvent, env: StripeEnv) {
  if (await projectEnterpriseOverageInvoice(event, env)) return true;
  const object = event.data.object as {
    id?: string;
    metadata?: Record<string, string>;
    parent?: {
      subscription_details?: { metadata?: Record<string, string>; subscription?: unknown };
    };
  };
  const proposalHint =
    object?.metadata?.kovaEnterpriseProposal ??
    object?.parent?.subscription_details?.metadata?.kovaEnterpriseProposal;
  const subscriptionHint = event.type.startsWith("customer.subscription.")
    ? object.id
    : identityOf(object.parent?.subscription_details?.subscription);
  const checkoutHint = event.type.startsWith("checkout.session.") ? object.id : null;
  const proposalBound = typeof proposalHint === "string" && uuid.test(proposalHint);
  if (!proposalBound && typeof subscriptionHint !== "string" && !checkoutHint) return false;
  if (
    ![
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "invoice.paid",
      "invoice.payment_failed",
      "invoice.payment_succeeded",
      "invoice.marked_uncollectible",
      "invoice.voided",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "customer.subscription.paused",
      "customer.subscription.resumed",
    ].includes(event.type)
  )
    return Boolean(proposalBound);
  let lookup = responses().from("kova_enterprise_sales").select("*");
  lookup = proposalBound
    ? lookup.eq("proposal_id", proposalHint)
    : typeof subscriptionHint === "string"
      ? lookup.eq("stripe_subscription_id", subscriptionHint)
      : lookup.eq("checkout_id", checkoutHint);
  const result = await lookup.maybeSingle();
  if (result.error) throw new Error("enterprise_webhook_lookup");
  const row = result.data;
  if (!row) return Boolean(proposalBound);
  const proposal = row.proposal_id;
  if (
    !row ||
    row.stripe_environment !== env ||
    !row.checkout_id ||
    (event.type.startsWith("checkout.") && object.id !== row.checkout_id)
  )
    return true;
  const stripe = createStripeClient(env);
  const session = await stripe.checkout.sessions.retrieve(row.checkout_id);
  const subscriptionId = identityOf(session.subscription);
  if (
    session.metadata?.kovaEnterpriseProposal !== proposal ||
    session.client_reference_id !== proposal ||
    session.status !== "complete" ||
    session.livemode !== (env === "live") ||
    typeof subscriptionId !== "string"
  )
    return true;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["latest_invoice"],
  });
  const invoice = subscription.latest_invoice as Stripe.Invoice | null;
  const customerId = identityOf(session.customer);
  const items = subscription.items.data;
  const plan = enterprisePlanSchema.parse(row.plan);
  if (
    subscription.metadata?.kovaEnterpriseProposal !== proposal ||
    subscription.metadata?.kovaEnterpriseRequest !== row.request_id ||
    session.metadata?.kovaEnterpriseRequest !== row.request_id ||
    subscription.livemode !== session.livemode ||
    identityOf(subscription.customer) !== customerId ||
    typeof customerId !== "string" ||
    (row.stripe_customer_id && row.stripe_customer_id !== customerId) ||
    (row.stripe_subscription_id && row.stripe_subscription_id !== subscriptionId)
  )
    return true;
  if (
    row.stripe_subscription_id === subscriptionId &&
    ["active", "suspended"].includes(row.state) &&
    ["past_due", "unpaid", "paused", "incomplete", "canceled", "incomplete_expired"].includes(
      subscription.status,
    )
  ) {
    const state = ["canceled", "incomplete_expired"].includes(subscription.status)
      ? "canceled"
      : "suspended";
    if (state !== row.state)
      await transition(row.request_id, row.revision, "stripe_lifecycle", null, {
        environment: env,
        subscriptionId,
        customerId,
        eventId: event.id,
        state,
      });
    return true;
  }
  if (
    subscription.status !== "active" ||
    subscription.items.has_more ||
    items.length !== 1 ||
    items[0].quantity !== 1 ||
    items[0].price.unit_amount !== row.amount_cents ||
    items[0].price.currency !== plan.currency ||
    items[0].price.recurring?.interval !== plan.interval ||
    !paidEnterprisePeriod(invoice, items[0], {
      subscriptionId,
      customerId,
      currency: plan.currency,
      amountCents: row.amount_cents,
      livemode: env === "live",
    })
  )
    return true;
  if (!plan.autoRenew && !subscription.cancel_at) {
    const end = new Date((subscription.trial_end ?? subscription.start_date) * 1000);
    const day = end.getUTCDate();
    end.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + plan.contractMonths);
    const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    end.setUTCDate(Math.min(day, last));
    await stripe.subscriptions.update(
      subscriptionId,
      { cancel_at: Math.floor(end.getTime() / 1000) },
      { idempotencyKey: `kova-enterprise-term:${proposal}` },
    );
  }
  // An unrelated or replayed webhook for the already-paid period must not
  // invalidate every in-flight request by incrementing the contract revision.
  const activeUntil = new Date(items[0].current_period_end * 1000).toISOString();
  if (row.state === "active" && Date.parse(row.active_until) >= Date.parse(activeUntil))
    return true;
  await transition(row.request_id, row.revision, "stripe_paid", null, {
    eventId: event.id,
    checkoutId: session.id,
    environment: env,
    subscriptionId,
    customerId,
    activeUntil,
  });
  return true;
}
