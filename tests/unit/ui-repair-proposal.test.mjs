import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CONSUMER_MODEL } from "../../src/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "../../src/lib/kova-foundation-models.mjs";
import { proposeUiRepair } from "../../scripts/ci/ui-repair-proposal.mjs";

const evidence = {
  sourceSha: "a".repeat(40),
  test: "dialog stays inside the viewport",
  project: "webkit-390",
  path: "src/styles/assistant-overlays.css",
  source: ".panel { width: 410px; }",
  screenshot: Buffer.from("89504e470d0a1a0a", "hex"),
};
const proposal = { reason: "Keep the panel inside the viewport.", before: "410px", after: "100%" };

test("disabled and unfunded repair requests cannot call the model", async () => {
  const requestModel = () => assert.fail("unexpected model call");
  assert.deepEqual(await proposeUiRepair({ requestModel }), { status: "disabled" });
  const result = await proposeUiRepair({
    enabled: true,
    evidence,
    authorize: async () => false,
    requestModel,
  });
  assert.deepEqual(result, { status: "not-authorized" });
});

test("proposes one edit with the Free-plan model without touching the source", async () => {
  const result = await proposeUiRepair({
    enabled: true,
    evidence,
    authorize: async ({ model }) => model === HOSTED_MODEL_MAP[DEFAULT_CONSUMER_MODEL],
    requestModel: async ({ path, source }) => {
      assert.equal(path, evidence.path);
      assert.equal(source, evidence.source);
      return proposal;
    },
  });
  assert.equal(result.status, "proposed");
  assert.equal(result.sourceSha, evidence.sourceSha);
  assert.equal(result.after, "100%");
  assert.match(evidence.source, /410px/);
});

test("rejects excluded paths and ambiguous or external-resource edits", async () => {
  const options = { enabled: true, authorize: async () => true };
  const excluded = await proposeUiRepair({
    ...options,
    evidence: { ...evidence, path: ".github/workflows/ci.yml" },
  });
  const ambiguous = await proposeUiRepair({
    ...options,
    evidence: { ...evidence, source: "410px 410px" },
    requestModel: async () => proposal,
  });
  const remote = await proposeUiRepair({
    ...options,
    evidence,
    requestModel: async () => ({ ...proposal, after: "url(https://example.com/style)" }),
  });
  assert.equal(excluded.status, "invalid-evidence");
  assert.equal(ambiguous.status, "ambiguous-edit");
  assert.equal(remote.status, "invalid-proposal");
});
