/** New offers are negotiated flat monthly workspace subscriptions, not seat purchases. */
export function enterpriseCommercialErrors(plan, monthlyPriceCents) {
  const errors = [];
  const entitlements = plan.entitlements;
  if (plan.currency !== "usd") errors.push(["currency", "Use USD for new monthly contracts."]);
  if (plan.interval !== "month") errors.push(["interval", "Use monthly billing."]);
  if (plan.seatPriceCents !== 0)
    errors.push(["seatPriceCents", "Included members cannot carry an additional seat charge."]);
  if (plan.trialDays !== 0)
    errors.push(["trialDays", "The workspace activates only after payment."]);
  if (entitlements.creditReset !== "monthly")
    errors.push(["entitlements.creditReset", "Included API credits expire every paid month."]);
  if (
    !Number.isSafeInteger(entitlements.apiCredits) ||
    entitlements.apiCredits < 10_000 ||
    entitlements.apiCredits > 1_000_000 ||
    entitlements.apiCredits > monthlyPriceCents
  )
    errors.push([
      "entitlements.apiCredits",
      "Allocate $100–$10,000 in monthly API credits, no more than the agreed monthly price.",
    ]);
  if (
    entitlements.features.workspaceAdministration !== true ||
    entitlements.features.memberInvitations !== true ||
    !entitlements.administration.includes("members")
  )
    errors.push([
      "entitlements.administration",
      "Every Enterprise workspace must include owner-managed member invitations.",
    ]);
  return errors;
}
