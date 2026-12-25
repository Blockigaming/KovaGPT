import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { organizationRequest, OrganizationRequestError } from "@/lib/organization-client";
import type { EnterpriseBillingSummary } from "@/lib/enterprise-billing-access";

export function EnterpriseOrganizationBilling({
  userId,
  organizationId,
}: {
  userId: string;
  organizationId: string;
}) {
  const [summary, setSummary] = useState<EnterpriseBillingSummary | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "forbidden" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const active = new AbortController();
    setSummary(null);
    setStatus("loading");
    void organizationRequest<EnterpriseBillingSummary>(
      userId,
      `/api/enterprise-sales?organization=${encodeURIComponent(organizationId)}`,
      active.signal,
    )
      .then((result) => {
        if (active.signal.aborted) return;
        if (result.organizationId !== organizationId) {
          setStatus("error");
          return;
        }
        setSummary(result);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (!active.signal.aborted)
          setStatus(
            error instanceof OrganizationRequestError && error.status === 403
              ? "forbidden"
              : "error",
          );
      });
    return () => active.abort();
  }, [userId, organizationId, attempt]);

  if (status === "forbidden") return null;
  const money = (cents: number, currency: string) =>
    new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(cents / 100);

  return (
    <section
      className="kova-tool-panel space-y-4 rounded-xl border p-4"
      aria-label="Enterprise billing"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Enterprise billing</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={status === "loading"}
          onClick={() => setAttempt((value) => value + 1)}
        >
          Refresh billing
        </Button>
      </div>
      {status === "loading" && <p role="status">Loading contract billing…</p>}
      {status === "error" && (
        <p role="alert">Billing records could not be verified. Refresh to try again.</p>
      )}
      {status === "ready" && summary && (
        <>
          {summary.environment === "sandbox" && (
            <p className="text-sm">Test billing environment. No live payment is represented.</p>
          )}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Contract price</dt>
              <dd>
                {money(summary.amountCents, summary.currency)} / {summary.interval}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Current contract through</dt>
              <dd>
                {summary.validUntil
                  ? new Date(summary.validUntil).toLocaleDateString()
                  : "No recorded end date"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Monthly included API credits</dt>
              <dd>{money(summary.apiCreditsCents, "usd")}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Negotiated spending cap</dt>
              <dd>{money(summary.spendingCapCents, summary.currency)}</dd>
            </div>
          </dl>
          {summary.portalProposal && (
            <Button asChild variant="outline">
              <a href={`/enterprise-sales?proposal=${encodeURIComponent(summary.portalProposal)}`}>
                Manage subscription and invoices
              </a>
            </Button>
          )}
          <h3 className="font-medium">Recent recorded overage periods</h3>
          {!summary.overages.length ? (
            <p className="text-sm text-muted-foreground">No completed overage periods recorded.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-2 pr-4">Period end</th>
                    <th className="py-2 pr-4">Settled invoice amount</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {summary.overages.map((period) => (
                    <tr key={period.periodEnd}>
                      <td className="py-2 pr-4">
                        {new Date(period.periodEnd).toLocaleDateString()}
                      </td>
                      <td className="py-2 pr-4">
                        {period.amountCents === null
                          ? "Not finalized"
                          : money(period.amountCents, "usd")}
                        {period.breakdown && (
                          <dl className="mt-2 text-xs text-muted-foreground">
                            {Object.entries(period.breakdown).map(([metric, item]) => (
                              <div key={metric}>
                                <dt>{metric.replace(/([A-Z])/g, " $1")}</dt>
                                <dd>
                                  {item.used.toLocaleString()} used /{" "}
                                  {item.included.toLocaleString()} included ·{" "}
                                  {money(item.chargeCents, "usd")}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </td>
                      <td className="py-2">{period.status ?? "Not invoiced"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            This view uses recorded contract and overage invoice data. The purchaser's billing
            portal provides subscription invoice documents and payment controls.
          </p>
        </>
      )}
    </section>
  );
}
