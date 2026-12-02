export function overageInvoiceMatches(
  invoice: unknown,
  period: unknown,
  environment: "sandbox" | "live",
): boolean;
export function overageInvoicePaymentAt(invoice: unknown, amount: number): string | null;
export function recoverOverageInvoice<T>(
  page: { data: T[]; has_more: boolean },
  period: unknown,
  environment: "sandbox" | "live",
): T | null;
export function overageSendAllowed(
  period: {
    stripe_invoice_status: string | null;
    stripe_send_accepted_at?: string | null;
    invoice_send_requested_at?: string | null;
  },
  now?: number,
): boolean;
export function overageInvoicePriorStates(state: string): string[];
export function paidEnterprisePeriod(
  invoice: unknown,
  item: unknown,
  expected: {
    subscriptionId: string;
    customerId: string;
    currency: string;
    amountCents: number;
    livemode: boolean;
  },
  now?: number,
): boolean;
