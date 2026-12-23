import assert from "node:assert/strict";
import test from "node:test";
import { withEnterpriseWorkFeatures } from "../../work-runner/enterprise-features.mjs";
import { createEnterpriseWorkFeatureAuthority } from "../../work-runner/backend.mjs";
import { createWorkActionBroker } from "../../work-runner/action-broker.mjs";
import { withBrowserActions } from "../../work-runner/browser-manager.mjs";
import { configuredProvider } from "../../work-runner/provider.mjs";
import { HOSTED_CHAT_URL } from "../../src/lib/ai/kova-hosted-inference.server.mjs";
import { canonicalWorkInput, workInputHash } from "../../src/lib/work-execution-protocol.mjs";
import {
  signRunnerEnvelope,
  verifyRunnerInvocation,
} from "../../src/lib/work-runner-transport.mjs";

const input = {
  ownerId: crypto.randomUUID(),
  runId: crypto.randomUUID(),
  stepId: crypto.randomUUID(),
  epoch: 1,
  inputHash: "a".repeat(64),
  enterpriseScope: { organizationId: crypto.randomUUID(), revision: 1 },
};
const configuration = {
  origin: "https://runner.example.net",
  id: crypto.randomUUID(),
  build: "b".repeat(40),
  token: "t".repeat(40),
  signingKey: "s".repeat(40),
};
const coding = [{ feature: "autonomousCoding", units: { codingRuns: 1 } }];
function authority(calls, overrides = {}) {
  return async (_input, feature, units, _signal, operationId) => {
    calls.push(["admit", feature, units, operationId]);
    return {
      recheck: async () => {
        calls.push("check");
      },
      finish: async (actual) => {
        calls.push(["finish", actual]);
        return true;
      },
      ...overrides,
    };
  };
}
test("all feature allowances precede execution and verified settlement precedes output", async () => {
  const calls = [];
  assert.equal(
    await withEnterpriseWorkFeatures(authority(calls), input, coding, async () => {
      calls.push("execute");
      return "result";
    }),
    "result",
  );
  assert.deepEqual(calls, [
    ["admit", "autonomousCoding", { codingRuns: 1 }, undefined],
    "check",
    "execute",
    ["finish", { codingRuns: 1 }],
    "check",
  ]);
  await assert.rejects(
    withEnterpriseWorkFeatures(null, input, coding, async () => assert.fail("dispatch")),
    /unavailable/,
  );
});
test("denied scopes release unused units while ambiguous calls retain the full reservation", async () => {
  const pre = [];
  await assert.rejects(
    withEnterpriseWorkFeatures(
      authority(pre, {
        recheck: async () => {
          throw new Error("revoked");
        },
      }),
      input,
      coding,
      async () => assert.fail("dispatch"),
    ),
    /revoked/,
  );
  assert.deepEqual(pre.at(-1), ["finish", { codingRuns: 0 }]);
  const post = [];
  await assert.rejects(
    withEnterpriseWorkFeatures(authority(post), input, coding, async () => {
      throw new Error("timeout");
    }),
    /timeout/,
  );
  assert.deepEqual(post.at(-1), ["finish", null]);
  const unsettled = [];
  await assert.rejects(
    withEnterpriseWorkFeatures(
      authority(unsettled, { finish: async () => false }),
      input,
      coding,
      async () => "private",
    ),
    /settlement_unconfirmed/,
  );
  assert.equal(
    unsettled.filter((value) => Array.isArray(value) && value[0] === "finish").length,
    0,
  );
});
test("combined actions settle every independent grant even when an earlier receipt is unconfirmed", async (t) => {
  const features = [
    { feature: "cloudBrowser", units: { cloudBrowserSeconds: 30 }, duration: true },
    { feature: "computerUse", units: { computerUseSeconds: 30 }, duration: true },
  ];
  for (const mode of ["denied", "lost-response"]) {
    await t.test(mode, async () => {
      const receipts = [];
      let checks = 0;
      let executions = 0;
      const authorize = async (_input, feature) => ({
        recheck: async () => {
          checks++;
        },
        finish: async (actual) => {
          receipts.push([feature, actual]);
          if (feature === "cloudBrowser") {
            if (mode === "lost-response") throw new Error("receipt response lost");
            return false;
          }
          return true;
        },
      });
      await assert.rejects(
        withEnterpriseWorkFeatures(authorize, input, features, async () => {
          executions++;
          return "private browser result";
        }),
        mode === "denied" ? /settlement_unconfirmed/ : /receipt response lost/,
      );
      assert.equal(executions, 1);
      assert.equal(checks, 2);
      assert.deepEqual(
        receipts.map(([feature]) => feature),
        ["cloudBrowser", "computerUse"],
      );
      assert.equal(receipts[0][1].cloudBrowserSeconds, receipts[1][1].computerUseSeconds);
      assert.ok(receipts[1][1].computerUseSeconds >= 1 && receipts[1][1].computerUseSeconds <= 30);
    });
  }
});

test("a duration exceeding one grant preserves it without stranding other receipts", async () => {
  const receipts = [];
  const features = [
    { feature: "cloudBrowser", units: { cloudBrowserSeconds: 1 }, duration: true },
    { feature: "computerUse", units: { computerUseSeconds: 30 }, duration: true },
  ];
  const authorize = async (_input, feature) => ({
    recheck: async () => {},
    finish: async (actual) => {
      receipts.push([feature, actual]);
      return true;
    },
  });
  await assert.rejects(
    withEnterpriseWorkFeatures(authorize, input, features, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1050));
      return "private result";
    }),
    /duration_exceeded/,
  );
  assert.deepEqual(receipts[0], ["cloudBrowser", null]);
  assert.equal(receipts[1][0], "computerUse");
  assert.ok(receipts[1][1].computerUseSeconds >= 2 && receipts[1][1].computerUseSeconds <= 30);
});

test("the signed callback authenticates every field and its response nonce", async () => {
  const seen = [];
  const reservation = crypto.randomUUID();
  const fetcher = async (_url, init) => {
    const envelope = JSON.parse(init.body);
    const verified = await verifyRunnerInvocation(
      configuration,
      init.body,
      init.headers["X-Kova-Signature"],
    );
    seen.push(verified.payload);
    const grant = {
      allowed: true,
      feature: "autonomousCoding",
      units: { codingRuns: 1 },
      runId: input.runId,
      reservationId: reservation,
      settled: true,
    };
    const body = JSON.stringify({
      protocol: "kova-work-v1",
      runnerId: configuration.id,
      build: configuration.build,
      requestId: envelope.requestId,
      at: Date.now(),
      payload: grant,
    });
    return new Response(body, {
      headers: {
        "Content-Type": "application/json",
        "X-Kova-Signature": await signRunnerEnvelope(configuration.signingKey, "response", body),
      },
    });
  };
  const grant = await createEnterpriseWorkFeatureAuthority(
    configuration,
    "https://kova.example.net",
    fetcher,
  )(input, "autonomousCoding", { codingRuns: 1 });
  await grant.recheck();
  assert.equal(await grant.finish({ codingRuns: 1 }), true);
  assert.deepEqual(
    seen.map((value) => value.phase),
    ["admit", "check", "finish"],
  );
  assert.equal(seen[0].inputHash, input.inputHash);
  await assert.rejects(
    createEnterpriseWorkFeatureAuthority(configuration, "https://kova.example.net", async () =>
      Response.json({ allowed: true }),
    )(input, "autonomousCoding", { codingRuns: 1 }),
    /signature/,
  );
  for (const patch of [
    { feature: "billing" },
    { ownerId: "forged" },
    { phase: "finish", units: { codingRuns: -1 }, reservationId: reservation },
    { injected: true },
  ]) {
    const raw = JSON.stringify({
      protocol: "kova-work-v1",
      runnerId: configuration.id,
      build: configuration.build,
      requestId: crypto.randomUUID(),
      at: Date.now(),
      operation: "enterprise_feature",
      payload: {
        runId: input.runId,
        ownerId: input.ownerId,
        stepId: input.stepId,
        epoch: 1,
        inputHash: input.inputHash,
        phase: "admit",
        feature: "autonomousCoding",
        ...patch,
      },
    });
    await assert.rejects(
      verifyRunnerInvocation(
        configuration,
        raw,
        await signRunnerEnvelope(configuration.signingKey, "request", raw),
      ),
    );
  }
});
test("plugins meter the actual approved operation and never dispatch without Enterprise authority", async () => {
  const operation = {
    id: "read_docs",
    action: "read",
    url: "https://provider.example.net/docs",
    method: "GET",
    response: "text",
    public: true,
  };
  const approved = {
    operationId: operation.id,
    method: operation.method,
    url: operation.url,
    body: null,
  };
  const bound = {
    ...input,
    approval: {
      id: crypto.randomUUID(),
      status: "approved",
      action: operation.action,
      expiresAt: Date.now() + 30000,
      canonicalInput: canonicalWorkInput(approved),
      inputHash: await workInputHash(approved),
    },
  };
  let dispatches = 0;
  const fetcher = async () => {
    dispatches++;
    return new Response("Docs");
  };
  await assert.rejects(
    createWorkActionBroker({ operations: [operation] }, fetcher).execute(bound, {}),
    /unavailable/,
  );
  assert.equal(dispatches, 0);
  const calls = [];
  const broker = createWorkActionBroker(
    { operations: [operation], authorizeFeature: authority(calls) },
    fetcher,
  );
  assert.equal((await broker.execute(bound, {})).outcome, "completed");
  assert.deepEqual(calls[0], ["admit", "plugins", { pluginCalls: 1 }, "read_docs"]);
  assert.deepEqual(calls.at(-2), ["finish", { pluginCalls: 1 }]);
});
test("browser clicks meter actual bounded browser and computer duration before return", async () => {
  const calls = [];
  const browser = {
    validate: (_action, operation) => operation,
    execute: async () => ({ outcome: "completed" }),
  };
  const broker = withBrowserActions({}, browser, authority(calls));
  assert.equal(
    (
      await broker.execute(
        {
          ...input,
          approval: {
            action: "browser_interact",
            canonicalInput: JSON.stringify({ operation: "click" }),
          },
        },
        {},
      )
    ).outcome,
    "completed",
  );
  assert.deepEqual(
    calls.filter((value) => Array.isArray(value) && value[0] === "admit").map((value) => value[1]),
    ["cloudBrowser", "computerUse"],
  );
  assert.deepEqual(
    calls.filter((value) => Array.isArray(value) && value[0] === "finish"),
    [
      ["finish", { cloudBrowserSeconds: 1 }],
      ["finish", { computerUseSeconds: 1 }],
    ],
  );
});

test("ordinary specialist delegation never adds an invented acceleration charge", async () => {
  let billed = false;
  const provider = configuredProvider(
    {
      responsesUrl: HOSTED_CHAT_URL,
      models: ["kova-argon-4.6"],
      providerKey: "personal".repeat(5),
      enterpriseProviderKey: "enterprise".repeat(5),
      enterpriseNoTrainingVerified: true,
      authorizeFeature: async () => {
        billed = true;
        throw new Error("Unexpected acceleration charge");
      },
    },
    async (_url, init) => {
      assert.equal(init.headers.Authorization, `Bearer ${"enterprise".repeat(5)}`);
      return Response.json({
        model: "gpt-6-luna",
        status: "completed",
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  kind: "delegate",
                  specialists: [
                    { role: "research", objective: "Review supplied text", context: [] },
                  ],
                }),
              },
            ],
          },
        ],
        usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 },
      });
    },
  );
  const result = await provider.reason(
    {
      ...input,
      reservationId: crypto.randomUUID(),
      model: "kova-argon-4.6",
      phase: "coordinator",
      coordinatorObjective: "Review text",
      objective: "Review text",
      directions: [],
      maxOutputTokens: 100,
      maxTokens: 1000,
      maxCostMicros: 1000,
    },
    { signal: new AbortController().signal },
  );
  assert.equal(result.status, "delegated");
  assert.equal(result.receipt.inputTokens, 2);
  assert.equal(billed, false);
});
