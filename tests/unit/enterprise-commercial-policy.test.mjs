import assert from "node:assert/strict";
import test from "node:test";
import { enterpriseCommercialErrors } from "../../src/lib/enterprise-commercial-policy.mjs";

const offer = {
  currency: "usd",
  interval: "month",
  seatPriceCents: 0,
  trialDays: 0,
  entitlements: {
    creditReset: "monthly",
    apiCredits: 10_000,
    features: { workspaceAdministration: true, memberInvitations: true },
    administration: ["members"],
  },
};
test("negotiated monthly workspace price includes member invitations and expiring credits", () => {
  assert.deepEqual(enterpriseCommercialErrors(offer, 50_000), []);
  for (const [patch, field] of [
    [{ seatPriceCents: 2000 }, "seatPriceCents"],
    [{ interval: "year" }, "interval"],
    [{ currency: "eur" }, "currency"],
    [{ trialDays: 7 }, "trialDays"],
  ]) {
    assert.ok(
      enterpriseCommercialErrors({ ...offer, ...patch }, 50_000).some(([key]) => key === field),
    );
  }
});
test("monthly API credit allocation is bounded by the agreed price and cannot roll over", () => {
  for (const apiCredits of [9999, 1_000_001, 50_001, 10_000.5]) {
    assert.ok(
      enterpriseCommercialErrors(
        { ...offer, entitlements: { ...offer.entitlements, apiCredits } },
        50_000,
      ).some(([key]) => key === "entitlements.apiCredits"),
    );
  }
  assert.ok(
    enterpriseCommercialErrors(
      { ...offer, entitlements: { ...offer.entitlements, creditReset: "never" } },
      50_000,
    ).some(([key]) => key === "entitlements.creditReset"),
  );
  assert.ok(
    enterpriseCommercialErrors(
      { ...offer, entitlements: { ...offer.entitlements, administration: [] } },
      50_000,
    ).some(([key]) => key === "entitlements.administration"),
  );
});
