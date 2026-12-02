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
} from "./enterprise-sales-plan";
import { createStripeClient, type StripeEnv, type VerifiedStripeEvent } from "./stripe.server";
import { loose } from "./supabase-loose";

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
  // Metering add-ons require a configured usage-price integration. Do not quote a
  // hosted self-serve price that misrepresents an overage contract.
  if (amountCents < 100 || plan.overages.length || amountCents !== row.amount_cents)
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

export async function handleEnterpriseSales(request: Request) {
  const url = new URL(request.url);
  const proposal = url.searchParams.get("proposal");
  const requestId = url.searchParams.get("request");
  if ((proposal && !uuid.test(proposal)) || (requestId && !uuid.test(requestId)))
    return reply({ error: "enterprise_invalid_identifier" }, 400);
  if (request.method === "POST" && isCrossSiteMutation(request))
    return reply({ error: "cross_site_request_blocked" }, 403);
  try {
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
        const [details, history] = await Promise.all([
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
        ]);
        if (details.error || history.error) throw statusError(503, "enterprise_sales_unavailable");
        if (!details.data) throw statusError(404, "enterprise_request_unavailable");
        return reply({ request: details.data, history: history.data });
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

export async function projectEnterpriseStripeEvent(event: VerifiedStripeEvent, env: StripeEnv) {
  const object = event.data.object as {
    id?: string;
    metadata?: Record<string, string>;
    parent?: { subscription_details?: { metadata?: Record<string, string> } };
  };
  const proposal =
    object?.metadata?.kovaEnterpriseProposal ??
    object?.parent?.subscription_details?.metadata?.kovaEnterpriseProposal;
  if (!proposal || !uuid.test(proposal)) return false;
  if (
    ![
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "invoice.paid",
      "invoice.payment_failed",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ].includes(event.type)
  )
    return true;
  const result = await responses()
    .from("kova_enterprise_sales")
    .select("*")
    .eq("proposal_id", proposal)
    .maybeSingle();
  if (result.error) throw new Error("enterprise_webhook_lookup");
  const row = result.data;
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
    subscription.livemode !== session.livemode ||
    identityOf(subscription.customer) !== customerId ||
    typeof customerId !== "string"
  )
    return true;
  if (
    row.stripe_subscription_id === subscriptionId &&
    ["active", "suspended"].includes(row.state) &&
    ["past_due", "unpaid", "paused", "canceled", "incomplete_expired"].includes(subscription.status)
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
    !invoice ||
    invoice.status !== "paid" ||
    invoice.amount_paid < row.amount_cents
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
  await transition(row.request_id, row.revision, "stripe_paid", null, {
    eventId: event.id,
    checkoutId: session.id,
    environment: env,
    subscriptionId,
    customerId,
    activeUntil: new Date(items[0].current_period_end * 1000).toISOString(),
  });
  return true;
}
