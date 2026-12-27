import assert from "node:assert/strict";
import test from "node:test";
import { memoryHandlerFixture } from "../helpers/memory-handler-fixture.mjs";

const get = (owner = "owner") =>
  new Request("https://kova.invalid/api/memory?accountSummary=1", {
    headers: { "X-Kova-Owner": owner },
  });

const save = (text, expectedVersion, owner = "owner") =>
  new Request("https://kova.invalid/api/memory", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Kova-Owner": owner },
    body: JSON.stringify({ operation: "save_account_summary", text, expectedVersion }),
  });

test("summary edits and clearing are persisted and returned by the owner-bound API", async () => {
  const { handlers } = memoryHandlerFixture();
  const initial = await handlers.GET({ request: get() });
  assert.equal(initial.status, 200);
  assert.deepEqual(await initial.json(), { text: "", version: null, sourceId: null });
  const first = await handlers.POST({ request: save("I prefer concise answers.", null) });
  assert.equal(first.status, 200);
  const summary = await first.json();
  assert.equal(summary.text, "I prefer concise answers.");
  assert.ok(summary.version);
  const loaded = await handlers.GET({ request: get() });
  assert.deepEqual(await loaded.json(), summary);
  const clear = await handlers.POST({ request: save("", summary.version) });
  assert.equal(clear.status, 200);
  assert.equal((await clear.json()).text, "");
  assert.equal((await (await handlers.GET({ request: get() })).json()).text, "");
});

test("a stale version cannot overwrite a more recent account memory edit", async () => {
  const fixture = memoryHandlerFixture();
  assert.equal(
    (await fixture.handlers.POST({ request: save("Current summary", null) })).status,
    200,
  );
  const stale = await fixture.handlers.POST({ request: save("Stale overwrite", null) });
  assert.equal(stale.status, 409);
  assert.equal(fixture.getSummary().text, "Current summary");
});

test("different principals, unverified writes and invalid summary lengths fail closed", async () => {
  const fixture = memoryHandlerFixture();
  assert.equal((await fixture.handlers.GET({ request: get("other") })).status, 409);
  assert.equal(
    (await fixture.handlers.POST({ request: save("Not yours", null, "other") })).status,
    409,
  );
  assert.equal(
    (await fixture.handlers.POST({ request: save("x".repeat(12001), null) })).status,
    400,
  );
  const unverified = memoryHandlerFixture({ verified: false });
  assert.equal((await unverified.handlers.POST({ request: save("No", null) })).status, 403);
  assert.equal(fixture.getSummary().text, "");
});

test("memory saves and deletion honor only the pinned Azure staging origin after TLS termination", async () => {
  const host = "ca-kovagpt-staging.cluster.eastus.azurecontainerapps.io";
  const origin = "https://" + host;
  const azure = {
    AZURE_ENVIRONMENT: "staging",
    CONTAINER_APP_NAME: "ca-kovagpt-staging",
    KOVA_AZURE_PUBLIC_ORIGIN: origin,
  };
  const request = (method, overrides = {}) =>
    new Request("http://" + host + "/api/memory?chatId=example", {
      method,
      headers: {
        host,
        origin,
        "x-forwarded-proto": "https",
        "x-forwarded-host": host,
        "sec-fetch-site": "same-origin",
        "X-Kova-Owner": "owner",
        "Content-Type": "application/json",
        ...overrides,
      },
      body:
        method === "POST"
          ? JSON.stringify({
              operation: "save_account_summary",
              text: "Use concise answers.",
              expectedVersion: null,
            })
          : undefined,
    });
  for (const method of ["POST", "DELETE"]) {
    const { handlers, calls, getSummary } = memoryHandlerFixture({ azure });
    for (const overrides of [
      { origin: "https://other.invalid" },
      { origin: "null" },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
      { "x-forwarded-proto": "http" },
      { "x-forwarded-host": "other.invalid" },
      { host: "other.invalid" },
    ]) {
      assert.equal((await handlers[method]({ request: request(method, overrides) })).status, 403);
    }
    assert.equal(calls.length, 0);
    assert.equal(getSummary().text, "");
    for (const env of [{}, { ...azure, AZURE_ENVIRONMENT: "production" }]) {
      const other = memoryHandlerFixture({ azure: env });
      assert.equal((await other.handlers[method]({ request: request(method) })).status, 403);
    }
    assert.equal((await handlers[method]({ request: request(method) })).status, 200);
    if (method === "POST") assert.equal(getSummary().text, "Use concise answers.");
    else
      assert.ok(
        calls.some(([op, , user, id]) => op === "delete" && user === "owner" && id === "example"),
      );
  }
});
