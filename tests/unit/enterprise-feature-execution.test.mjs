import assert from "node:assert/strict";
import test from "node:test";
import {
  enterpriseCostMicros,
  runEnterpriseFeature,
} from "../../src/lib/enterprise-feature-execution.mjs";

const fixture = (changes = {}) => {
  const calls = [];
  return {
    calls,
    input: {
      signal: new AbortController().signal,
      units: { images: 1 },
      reserve: async () => {
        calls.push("reserve");
      },
      recheck: async () => {
        calls.push("recheck");
      },
      execute: async () => {
        calls.push("execute");
        return { costMicros: 123, value: "image" };
      },
      finish: async (units, cost) => {
        calls.push([units, cost]);
        return true;
      },
      ...changes,
    },
  };
};

test("feature dispatch follows admission and settles before releasing the result", async () => {
  const { input, calls } = fixture();
  assert.equal(await runEnterpriseFeature(input), "image");
  assert.deepEqual(calls, ["reserve", "recheck", "execute", [{ images: 1 }, 123], "recheck"]);
});

test("denied admission never dispatches or settles", async () => {
  const { input, calls } = fixture({
    reserve: async () => {
      throw new Error("quota");
    },
  });
  await assert.rejects(runEnterpriseFeature(input), /quota/);
  assert.deepEqual(calls, []);
});

test("revocation before dispatch releases only known unused reservation", async () => {
  const { input, calls } = fixture({
    recheck: async () => {
      throw new Error("revoked");
    },
  });
  await assert.rejects(runEnterpriseFeature(input), /revoked/);
  assert.deepEqual(calls, ["reserve", [{ images: 0 }, 0]]);
});

test("ambiguous provider error retains all reserved units and cost", async () => {
  const { input, calls } = fixture({
    execute: async () => {
      throw new Error("timeout");
    },
  });
  await assert.rejects(runEnterpriseFeature(input), /timeout/);
  assert.deepEqual(calls, ["reserve", "recheck", [null, null]]);
});

test("unconfirmed settlement never releases output or attempts a refund", async () => {
  let finishes = 0;
  const { input, calls } = fixture({
    finish: async () => {
      finishes++;
      return false;
    },
  });
  await assert.rejects(runEnterpriseFeature(input), /settlement_unconfirmed/);
  assert.equal(finishes, 1);
  assert.deepEqual(calls, ["reserve", "recheck", "execute"]);
});

test("revocation after successful settlement withholds the response", async () => {
  let checks = 0;
  const { input, calls } = fixture({
    recheck: async () => {
      if (++checks === 2) throw new Error("revoked");
    },
  });
  await assert.rejects(runEnterpriseFeature(input), /revoked/);
  assert.deepEqual(calls, ["reserve", "execute", [{ images: 1 }, 123]]);
});

test("already aborted requests do not reserve", async () => {
  const controller = new AbortController();
  controller.abort();
  const { input, calls } = fixture({ signal: controller.signal });
  await assert.rejects(runEnterpriseFeature(input), { name: "AbortError" });
  assert.deepEqual(calls, []);
});

test("minor-unit conversion is bounded and rounds upward", () => {
  assert.equal(enterpriseCostMicros(1), 10000);
  assert.equal(enterpriseCostMicros(0.00001), 1);
  assert.equal(enterpriseCostMicros(2.5), 25000);
  for (const value of [-1, NaN, Infinity, 10001, "5"])
    assert.throws(() => enterpriseCostMicros(value), /pricing_invalid/);
});
