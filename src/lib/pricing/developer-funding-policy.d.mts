export function fundingCheckoutParameters(
  attempt: Record<string, unknown>,
  origin: string,
): Record<string, unknown>;
export function verifiedFundingReceipt(
  attempt: Record<string, unknown>,
  session: unknown,
  charge: unknown,
  dispute?: unknown,
  adjustmentTransactions?: unknown[],
): { state: "expired" | "open" | "paid"; url?: string; receipt: Record<string, unknown> | null };
export type DeveloperPaymentHistory = {
  id: string;
  state: string;
  checkout_url: string | null;
  created_at: string;
  currency: string;
  subtotal_amount: number;
  credits_amount: number;
  payment: {
    currency: string;
    subtotal: number;
    tax: number;
    total_paid: number;
    refunded: number;
    reversed: number;
    credits_granted: number;
    verified_at: string;
  } | null;
};
export function publicDeveloperFundingAttempt(
  attempt: Record<string, unknown>,
  receipt?: Record<string, unknown>,
): DeveloperPaymentHistory;
