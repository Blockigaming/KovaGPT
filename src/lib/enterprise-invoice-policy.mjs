// Pure invoice binding and payment-period checks. Never performs Stripe writes.
function idOf(value) {
  return typeof value === "string" ? value : value?.id ?? null;
}

export function overageInvoiceMatches(invoice, period, environment) {
  const line = invoice?.lines?.data?.[0];
  return Boolean(
    invoice &&
      period &&
      invoice.id === period.stripe_invoice_id &&
      invoice.metadata?.kovaEnterpriseOveragePeriod === period.id &&
      invoice.metadata?.kovaEnterpriseRequest === period.request_id &&
      idOf(invoice.customer) === period.stripe_customer_id &&
      invoice.livemode === (environment === "live") &&
      period.stripe_environment === environment &&
      invoice.currency === "usd" &&
      invoice.collection_method === "send_invoice" &&
      invoice.total === period.invoice_amount_cents &&
      Number.isSafeInteger(period.invoice_amount_cents) &&
      period.invoice_amount_cents > 0 &&
      invoice.lines?.has_more === false &&
      invoice.lines.data.length === 1 &&
      line?.metadata?.kovaEnterpriseOveragePeriod === period.id &&
      line.amount === period.invoice_amount_cents,
  );
}

export function overageSendAllowed(period, now = Date.now()) {
  if (period.stripe_send_accepted_at || period.stripe_invoice_status !== "open") return false;
  if (!period.invoice_send_requested_at) return true;
  const elapsed = now - Date.parse(period.invoice_send_requested_at);
  return Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 20 * 60 * 60 * 1000;
}

export function paidEnterprisePeriod(invoice, item, expected, now = Date.now()) {
  if (
    !invoice ||
    !item ||
    invoice.status !== "paid" ||
    invoice.livemode !== expected.livemode ||
    invoice.currency !== expected.currency ||
    idOf(invoice.customer) !== expected.customerId ||
    idOf(invoice.parent?.subscription_details?.subscription) !== expected.subscriptionId ||
    invoice.amount_paid < expected.amountCents ||
    !Number.isSafeInteger(invoice.amount_paid) ||
    !Number.isSafeInteger(item.current_period_start) ||
    !Number.isSafeInteger(item.current_period_end) ||
    item.current_period_start >= item.current_period_end ||
    item.current_period_end * 1000 <= now ||
    invoice.lines?.has_more !== false
  )
    return false;

  return invoice.lines.data.some(
    (line) =>
      line.parent?.type === "subscription_item_details" &&
      idOf(line.parent.subscription_item_details?.subscription_item) === item.id &&
      line.parent.subscription_item_details?.proration === false &&
      line.currency === expected.currency &&
      line.amount >= expected.amountCents &&
      line.period?.start === item.current_period_start &&
      line.period?.end === item.current_period_end,
  );
}
