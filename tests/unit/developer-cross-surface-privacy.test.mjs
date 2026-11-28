import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDeveloperUsageScope,
  publicDeveloperUsageFields,
} from "../../src/lib/pricing/developer-usage-privacy.mjs";

const row = {
  id: "request-a",
  account_id: "account-a",
  project_id: "project-a",
  api_key_id: "key-a",
  public_model: "kova-test",
  capability: "chat",
  currency: "USD",
  settlement_state: "settled",
  maximum_reserved_charge: 2,
  final_customer_charge: 1,
  created_at: "2026-11-28T00:00:00Z",
  settled_at: "2026-11-28T00:00:01Z",
  authoritative_usage: { input_tokens: 5, provider_private: "synthetic-secret" },
  secret_digest: "synthetic-secret",
  provider_request_id: "synthetic-secret",
  consumer_chat_id: "synthetic-secret",
  raw_request: { authorization: "synthetic-secret" },
};
const bearer = {
  accountIds: ["account-a"],
  projectId: "project-a",
  keyId: "key-a",
};
const owner = { accountIds: ["account-a"] };

for (const [name, scope, replacement] of [
  ["foreign account", bearer, { account_id: "account-b" }],
  ["sibling project", bearer, { project_id: "project-b" }],
  ["sibling key", bearer, { api_key_id: "key-b" }],
  ["consumer resource", bearer, { account_id: null, project_id: null, api_key_id: null }],
  ["foreign owner console account", owner, { account_id: "account-b" }],
  ["unexpected request detail", { ...bearer, requestId: row.id }, { id: "request-b" }],
  ["missing scope metadata", bearer, { project_id: undefined }],
]) {
  test(`usage boundary fails closed for ${name}, including mixed pages`, () => {
    assert.throws(
      () => assertDeveloperUsageScope([row, { ...row, ...replacement }], scope),
      { message: "developer_storage_unavailable" },
    );
  });
}

test("valid scope preserves rows; empty and malformed results fail safely", () => {
  assert.deepEqual(assertDeveloperUsageScope([row], bearer), [row]);
  assert.deepEqual(assertDeveloperUsageScope([], bearer), []);
  assert.throws(() => assertDeveloperUsageScope([row], { accountIds: [] }));
  assert.throws(() => assertDeveloperUsageScope([null], owner));
  assert.throws(() => assertDeveloperUsageScope(null, owner));
});

test("bearer list/detail projection excludes credentials, consumer IDs and owner metadata", () => {
  const result = publicDeveloperUsageFields(row);
  assert.deepEqual(Object.keys(result), [
    "id",
    "public_model",
    "capability",
    "currency",
    "settlement_state",
    "maximum_reserved_charge",
    "final_customer_charge",
    "created_at",
    "settled_at",
  ]);
  assert.equal(result.id, row.id);
  assert.equal(result.final_customer_charge, 1);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-secret|account-a|project-a|key-a/);
});

test("owner console/export permits identifiers, never credentials or private provider data", () => {
  const result = publicDeveloperUsageFields(row, true);
  assert.equal(result.account_id, row.account_id);
  assert.equal(result.project_id, row.project_id);
  assert.equal(result.api_key_id, row.api_key_id);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-secret|authoritative_usage/);
  assert.equal(publicDeveloperUsageFields(row, 1).account_id, undefined);
});
