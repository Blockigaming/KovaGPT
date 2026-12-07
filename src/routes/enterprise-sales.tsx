import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { useUser } from "@/components/auth/ClerkSafe";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchForPrincipal } from "@/lib/chat-summary-snapshot.mjs";
import { CONSUMER_MODELS } from "@/lib/consumer-model-selection.mjs";
import {
  ENTERPRISE_FEATURES,
  ENTERPRISE_LIMITS,
  ENTERPRISE_MAX_SEATS,
  ENTERPRISE_REASONING,
  ENTERPRISE_SETTLED_METRICS,
  enterprisePrice,
  type EnterprisePlan,
} from "@/lib/enterprise-sales-plan";

export const Route = createFileRoute("/enterprise-sales")({
  validateSearch: (params: Record<string, unknown>) => ({
    proposal: typeof params.proposal === "string" ? params.proposal : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Enterprise sales | KovaGPT" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SalesPage,
});

type Lead = {
  id: string;
  organization_name: string;
  contact_name: string;
  email: string;
  email_status: string;
  created_at: string;
  details: Record<string, unknown>;
  sales?: {
    state: string;
    revision: number;
    proposal_id?: string;
    stripe_subscription_id?: string | null;
    quoteEmails?: { proposal_id: string; state: string }[];
    plan: EnterprisePlan | null;
  } | null;
};
type Note = { id: number; action: string; private_note: string | null; created_at: string };
type Offer = {
  id: string;
  state: string;
  revision: number;
  plan: EnterprisePlan;
  amountCents: number;
  organizationId: string | null;
  onlineBilling: boolean;
};
const selection = "rounded-md border bg-background p-2 text-sm";
const labelText = (key: string) =>
  key
    .replace(/([A-Z])/gu, " $1")
    .replace(/^./u, (first) => first.toUpperCase())
    .replaceAll("_", " ");
const price = (cents: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100);
const empty = (company: string): EnterprisePlan => ({
  name: `${company} Enterprise`.slice(0, 120),
  organizationName: company,
  currency: "usd",
  interval: "month",
  contractMonths: 12,
  seatCount: 1,
  flatPriceCents: 0,
  seatPriceCents: 0,
  discountBasisPoints: 0,
  trialDays: 0,
  autoRenew: true,
  renewalTerms: "",
  cancellationTerms: "",
  support: "Standard",
  addons: [],
  overages: [],
  entitlements: {
    features: { workspaceAdministration: true, memberInvitations: true, billing: true },
    limits: {},
    models: {},
    reasoning: [],
    workspaceCredits: 0,
    apiCredits: 10_000,
    spendCapCents: 0,
    creditReset: "monthly",
    pluginIds: [],
    experimentalKeys: [],
    administration: ["members", "billing"],
  },
});

async function sales<T>(
  owner: string,
  params?: Record<string, string>,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const query = params ? new URLSearchParams(params) : null;
  const response = await fetchForPrincipal(
    owner,
    `/api/enterprise-sales${query ? `?${query}` : ""}`,
    {
      method: body ? "POST" : "GET",
      cache: "no-store",
      signal,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  if (response.ok) return (await response.json()) as T;

  const value = await response.json().catch(() => null);
  const code = value?.error;
  if (response.status === 401)
    throw new Error("Your sign-in session has expired. Sign in again to continue.");
  if (code === "forbidden" || code === "enterprise_sales_forbidden")
    throw new Error("This account does not have administrator access to Enterprise sales.");
  if (code === "diagnostics_unavailable")
    throw new Error("Administrator access is not configured on this deployment.");
  if (code === "Authentication is temporarily unavailable.")
    throw new Error("Authentication is temporarily unavailable. Please try again.");
  if (code === "enterprise_sales_unavailable")
    throw new Error("The Enterprise sales service could not load this request. Please try again.");
  if (code === "enterprise_revision_changed")
    throw new Error("This request changed. Refresh and try again.");
  if (code === "enterprise_billing_unavailable" || code === "enterprise_contract_billing_required")
    throw new Error("Online checkout is unavailable for this quote. Contact Enterprise sales.");
  if (Array.isArray(value?.fields))
    throw new Error(`Review these fields: ${value.fields.join(", ")}`);
  throw new Error(`This Enterprise request or action is unavailable (HTTP ${response.status}).`);
}
function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1 text-sm">
      <span>{title}</span>
      {children}
    </label>
  );
}
function SalesPage() {
  const { isLoaded, user } = useUser();
  const { proposal } = Route.useSearch();
  useEffect(() => {
    if (!isLoaded || user) return;
    const returnTo = window.location.pathname + window.location.search;
    window.location.replace(`/login?${new URLSearchParams({ return_to: returnTo })}`);
  }, [isLoaded, user]);

  if (!isLoaded || !user) return null;

  return (
    <AppShell>
      <main className="mx-auto min-w-0 w-full max-w-5xl space-y-5 p-4 sm:p-8">
        <h1 className="text-2xl font-semibold">
          {proposal ? "Enterprise proposal" : "Enterprise sales"}
        </h1>
        {proposal ? (
          <CustomerOffer key={`${user.id}:${proposal}`} owner={user.id} proposal={proposal} />
        ) : (
          <SalesDesk key={user.id} owner={user.id} />
        )}
      </main>
    </AppShell>
  );
}

function Terms({ plan }: { plan: EnterprisePlan }) {
  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm">
      <h2 className="text-lg font-semibold">{plan.name}</h2>
      <p>
        {plan.organizationName} · {plan.seatCount} included members ·{" "}
        {price(enterprisePrice(plan), plan.currency)} per {plan.interval}
      </p>
      <p>
        {plan.contractMonths} month contract · {plan.trialDays} trial days ·{" "}
        {plan.autoRenew ? "Renews automatically" : "Ends at term"}
      </p>
      <p>
        Flat workspace rate {price(plan.flatPriceCents, plan.currency)} ·{" "}
        {plan.seatPriceCents === 0
          ? "No additional charge per included member"
          : `${price(plan.seatPriceCents, plan.currency)} per seat under the existing agreement`}{" "}
        · {plan.discountBasisPoints / 100}% discount
      </p>
      <p>Support level {plan.support}</p>
      <ul className="list-disc space-y-1 pl-5">
        {Object.entries(plan.entitlements.features)
          .filter(([, enabled]) => enabled)
          .map(([key]) => (
            <li key={key}>{labelText(key)}</li>
          ))}
        {Object.entries(plan.entitlements.limits).map(([key, limit]) => (
          <li key={key}>
            {labelText(key)} {limit.toLocaleString()}
          </li>
        ))}
        {Object.entries(plan.entitlements.models).map(([key, limit]) => (
          <li key={key}>
            {CONSUMER_MODELS.find((model) => model.id === key)?.label ?? key}{" "}
            {limit.toLocaleString()} requests
          </li>
        ))}
        <li>
          Shared workspace credits {plan.entitlements.workspaceCredits.toLocaleString()} tokens
        </li>
        <li>
          {plan.entitlements.creditReset === "monthly" && plan.currency === "usd"
            ? `${price(plan.entitlements.apiCredits, "usd")} monthly included API credits; unused credits do not roll over`
            : `API credits ${plan.entitlements.apiCredits.toLocaleString()} · Reset ${plan.entitlements.creditReset}`}
        </li>
        <li>Workspace AI spend cap {price(plan.entitlements.spendCapCents, "usd")}</li>
        {plan.entitlements.reasoning.length ? (
          <li>Reasoning {plan.entitlements.reasoning.join(", ")}</li>
        ) : null}
        {plan.entitlements.memberRequestLimit !== undefined ? (
          <li>Member requests {plan.entitlements.memberRequestLimit.toLocaleString()}</li>
        ) : null}
        {plan.entitlements.memberTokenLimit !== undefined ? (
          <li>Member tokens {plan.entitlements.memberTokenLimit.toLocaleString()}</li>
        ) : null}
        {plan.entitlements.administration.length ? (
          <li>Administrative permissions {plan.entitlements.administration.join(", ")}</li>
        ) : null}
        {plan.entitlements.pluginIds.length ? (
          <li>Plugins {plan.entitlements.pluginIds.join(", ")}</li>
        ) : null}
        {plan.entitlements.experimentalKeys.length ? (
          <li>Experimental access {plan.entitlements.experimentalKeys.join(", ")}</li>
        ) : null}
        {plan.addons.map((addon, index) => (
          <li key={index}>
            {addon.name} {price(addon.amountCents, plan.currency)}
          </li>
        ))}
        {plan.overages.map((overage, index) => (
          <li key={index}>
            {labelText(overage.allowance)} {price(overage.amountCents, plan.currency)} per{" "}
            {overage.unitSize.toLocaleString()} units
            {ENTERPRISE_SETTLED_METRICS.some((metric) => metric === overage.allowance) &&
              `, rounding each month's total excess up to the next unit, within the combined cap of ${price(plan.entitlements.spendCapCents, plan.currency)}`}
            {overage.invoiceDueDays ? `; invoices due in ${overage.invoiceDueDays} days` : ""}
          </li>
        ))}
      </ul>
      {plan.renewalTerms && (
        <p className="whitespace-pre-wrap">Renewal terms · {plan.renewalTerms}</p>
      )}
      {plan.cancellationTerms && (
        <p className="whitespace-pre-wrap">Cancellation terms · {plan.cancellationTerms}</p>
      )}
    </div>
  );
}
function CustomerOffer({ owner, proposal }: { owner: string; proposal: string }) {
  const [quote, setQuote] = useState<Offer | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const params = { proposal };
  useEffect(() => {
    const controller = new AbortController();
    void sales<{ proposal: Offer }>(owner, { proposal }, undefined, controller.signal)
      .then((value) => setQuote(value.proposal))
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [owner, proposal]);
  async function action(type: "accept" | "checkout" | "billing_portal") {
    if (!quote || busy) return;
    setBusy(true);
    setError("");
    try {
      const value = await sales<{ url?: string }>(owner, params, {
        action: type,
        revision: quote.revision,
      });
      if (type !== "accept" && value.url) {
        const destination = new URL(value.url);
        if (
          destination.protocol === "https:" &&
          destination.hostname ===
            (type === "checkout" ? "checkout.stripe.com" : "billing.stripe.com") &&
          !destination.username &&
          !destination.password
        ) {
          window.location.assign(destination.href);
          return;
        }
        throw new Error("The checkout link is unavailable.");
      }
      setQuote((await sales<{ proposal: Offer }>(owner, params)).proposal);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!quote && !error && <p role="status">Loading proposal…</p>}
      {quote && (
        <>
          <p className="text-sm">Status: {labelText(quote.state)}</p>
          <Terms plan={quote.plan} />
          {quote.state === "offered" && (
            <Button disabled={busy} onClick={() => void action("accept")}>
              Accept proposal
            </Button>
          )}
          {["accepted", "awaiting_payment"].includes(quote.state) && (
            <Button disabled={busy} onClick={() => void action("checkout")}>
              Continue to Stripe Checkout
            </Button>
          )}
          {quote.onlineBilling && (
            <Button variant="outline" disabled={busy} onClick={() => void action("billing_portal")}>
              Manage billing and invoices
            </Button>
          )}
          {quote.state === "active" && (
            <a href="/organization" className="underline">
              Open organization workspace
            </a>
          )}
        </>
      )}
    </section>
  );
}

type UnresolvedUsage = {
  request_id: string;
  overage_period_id: string;
  state: "reserved" | "uncertain";
  input_tokens: number;
  output_tokens: number;
  cost_micros: number;
  created_at: string;
  feature_units?: Record<string, number>;
};

type Reconciliation = {
  usageId: string;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  evidence: string;
  featureUnits?: Record<string, number>;
};

function ReconcileUsage({
  usage,
  busy,
  submit,
}: {
  usage: UnresolvedUsage;
  busy: boolean;
  submit: (value: Reconciliation) => void;
}) {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [cost, setCost] = useState("");
  const [evidence, setEvidence] = useState("");
  const [featureUnits, setFeatureUnits] = useState<Record<string, string>>({});
  const featureKeys = Object.keys(usage.feature_units ?? {});
  const pending =
    usage.state === "reserved" && Date.now() - Date.parse(usage.created_at) < 86_400_000;
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer">
        {labelText(usage.state)} usage · {usage.request_id}
      </summary>
      {pending ? (
        <p>
          Waiting for provider settlement. A reserved request cannot be reconciled for 24 hours.
        </p>
      ) : (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              (!featureKeys.length && (!input || !output)) ||
              featureKeys.some((metric) => !featureUnits[metric]) ||
              !cost ||
              evidence.trim().length < 10 ||
              !window.confirm(
                "Record these provider-verified usage amounts for this invoice period?",
              )
            )
              return;
            submit({
              usageId: usage.request_id,
              inputTokens: featureKeys.length ? 0 : Number(input),
              outputTokens: featureKeys.length ? 0 : Number(output),
              costMicros: Number(cost),
              evidence: evidence.trim(),
              ...(featureKeys.length
                ? {
                    featureUnits: Object.fromEntries(
                      featureKeys.map((metric) => [metric, Number(featureUnits[metric])]),
                    ),
                  }
                : {}),
            });
          }}
        >
          <p>Enter actual provider-reported amounts, never estimates or unverified charges.</p>
          {featureKeys.length ? (
            featureKeys.map((metric) => (
              <label key={metric}>
                {labelText(metric)} (reserved: {usage.feature_units?.[metric]})
                <Input
                  type="number"
                  required
                  min={0}
                  max={usage.feature_units?.[metric]}
                  step={1}
                  value={featureUnits[metric] ?? ""}
                  onChange={(event) =>
                    setFeatureUnits({ ...featureUnits, [metric]: event.target.value })
                  }
                />
              </label>
            ))
          ) : (
            <>
              <label>
                Input tokens (reserved: {usage.input_tokens})
                <Input
                  type="number"
                  required
                  min={0}
                  max={usage.input_tokens}
                  step={1}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                />
              </label>
              <label>
                Output tokens (reserved: {usage.output_tokens})
                <Input
                  type="number"
                  required
                  min={0}
                  max={usage.output_tokens}
                  step={1}
                  value={output}
                  onChange={(event) => setOutput(event.target.value)}
                />
              </label>
            </>
          )}
          <label>
            Provider cost in microdollars (reserved: {usage.cost_micros})
            <Input
              type="number"
              required
              min={0}
              max={usage.cost_micros}
              step={1}
              value={cost}
              onChange={(event) => setCost(event.target.value)}
            />
          </label>
          <label>
            Provider receipt reference and reconciliation evidence
            <Textarea
              required
              minLength={10}
              maxLength={2500}
              value={evidence}
              onChange={(event) => setEvidence(event.target.value)}
            />
          </label>
          <Button type="submit" variant="outline" disabled={busy}>
            Reconcile verified usage
          </Button>
        </form>
      )}
    </details>
  );
}

type SalesDetail = {
  request: Lead;
  unresolvedUsage?: UnresolvedUsage[];
  history: Note[];
  overages: Array<{
    id: string;
    period_end: string;
    invoice_amount_cents: number | null;
    stripe_invoice_id: string | null;
    stripe_invoice_status: string | null;
    invoice_send_requested_at: string | null;
    stripe_send_accepted_at: string | null;
  }>;
};

function SalesDesk({ owner }: { owner: string }) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [detail, setDetail] = useState<SalesDetail | null>(null);
  const [draft, setDraft] = useState<EnterprisePlan | null>(null);
  const [query, setQuery] = useState("");
  const [state, setState] = useState("");
  const [before, setBefore] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [quoteUrl, setQuoteUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      () =>
        void sales<{ requests: Lead[] }>(
          owner,
          {
            ...(query ? { q: query } : {}),
            ...(state ? { state } : {}),
            ...(before ? { before } : {}),
          },
          undefined,
          controller.signal,
        )
          .then((data) => setLeads(data.requests))
          .catch((cause: Error) => {
            if (!controller.signal.aborted) setError(cause.message);
          }),
      200,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [owner, query, state, before, version]);

  async function select(request: string) {
    setError("");
    setBusy(true);
    try {
      const data = await sales<SalesDetail>(owner, { request });
      setDetail(data);
      setDraft(data.request.sales?.plan ?? empty(data.request.organization_name));
      const proposal = data.request.sales?.proposal_id;
      setQuoteUrl(
        proposal && data.request.sales?.state !== "negotiating"
          ? `${window.location.origin}/enterprise-sales?proposal=${encodeURIComponent(proposal)}`
          : "",
      );
      setNote("");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function mutate(action: string, periodId?: string, reconciliation?: Reconciliation) {
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    const selected = detail.request.id;
    try {
      const updated = await sales<{ quoteUrl?: string }>(
        owner,
        { request: selected },
        {
          action,
          revision: detail.request.sales?.revision ?? 0,
          ...(["proposal", "amend_contract", "renew_contract"].includes(action)
            ? { plan: draft }
            : {}),
          ...(note.trim() ? { note } : {}),
          ...(periodId ? { periodId } : {}),
          ...reconciliation,
        },
      );
      await select(selected);
      if (updated.quoteUrl) setQuoteUrl(updated.quoteUrl);
      setVersion((current) => current + 1);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const selectedState = detail?.request.sales?.state ?? "submitted";
  const selectedSales = detail?.request.sales;
  const draftMatchesSaved = JSON.stringify(draft) === JSON.stringify(selectedSales?.plan);
  const editableProposal = [
    "submitted",
    "reviewing",
    "negotiating",
    "offered",
    "rejected",
  ].includes(selectedState);
  const contractActions =
    ["active", "suspended"].includes(selectedState) && !selectedSales?.stripe_subscription_id;
  const quoteEmail = selectedSales?.quoteEmails?.find(
    (row) => row.proposal_id === selectedSales.proposal_id,
  );
  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <section aria-label="Enterprise requests" className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Input
            className="w-full sm:w-64"
            type="search"
            value={query}
            aria-label="Find organization"
            placeholder="Find organization"
            onChange={(event) => {
              setBefore("");
              setQuery(event.currentTarget.value);
            }}
          />
          <select
            className={selection}
            aria-label="Filter by status"
            value={state}
            onChange={(event) => {
              setBefore("");
              setState(event.currentTarget.value);
            }}
          >
            <option value="">All statuses</option>
            {[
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
            ].map((value) => (
              <option key={value} value={value}>
                {labelText(value)}
              </option>
            ))}
          </select>
        </div>
        {!leads.length && !error && (
          <p className="text-sm text-muted-foreground">No matching requests.</p>
        )}
        <ul className="divide-y rounded-lg border">
          {leads.map((lead) => (
            <li key={lead.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void select(lead.id)}
                aria-pressed={detail?.request.id === lead.id}
                className="grid w-full gap-1 p-3 text-left hover:bg-muted"
              >
                <strong>{lead.organization_name}</strong>
                <span className="break-all text-sm">
                  {lead.contact_name} · {lead.email}
                </span>
                <span className="text-xs text-muted-foreground">
                  {labelText(lead.sales?.state ?? "submitted")} · Email{" "}
                  {labelText(lead.email_status)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {leads.length === 50 && (
          <Button variant="outline" onClick={() => setBefore(leads[49].created_at)}>
            Older requests
          </Button>
        )}
        {before && (
          <Button variant="outline" onClick={() => setBefore("")}>
            Newest requests
          </Button>
        )}
      </section>
      {detail && draft && (
        <section className="space-y-4" aria-label="Request details">
          <h2 className="text-xl font-medium">{detail.request.organization_name}</h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            {Object.entries(detail.request.details ?? {}).map(([key, value]) => (
              <div key={key}>
                <dt className="font-medium">{labelText(key)}</dt>
                <dd className="whitespace-pre-wrap break-words text-muted-foreground">
                  {Array.isArray(value)
                    ? value.join(", ")
                    : typeof value === "object"
                      ? JSON.stringify(value)
                      : String(value)}
                </dd>
              </div>
            ))}
          </dl>
          <Field title="Private note or contract reference">
            <Textarea
              maxLength={4000}
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy || !note.trim()}
              onClick={() => void mutate("note")}
            >
              Add private note
            </Button>
            <a
              className="self-center break-all text-sm underline"
              href={`mailto:${encodeURIComponent(detail.request.email)}`}
            >
              Contact prospect
            </a>
            {["submitted", "reviewing", "negotiating", "offered"].includes(selectedState) && (
              <Button variant="outline" disabled={busy} onClick={() => void mutate("reject")}>
                Reject request
              </Button>
            )}
            {selectedState === "negotiating" && (
              <Button disabled={busy || !draftMatchesSaved} onClick={() => void mutate("offer")}>
                Publish saved quote
              </Button>
            )}
            {selectedState === "accepted" && (
              <Button
                variant="outline"
                disabled={busy || note.trim().length < 10}
                onClick={() => void mutate("activate_contract")}
              >
                Activate signed contract
              </Button>
            )}
            {contractActions && selectedState === "active" && (
              <Button variant="outline" disabled={busy} onClick={() => void mutate("suspend")}>
                Suspend contract
              </Button>
            )}
            {contractActions && selectedState === "suspended" && (
              <Button variant="outline" disabled={busy} onClick={() => void mutate("resume")}>
                Resume contract
              </Button>
            )}
            {contractActions && (
              <Button variant="outline" disabled={busy} onClick={() => void mutate("cancel")}>
                Cancel contract
              </Button>
            )}
          </div>
          {quoteUrl && (
            <div className="space-y-1 break-all text-sm">
              <a href={quoteUrl} className="underline">
                Open exact quote
              </a>
              <p>Publishing does not send email. Review the saved terms before sending.</p>
              {quoteEmail && <p>Quote email {labelText(quoteEmail.state)}</p>}
              {selectedState === "offered" && !quoteEmail && (
                <Button variant="outline" disabled={busy} onClick={() => void mutate("send_quote")}>
                  Send quote email to prospect
                </Button>
              )}
            </div>
          )}
          {(editableProposal || contractActions) && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (editableProposal) void mutate("proposal");
              }}
            >
              <h3 className="text-lg font-medium">
                {editableProposal ? "Proposal settings" : "Signed contract terms"}
              </h3>
              <PlanFields plan={draft} change={setDraft} />
              <details>
                <summary className="cursor-pointer">Preview exact subscription</summary>
                <Terms plan={draft} />
              </details>
              {editableProposal ? (
                <Button disabled={busy} type="submit">
                  Save proposal
                </Button>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={busy || note.trim().length < 10}
                    onClick={() => void mutate("amend_contract")}
                  >
                    Apply signed amendment
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || note.trim().length < 10}
                    onClick={() => void mutate("renew_contract")}
                  >
                    Apply signed renewal
                  </Button>
                </div>
              )}
            </form>
          )}
          {detail.overages?.length > 0 && (
            <section aria-label="Closed usage periods" className="space-y-2">
              <h3 className="text-lg font-medium">Closed usage periods</h3>
              <ul className="space-y-2">
                {detail.overages.map((period) => (
                  <li key={period.id} className="flex flex-wrap items-center gap-3 text-sm">
                    <span>Ended {new Date(period.period_end).toLocaleDateString()}</span>
                    {period.invoice_amount_cents !== null && (
                      <span>
                        {new Intl.NumberFormat(undefined, {
                          style: "currency",
                          currency: "USD",
                        }).format(period.invoice_amount_cents / 100)}
                      </span>
                    )}
                    {period.stripe_invoice_id && (
                      <span>
                        {period.stripe_invoice_id} ·{" "}
                        {labelText(period.stripe_invoice_status ?? "draft")}
                      </span>
                    )}
                    {period.stripe_invoice_status === "draft" && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => void mutate("finalize_overage_invoice", period.id)}
                      >
                        Finalize invoice for manual payment
                      </Button>
                    )}
                    {period.stripe_send_accepted_at && <span>Invoice send accepted by Stripe</span>}
                    {period.stripe_invoice_status === "open" && !period.stripe_send_accepted_at && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Send this finalized invoice to the customer for manual payment?",
                            )
                          )
                            void mutate("send_overage_invoice", period.id);
                        }}
                      >
                        {period.invoice_send_requested_at
                          ? "Retry invoice delivery"
                          : "Send invoice"}
                      </Button>
                    )}
                    {detail.unresolvedUsage
                      ?.filter((usage) => usage.overage_period_id === period.id)
                      .map((usage) => (
                        <div className="w-full" key={usage.request_id}>
                          <ReconcileUsage
                            usage={usage}
                            busy={busy}
                            submit={(value) =>
                              void mutate("reconcile_overage_usage", period.id, value)
                            }
                          />
                        </div>
                      ))}
                    {period.invoice_amount_cents !== 0 && (
                      <Button
                        variant="outline"
                        disabled={
                          busy ||
                          detail.unresolvedUsage?.some(
                            (usage) => usage.overage_period_id === period.id,
                          )
                        }
                        onClick={() => void mutate("draft_overage_invoice", period.id)}
                      >
                        {period.stripe_invoice_id ? "Verify Stripe draft" : "Prepare Stripe draft"}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-label="Sales history">
            <h3 className="mb-2 text-lg font-medium">Sales history</h3>
            <ul className="space-y-2">
              {detail.history.map((entry) => (
                <li className="text-sm" key={entry.id}>
                  {labelText(entry.action)} · {new Date(entry.created_at).toLocaleString()}
                  {entry.private_note && (
                    <p className="whitespace-pre-wrap text-muted-foreground">
                      {entry.private_note}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </section>
      )}
    </div>
  );
}

function PlanFields({
  plan,
  change,
}: {
  plan: EnterprisePlan;
  change: (next: EnterprisePlan) => void;
}) {
  const entitlements = plan.entitlements;
  const save = (values: Partial<EnterprisePlan>) => change({ ...plan, ...values });
  const ent = (values: Partial<typeof entitlements>) =>
    save({ entitlements: { ...entitlements, ...values } });
  const number = (
    title: string,
    value: number,
    onChange: (value: number) => void,
    min = 0,
    max?: number,
  ) => (
    <Field key={title} title={title}>
      <Input
        type="number"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </Field>
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field title="Subscription name">
          <Input
            required
            value={plan.name}
            onChange={(event) => save({ name: event.currentTarget.value })}
          />
        </Field>
        <Field title="Organization">
          <Input
            required
            value={plan.organizationName}
            onChange={(event) => save({ organizationName: event.currentTarget.value })}
          />
        </Field>
        <div className="rounded-xl border border-border p-3 text-sm sm:col-span-2">
          <p className="font-medium">Flat monthly workspace subscription</p>
          <p className="mt-1 text-muted-foreground">
            USD · Member invitations included within the agreed capacity · No per-seat surcharge
          </p>
          {(plan.currency !== "usd" ||
            plan.interval !== "month" ||
            plan.seatPriceCents !== 0 ||
            plan.trialDays !== 0 ||
            entitlements.creditReset !== "monthly") && (
            <Button
              type="button"
              className="mt-3"
              variant="outline"
              onClick={() =>
                save({
                  currency: "usd",
                  interval: "month",
                  seatPriceCents: 0,
                  trialDays: 0,
                  entitlements: { ...entitlements, creditReset: "monthly" },
                })
              }
            >
              Convert draft to flat monthly terms
            </Button>
          )}
        </div>
        {(
          [
            ["contractMonths", "Contract duration in months", 1],
            ["seatCount", "Included members (including owner)", 1],
            ["flatPriceCents", "Monthly workspace price (USD cents)", 0],
            ["discountBasisPoints", "Discount in basis points", 0],
          ] as const
        ).map(([key, title, min]) =>
          number(
            title,
            plan[key],
            (value) => save({ [key]: value }),
            min,
            key === "seatCount" ? ENTERPRISE_MAX_SEATS : undefined,
          ),
        )}
        <Field title="Support level">
          <Input
            required
            value={plan.support}
            onChange={(event) => save({ support: event.currentTarget.value })}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={plan.autoRenew}
            onChange={(event) => save({ autoRenew: event.currentTarget.checked })}
          />
          Automatic renewal
        </label>
        <Field title="Renewal terms">
          <Textarea
            maxLength={4000}
            value={plan.renewalTerms}
            onChange={(event) => save({ renewalTerms: event.currentTarget.value })}
          />
        </Field>
        <Field title="Cancellation terms">
          <Textarea
            maxLength={4000}
            value={plan.cancellationTerms}
            onChange={(event) => save({ cancellationTerms: event.currentTarget.value })}
          />
        </Field>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-medium">Features</legend>
        {ENTERPRISE_FEATURES.map((key) => (
          <label className="flex items-center gap-2 text-sm" key={key}>
            <input
              type="checkbox"
              checked={entitlements.features[key] === true}
              onChange={(event) =>
                ent({ features: { ...entitlements.features, [key]: event.currentTarget.checked } })
              }
            />
            {labelText(key)}
          </label>
        ))}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-medium">Workspace allowances</legend>
        {ENTERPRISE_LIMITS.map((key) =>
          number(labelText(key), entitlements.limits[key] ?? 0, (value) =>
            ent({ limits: { ...entitlements.limits, [key]: value } }),
          ),
        )}
        {number(
          "Shared workspace credits (one credit per inference token)",
          entitlements.workspaceCredits,
          (value) => ent({ workspaceCredits: value }),
        )}
        {number(
          "Monthly included API credits (USD cents, no rollover)",
          entitlements.apiCredits,
          (value) => ent({ apiCredits: value }),
          10_000,
          1_000_000,
        )}
        {number("AI spend cap (USD cents)", entitlements.spendCapCents, (value) =>
          ent({ spendCapCents: value }),
        )}
        <Field title="Per-member requests (blank for no individual cap)">
          <Input
            type="number"
            min={0}
            value={entitlements.memberRequestLimit ?? ""}
            onChange={(event) =>
              ent({
                memberRequestLimit:
                  event.currentTarget.value === "" ? undefined : Number(event.currentTarget.value),
              })
            }
          />
        </Field>
        <Field title="Per-member tokens (blank for no individual cap)">
          <Input
            type="number"
            min={0}
            value={entitlements.memberTokenLimit ?? ""}
            onChange={(event) =>
              ent({
                memberTokenLimit:
                  event.currentTarget.value === "" ? undefined : Number(event.currentTarget.value),
              })
            }
          />
        </Field>
        <p className="self-center text-sm text-muted-foreground">
          Included credits reset each paid month. Unused credits expire.
        </p>
        {CONSUMER_MODELS.map(({ id, label }) => (
          <Field title={`${label} request limit (blank disables)`} key={id}>
            <Input
              type="number"
              min={0}
              value={entitlements.models[id] ?? ""}
              onChange={(event) => {
                const models = { ...entitlements.models };
                if (event.currentTarget.value === "") delete models[id];
                else models[id] = Number(event.currentTarget.value);
                ent({ models });
              }}
            />
          </Field>
        ))}
      </fieldset>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-2 font-medium">Reasoning levels</legend>
        {ENTERPRISE_REASONING.map((level) => (
          <label className="flex items-center gap-2 text-sm" key={level}>
            <input
              type="checkbox"
              checked={entitlements.reasoning.includes(level)}
              onChange={(event) =>
                ent({
                  reasoning: event.currentTarget.checked
                    ? [...entitlements.reasoning, level]
                    : entitlements.reasoning.filter((item) => item !== level),
                })
              }
            />
            {labelText(level)}
          </label>
        ))}
      </fieldset>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-2 font-medium">Administrative permissions</legend>
        {(["members", "billing", "security", "resources", "usage"] as const).map((permission) => (
          <label className="flex items-center gap-2 text-sm" key={permission}>
            <input
              type="checkbox"
              checked={entitlements.administration.includes(permission)}
              onChange={(event) =>
                ent({
                  administration: event.currentTarget.checked
                    ? [...entitlements.administration, permission]
                    : entitlements.administration.filter((item) => item !== permission),
                })
              }
            />
            {labelText(permission)}
          </label>
        ))}
      </fieldset>
      <Field title="Allowed plugin IDs, one per line">
        <Textarea
          value={entitlements.pluginIds.join("\n")}
          onChange={(event) => ent({ pluginIds: event.currentTarget.value.split("\n") })}
          onBlur={(event) =>
            ent({
              pluginIds: event.currentTarget.value
                .split("\n")
                .map((id) => id.trim())
                .filter(Boolean),
            })
          }
        />
      </Field>
      <Field title="Experimental feature IDs, one per line">
        <Textarea
          value={entitlements.experimentalKeys.join("\n")}
          onChange={(event) => ent({ experimentalKeys: event.currentTarget.value.split("\n") })}
          onBlur={(event) =>
            ent({
              experimentalKeys: event.currentTarget.value
                .split("\n")
                .map((id) => id.trim())
                .filter(Boolean),
            })
          }
        />
      </Field>
      <fieldset className="space-y-2">
        <legend className="font-medium">Custom add-ons</legend>
        {plan.addons.map((addon, index) => (
          <div className="grid gap-2 sm:grid-cols-3" key={index}>
            <Field title="Add-on name">
              <Input
                required
                value={addon.name}
                onChange={(event) =>
                  save({
                    addons: plan.addons.map((item, i) =>
                      i === index ? { ...item, name: event.currentTarget.value } : item,
                    ),
                  })
                }
              />
            </Field>
            {number("Price in minor units", addon.amountCents, (amountCents) =>
              save({
                addons: plan.addons.map((item, i) =>
                  i === index ? { ...item, amountCents } : item,
                ),
              }),
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => save({ addons: plan.addons.filter((_, i) => i !== index) })}
            >
              Remove add-on
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={plan.addons.length >= 40}
          onClick={() => save({ addons: [...plan.addons, { name: "", amountCents: 0 }] })}
        >
          Add custom add-on
        </Button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="font-medium">Additional usage charges</legend>
        <p className="text-sm text-muted-foreground">
          Verified usage above each included monthly allowance is rounded up to the next unit. All
          usage charges share the negotiated spending cap and invoice due date.
        </p>
        {plan.overages.map((overage, index) => {
          const revise = (value: Partial<typeof overage>) =>
            save({
              overages: plan.overages.map((item, i) =>
                i === index ? { ...item, ...value } : item,
              ),
            });
          return (
            <div className="grid gap-2 sm:grid-cols-4" key={index}>
              <Field title="Allowance">
                <select
                  className={selection}
                  value={overage.allowance}
                  onChange={(event) =>
                    revise({ allowance: event.currentTarget.value as typeof overage.allowance })
                  }
                >
                  {!ENTERPRISE_SETTLED_METRICS.some((metric) => metric === overage.allowance) && (
                    <option value={overage.allowance}>{labelText(overage.allowance)}</option>
                  )}
                  {ENTERPRISE_SETTLED_METRICS.map((metric) => (
                    <option
                      key={metric}
                      value={metric}
                      disabled={plan.overages.some(
                        (rate, i) => i !== index && rate.allowance === metric,
                      )}
                    >
                      {labelText(metric)}
                    </option>
                  ))}
                </select>
              </Field>
              {number("Charge in minor units", overage.amountCents, (amountCents) =>
                revise({ amountCents }),
              )}
              {number("Unit size", overage.unitSize, (unitSize) => revise({ unitSize }), 1)}
              {number("Agreed invoice due days", overage.invoiceDueDays ?? 0, (days) =>
                revise({ invoiceDueDays: days || undefined }),
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => save({ overages: plan.overages.filter((_, i) => i !== index) })}
              >
                Remove usage charge
              </Button>
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          disabled={ENTERPRISE_SETTLED_METRICS.every((metric) =>
            plan.overages.some((rate) => rate.allowance === metric),
          )}
          onClick={() => {
            const allowance = ENTERPRISE_SETTLED_METRICS.find(
              (metric) => !plan.overages.some((rate) => rate.allowance === metric),
            );
            if (!allowance) return;
            save({
              overages: [
                ...plan.overages,
                {
                  allowance,
                  unitSize: allowance === "uploadCount" ? 1 : 1_000,
                  amountCents: 0,
                  invoiceDueDays: plan.overages[0]?.invoiceDueDays,
                },
              ],
            });
          }}
        >
          Add usage charge
        </Button>
      </fieldset>
    </>
  );
}
