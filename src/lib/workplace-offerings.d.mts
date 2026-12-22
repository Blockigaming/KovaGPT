export const WORKPLACE_REQUIREMENTS: readonly string[];
export const ENTERPRISE_REQUIREMENTS: readonly string[];
export const ENTERPRISE_API_CREDIT_MIN_CENTS: number;
export const ENTERPRISE_API_CREDIT_MAX_CENTS: number;
export const ENTERPRISE_API_CREDIT_RANGE: string;
export const ENTERPRISE_API_CREDIT_COPY: string;
export function quoteEnterpriseMonthlyCredits(
  monthlyFeeCents: number,
  apiAllocationCents: number,
): {
  monthlyFeeCents: number;
  apiAllocationCents: number;
  serviceFeeCents: number;
  monthlyCreditsCents: number;
  rollover: false;
};
