import test from "node:test";
import assert from "node:assert/strict";
import {
  voiceModelPolicy,
  eligibleVoiceModel,
  issueVoiceModelReceipt,
  verifyVoiceModelReceipt,
} from "../../src/lib/voice/openai-model-eligibility.server.mjs";

const secret = "fixture signing key that is long enough for HMAC";
const variables = {
  KOVA_VOICE_OPENAI_MODELS_JSON: JSON.stringify(["test-model.one", "test-model-two"]),
  KOVA_VOICE_MODEL_PROOF_SECRET: secret,
};
const env =
  (overrides = {}) =>
  (name) =>
    ({ ...variables, ...overrides })[name];
const identity = {
  ownerId: "owner-123",
  chatId: "chat-456",
  messageId: "assistant-789",
  content: "This is the exact completed reply.",
};
const selected = { provider: "openai", modelId: "test-model.one" };

test("only an explicit, valid, nonempty exact OpenAI model list enables voice", () => {
  const policy = voiceModelPolicy(env());
  assert.equal(policy.valid, true);
  assert.equal(eligibleVoiceModel(policy, selected), true);
  assert.equal(eligibleVoiceModel(policy, { ...selected, modelId: "test-model" }), false);
  assert.equal(eligibleVoiceModel(policy, { ...selected, modelId: "TEST-model.one" }), false);
  assert.equal(eligibleVoiceModel(policy, { ...selected, provider: "azure" }), false);
  assert.equal(eligibleVoiceModel(policy, { ...selected, modelId: "test-model.one/../" }), false);
  for (const raw of [
    undefined,
    "",
    "broken",
    "{}",
    "[]",
    '["test-model.one", "test-model.one"]',
    '["test-model.one", 1]',
    '["test-model.one "]',
    JSON.stringify(["test-model.one".repeat(20)]),
  ]) {
    const malformed = voiceModelPolicy(env({ KOVA_VOICE_OPENAI_MODELS_JSON: raw }));
    assert.equal(malformed.valid, false, String(raw));
    assert.equal(eligibleVoiceModel(malformed, selected), false);
    assert.equal(issueVoiceModelReceipt(malformed, { ...identity, ...selected }), null);
  }
  for (const key of [undefined, "short"]) {
    assert.equal(voiceModelPolicy(env({ KOVA_VOICE_MODEL_PROOF_SECRET: key })).valid, false);
  }
});

test("hosted Kova models require a second exact server allowlist and signed receipt", () => {
  const hostedModels = ["kova-argon-4.6", "kova-neon-4.6", "kova-xenon-5"];
  const policy = voiceModelPolicy(
    env({ KOVA_VOICE_HOSTED_MODELS_JSON: JSON.stringify(hostedModels) }),
  );
  assert.equal(policy.valid, true);
  for (const modelId of hostedModels) {
    const selectedHosted = { provider: "openrouter", modelId };
    assert.equal(eligibleVoiceModel(policy, selectedHosted), true);
    const receipt = issueVoiceModelReceipt(policy, { ...identity, ...selectedHosted });
    assert.equal(typeof receipt, "string");
    assert.deepEqual(verifyVoiceModelReceipt(policy, receipt, identity), selectedHosted);
    assert.equal(
      verifyVoiceModelReceipt(
        voiceModelPolicy(env({ KOVA_VOICE_HOSTED_MODELS_JSON: undefined })),
        receipt,
        identity,
      ),
      null,
      "Revoking the hosted allowlist invalidates existing receipts",
    );
  }
  for (const provider of ["openai", "azure_openai", "client", "unknown"]) {
    assert.equal(
      eligibleVoiceModel(policy, { provider, modelId: "kova-argon-4.6" }),
      false,
      "Hosted model may not be spoofed as a different provider",
    );
  }
  for (const raw of ['["other-model"]', '["kova-argon-4.6", "kova-argon-4.6"]', "[]", "bad"]) {
    const malformed = voiceModelPolicy(env({ KOVA_VOICE_HOSTED_MODELS_JSON: raw }));
    assert.equal(malformed.valid, false, raw);
    assert.equal(
      eligibleVoiceModel(malformed, { provider: "openai", modelId: selected.modelId }),
      false,
      "Invalid hosted config must fail the entire speech policy closed",
    );
  }
  const hostedOnly = voiceModelPolicy(
    env({
      KOVA_VOICE_OPENAI_MODELS_JSON: undefined,
      KOVA_VOICE_HOSTED_MODELS_JSON: JSON.stringify(["kova-xenon-5"]),
    }),
  );
  assert.equal(hostedOnly.valid, true);
  assert.equal(
    eligibleVoiceModel(hostedOnly, { provider: "openrouter", modelId: "kova-xenon-5" }),
    true,
  );
  const azure = { provider: "azure_openai", modelId: selected.modelId };
  const azureReceipt = issueVoiceModelReceipt(policy, { ...identity, ...azure });
  assert.deepEqual(verifyVoiceModelReceipt(policy, azureReceipt, identity), azure);
});

test("current hosted aliases authorize only the corresponding OpenAI foundation", () => {
  const mapping = {
    "kova-argon-4.6": "gpt-6-luna",
    "kova-neon-4.6": "gpt-6.1-terra",
    "kova-xenon-5": "gpt-6.1-sol",
    "kova-argon-4.5": "gpt-5.6-luna",
    "kova-neon-4.5": "gpt-5.6-terra",
    "kova-xenon-4.6": "gpt-6-sol",
    "kova-xenon-6.1": "gpt-6-astra",
  };
  for (const [alias, foundation] of Object.entries(mapping)) {
    const policy = voiceModelPolicy(
      env({
        KOVA_VOICE_OPENAI_MODELS_JSON: undefined,
        KOVA_VOICE_HOSTED_MODELS_JSON: JSON.stringify([alias]),
      }),
    );
    assert.equal(policy.valid, true);
    const model = { provider: "openai", modelId: foundation };
    assert.equal(eligibleVoiceModel(policy, model), true);
    const receipt = issueVoiceModelReceipt(policy, { ...identity, ...model });
    assert.equal(typeof receipt, "string");
    assert.deepEqual(verifyVoiceModelReceipt(policy, receipt, identity), model);
    assert.equal(eligibleVoiceModel(policy, { ...model, provider: "azure_openai" }), false);
    assert.equal(eligibleVoiceModel(policy, { ...model, modelId: alias }), false);
    for (const other of Object.values(mapping).filter((id) => id !== foundation)) {
      assert.equal(eligibleVoiceModel(policy, { ...model, modelId: other }), false);
    }
    const revoked = voiceModelPolicy(
      env({ KOVA_VOICE_HOSTED_MODELS_JSON: undefined }),
    );
    assert.equal(verifyVoiceModelReceipt(revoked, receipt, identity), null);
  }
});

test("signed proof authenticates exact owner, chat, message, content and model", () => {
  const policy = voiceModelPolicy(env());
  const receipt = issueVoiceModelReceipt(policy, { ...identity, ...selected });
  assert.equal(typeof receipt, "string");
  assert.deepEqual(verifyVoiceModelReceipt(policy, receipt, identity), selected);
  assert.equal(
    Buffer.from(receipt.split(".")[0], "base64url").toString().includes(identity.content),
    false,
  );
  for (const changed of [
    { ...identity, ownerId: "other-owner" },
    { ...identity, chatId: "other-chat" },
    { ...identity, messageId: "other-message" },
    { ...identity, content: "This is the exact completed reply!" },
  ])
    assert.equal(verifyVoiceModelReceipt(policy, receipt, changed), null);
  assert.equal(
    verifyVoiceModelReceipt(
      voiceModelPolicy(env({ KOVA_VOICE_OPENAI_MODELS_JSON: '["test-model-two"]' })),
      receipt,
      identity,
    ),
    null,
  );
  assert.equal(
    verifyVoiceModelReceipt(
      voiceModelPolicy(env({ KOVA_VOICE_MODEL_PROOF_SECRET: `${secret}-rotated` })),
      receipt,
      identity,
    ),
    null,
  );
});

test("malformed and forged proofs fail closed", () => {
  const policy = voiceModelPolicy(env());
  assert.equal(
    issueVoiceModelReceipt(policy, { ...identity, provider: "azure", modelId: selected.modelId }),
    null,
  );
  assert.equal(
    issueVoiceModelReceipt(policy, { ...identity, provider: "openai", modelId: "unlisted" }),
    null,
  );
  assert.equal(issueVoiceModelReceipt(policy, { ...identity, ...selected, messageId: "" }), null);
  const receipt = issueVoiceModelReceipt(policy, { ...identity, ...selected });
  for (const forged of [
    "",
    "bad",
    `${receipt}x`,
    `${receipt.slice(0, -1)}${receipt.endsWith("A") ? "B" : "A"}`,
    `${receipt.split(".")[0].replace(/.$/, "A")}.${receipt.split(".")[1]}`,
  ]) {
    if (forged !== receipt) assert.equal(verifyVoiceModelReceipt(policy, forged, identity), null);
  }
});
