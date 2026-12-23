import type { EnterprisePlan } from "./enterprise-sales-plan";
export function enterpriseCommercialErrors(
  plan: EnterprisePlan,
  monthlyPriceCents: number,
): [string, string][];
