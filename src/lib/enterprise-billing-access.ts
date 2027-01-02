/** Contract billing access is separate from public quotes and sales administration. */
export function enterpriseBillingAllowed(
  scopes: unknown,
  organizationId: string,
  entitlements: { features: { billing?: boolean }; administration: readonly string[] },
): boolean {
  if (entitlements.features.billing !== true || !entitlements.administration.includes("billing"))
    return false;
  if (!Array.isArray(scopes) || scopes.length !== 1) return false;
  const scope = scopes[0];
  return (
    scope?.id === organizationId &&
    scope.active === true &&
    scope.canAdminister === true &&
    (scope.role === "owner" || scope.role === "admin")
  );
}

export type EnterpriseBillingSummary = {
  organizationId: string;
  state: "active" | "suspended" | "canceled";
  amountCents: number;
  currency: string;
  interval: "month" | "year";
  validUntil: string | null;
  apiCreditsCents: number;
  spendingCapCents: number;
  portalProposal: string | null;
  environment: "sandbox" | "live" | null;
  overages: {
    periodEnd: string;
    amountCents: number | null;
    status: "draft" | "open" | "paid" | "void" | "uncollectible" | null;
    paidAt: string | null;
    breakdown?: Record<
      string,
      {
        used: number;
        included: number;
        unitSize: number;
        rateCents: number;
        chargeCents: number;
      }
    > | null;
  }[];
};
