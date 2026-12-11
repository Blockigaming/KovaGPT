import assert from "node:assert/strict";
import test from "node:test";
import {
  quoteEnterpriseMonthlyCredits,
  WORKPLACE_REQUIREMENTS,
  ENTERPRISE_REQUIREMENTS,
} from "../../src/lib/workplace-offerings.mjs";

test("Enterprise quote allocates only the paid monthly API component, without rollover", () => {
  assert.deepEqual(quoteEnterpriseMonthlyCredits(50_000, 10_000), {
    monthlyFeeCents: 50_000,
    apiAllocationCents: 10_000,
    serviceFeeCents: 40_000,
    monthlyCreditsCents: 10_000,
    rollover: false,
  });
  assert.equal(quoteEnterpriseMonthlyCredits(1_500_000, 1_000_000).monthlyCreditsCents, 1_000_000);
  for (const [fee, allocation] of [
    [50_000, 9_999],
    [2_000_000, 1_000_001],
    [9_999, 10_000],
    [10_000, 10_000.5],
    [Infinity, 10_000],
    [-10_000, 10_000],
  ])
    assert.throws(() => quoteEnterpriseMonthlyCredits(fee, allocation));
  assert.equal(WORKPLACE_REQUIREMENTS.length, 8);
  assert.equal(ENTERPRISE_REQUIREMENTS.length, 11);
});
