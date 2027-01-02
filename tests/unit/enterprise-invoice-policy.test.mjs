import assert from "node:assert/strict";
import test from "node:test";
import {
  overageInvoiceMatches,
  overageInvoicePaymentAt,
  overageInvoicePriorStates,
  overageSendAllowed,
  paidEnterprisePeriod,
  recoverOverageInvoice,
} from "../../src/lib/enterprise-invoice-policy.mjs";

const period = {
  id: "p",
  request_id: "r",
  stripe_invoice_id: "in_1",
  stripe_customer_id: "cus_1",
  stripe_environment: "sandbox",
  invoice_amount_cents: 500,
  stripe_invoice_status: "open",
  invoice_send_requested_at: null,
  stripe_send_accepted_at: null,
};
const invoice = {
  id: "in_1",
  metadata: {
    kovaEnterpriseOveragePeriod: "p",
    kovaEnterpriseRequest: "r",
  },
  customer: "cus_1",
  livemode: false,
  currency: "usd",
  collection_method: "send_invoice",
  total: 500,
  lines: {
    has_more: false,
    data: [
      {
        amount: 500,
        metadata: {
          kovaEnterpriseOveragePeriod: "p",
        },
      },
    ],
  },
};
const item = {
  id: "si_1",
  current_period_start: 100,
  current_period_end: 200,
};
const expected = {
  subscriptionId: "sub_1",
  customerId: "cus_1",
  livemode: false,
  currency: "usd",
  amountCents: 500,
};
const paid = {
  status: "paid",
  livemode: false,
  currency: "usd",
  customer: "cus_1",
  amount_paid: 500,
  parent: {
    subscription_details: {
      subscription: "sub_1",
    },
  },
  lines: {
    has_more: false,
    data: [
      {
        parent: {
          type: "subscription_item_details",
          subscription_item_details: {
            subscription_item: "si_1",
            proration: false,
          },
        },
        currency: "usd",
        amount: 500,
        period: {
          start: 100,
          end: 200,
        },
      },
    ],
  },
};

test("only the bound finalized manual invoice can be delivered", () => {
  assert.equal(overageInvoiceMatches(invoice, period, "sandbox"), true);
  for (const patch of [
    { total: 501 },
    { currency: "eur" },
    { livemode: true },
    { collection_method: "charge_automatically" },
    { customer: "cus_other" },
    { metadata: { kovaEnterpriseOveragePeriod: "other" } },
    { lines: { has_more: true, data: invoice.lines.data } },
  ])
    assert.equal(overageInvoiceMatches({ ...invoice, ...patch }, period, "sandbox"), false);
});
test("delivery attempts are bounded to the provider idempotency window", () => {
  const claimed = { ...period, invoice_send_requested_at: "1970-01-01T00:00:00Z" };
  assert.equal(overageSendAllowed(period, 100000), true);
  assert.equal(overageSendAllowed(claimed, 100000), true);
  assert.equal(overageSendAllowed(claimed, 20 * 3600 * 1000), false);
  assert.equal(overageSendAllowed({ ...period, stripe_invoice_status: "paid" }), false);
  assert.equal(
    overageSendAllowed({ ...period, stripe_send_accepted_at: "2026-12-02T00:00:00Z" }),
    false,
  );
});
test("renewal requires a paid line for the exact subscription item and current period", () => {
  assert.equal(paidEnterprisePeriod(paid, item, expected, 150000), true);
  for (const patch of [
    { status: "open" },
    { amount_paid: 499 },
    { livemode: true },
    { customer: "cus_other" },
    { parent: { subscription_details: { subscription: "sub_other" } } },
    {
      lines: { has_more: false, data: [{ ...paid.lines.data[0], period: { start: 0, end: 100 } }] },
    },
  ])
    assert.equal(paidEnterprisePeriod({ ...paid, ...patch }, item, expected, 150000), false);
  assert.equal(paidEnterprisePeriod(paid, item, expected, 200000), false);
  assert.equal(paidEnterprisePeriod(paid, item, expected, 99000), false);
  assert.equal(
    paidEnterprisePeriod(
      { ...paid, lines: { has_more: false, data: null } },
      item,
      expected,
      150000,
    ),
    false,
  );
  assert.equal(
    paidEnterprisePeriod(
      { ...paid, lines: { has_more: false, data: [null] } },
      item,
      expected,
      150000,
    ),
    false,
  );
  assert.equal(
    paidEnterprisePeriod(
      { ...paid, lines: { has_more: false, data: [{ ...paid.lines.data[0], amount: "500" }] } },
      item,
      expected,
      150000,
    ),
    false,
  );
});

test("current paid invoices recover uncollectible debt without regressing terminal states", () => {
  assert.ok(overageInvoicePriorStates("paid").includes("uncollectible"));
  assert.ok(!overageInvoicePriorStates("open").includes("paid"));
  assert.ok(!overageInvoicePriorStates("uncollectible").includes("paid"));
  assert.ok(!overageInvoicePriorStates("paid").includes("void"));
  assert.deepEqual(overageInvoicePriorStates("unknown"), []);
});

test("an uncertain invoice claim can recover only a single complete Stripe match", () => {
  const pending = { ...period, stripe_invoice_id: null };
  const paidInvoice = { ...invoice, status: "paid" };
  const page = { data: [paidInvoice], has_more: false };
  assert.equal(recoverOverageInvoice(page, pending, "sandbox"), paidInvoice);
  assert.equal(recoverOverageInvoice({ ...page, has_more: true }, pending, "sandbox"), null);
  assert.equal(
    recoverOverageInvoice(
      { ...page, data: [paidInvoice, { ...paidInvoice, id: "in_2" }] },
      pending,
      "sandbox",
    ),
    null,
  );
  assert.equal(
    recoverOverageInvoice(
      { ...page, data: [{ ...paidInvoice, customer: "cus_other" }] },
      pending,
      "sandbox",
    ),
    null,
  );
  assert.equal(
    recoverOverageInvoice(
      {
        ...page,
        data: [{ ...paidInvoice, status: "draft", lines: { has_more: false, data: [] } }],
      },
      pending,
      "sandbox",
    ),
    null,
  );
});

test("paid overage status requires the full amount and a valid Stripe payment timestamp", () => {
  const settled = { status: "paid", amount_paid: 500, status_transitions: { paid_at: 100 } };
  assert.equal(overageInvoicePaymentAt(settled, 500), "1970-01-01T00:01:40.000Z");
  assert.equal(overageInvoicePaymentAt({ ...settled, amount_paid: 499 }, 500), null);
  assert.equal(overageInvoicePaymentAt({ ...settled, status: "open" }, 500), null);
  assert.equal(overageInvoicePaymentAt({ ...settled, status_transitions: {} }, 500), null);
  assert.equal(
    overageInvoicePaymentAt(
      { ...settled, status_transitions: { paid_at: Number.MAX_SAFE_INTEGER } },
      500,
    ),
    null,
  );
});
