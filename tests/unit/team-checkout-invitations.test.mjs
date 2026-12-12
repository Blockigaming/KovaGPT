import assert from "node:assert/strict";
import test from "node:test";
import {
  validateTeamCheckoutConfig,
  paidTeamCheckoutMatches,
} from "../../src/lib/team-billing-policy.mjs";

const selection = { standard: 2, premium: 1, interval: "month" };
test("checkout reserves the owner seat and normalizes unique invitees", () => {
  const invitees = [
    { email: "B@Example.invalid", seat: "premium" },
    { email: " a@example.invalid ", seat: "standard" },
  ];
  assert.deepEqual(validateTeamCheckoutConfig({ ...selection, invitees }), {
    ...selection,
    invitees: [
      { email: "a@example.invalid", seat: "standard" },
      { email: "b@example.invalid", seat: "premium" },
    ],
  });
  assert.deepEqual(validateTeamCheckoutConfig(selection), selection);
  for (const invalid of [
    [invitees[0], { ...invitees[0], email: "b@example.invalid" }],
    [invitees[1], { email: "c@example.invalid", seat: "standard" }],
    [{ email: "bad,email@example.invalid", seat: "premium" }],
    [{ email: "owner@example.invalid", seat: "standard" }],
    [{ email: "a@example.invalid", seat: "admin" }],
  ]) {
    assert.throws(() =>
      validateTeamCheckoutConfig({ ...selection, invitees: invalid }, "owner@example.invalid"),
    );
  }
  assert.throws(() =>
    validateTeamCheckoutConfig({
      standard: 0,
      premium: 2,
      interval: "month",
      invitees: [
        { email: "a@example.invalid", seat: "premium" },
        { email: "b@example.invalid", seat: "premium" },
      ],
    }),
  );
});

test("saved invitations cannot be released by unpaid or mismatched checkouts", () => {
  const now = 1000;
  const team = {
    status: "active",
    paid_until: new Date(now + 60_000).toISOString(),
    checkout_session: "cs_paid",
    subscription_id: "sub_paid",
    customer_id: "cus_paid",
    checkout_generation: "generation",
  };
  const session = {
    id: "cs_paid",
    livemode: true,
    mode: "subscription",
    status: "complete",
    payment_status: "paid",
    customer: "cus_paid",
    subscription: "sub_paid",
    client_reference_id: "generation",
  };
  assert.equal(paidTeamCheckoutMatches(team, session, now), true);
  for (const patch of [
    { payment_status: "unpaid" },
    { status: "open" },
    { livemode: false },
    { customer: "cus_other" },
    { subscription: "sub_other" },
    { id: "cs_other" },
    { client_reference_id: "other" },
    { mode: "payment" },
  ]) {
    assert.equal(paidTeamCheckoutMatches(team, { ...session, ...patch }, now), false);
  }
  assert.equal(paidTeamCheckoutMatches({ ...team, billing_hold: true }, session, now), false);
  assert.equal(paidTeamCheckoutMatches({ ...team, status: "trialing" }, session, now), false);
  assert.equal(paidTeamCheckoutMatches(team, session, now + 60_000), false);
});
