import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";
import {
  NATIVE_AI_CONSENT_PATH,
  NATIVE_AI_CONSENT_VERSION,
} from "../../src/lib/native-ai-consent-policy.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
async function fixture({
  sessionOwner = owner,
  response = () =>
    Response.json({ version: NATIVE_AI_CONSENT_VERSION, decided: true, accepted: true }),
} = {}) {
  const calls = [];
  const mocks = {
    NATIVE_AI_CONSENT_PATH,
    NATIVE_AI_CONSENT_VERSION,
    readResponseBytesBounded,
    supabase: {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: sessionOwner }, access_token: "fixture-token" } },
        }),
      },
    },
    fetch: async (path, options) => {
      calls.push({ path, options });
      return response();
    },
  };
  const source = stripTypeScriptTypes(
    await readFile("src/lib/native-ai-consent-client.ts", "utf8"),
  ).replace(/^import[\s\S]*?;\n/gmu, "");
  const key = crypto.randomUUID();
  globalThis[key] = mocks;
  try {
    const m = await import(
      "data:text/javascript;base64," +
        Buffer.from(
          `const {${Object.keys(mocks).join(",")}}=globalThis[${JSON.stringify(key)}];\n${source}`,
        ).toString("base64") +
        "#" +
        key
    );
    return { ...m, calls };
  } finally {
    delete globalThis[key];
  }
}
test("native decision request pins exact current account, bearer, and notice version", async () => {
  const c = await fixture();
  await c.nativeAIConsent(owner, new AbortController().signal, true);
  assert.deepEqual(c.calls[0].options.headers, {
    Authorization: "Bearer fixture-token",
    "X-Kova-Expected-User": owner,
    "Content-Type": "application/json",
  });
  assert.deepEqual(JSON.parse(c.calls[0].options.body), {
    version: NATIVE_AI_CONSENT_VERSION,
    accepted: true,
  });
  assert.equal(c.calls[0].path, NATIVE_AI_CONSENT_PATH);
  assert.equal(c.calls[0].options.method, "POST");
  const switched = await fixture({ sessionOwner: "different" });
  await assert.rejects(
    switched.nativeAIConsent(owner, new AbortController().signal, true),
    /identity_changed/,
  );
  assert.deepEqual(switched.calls, []);
});
test("disabled, unknown or mismatched server decisions never become accepted", async () => {
  const disabled = await fixture({ response: () => new Response(null, { status: 404 }) });
  assert.equal(await disabled.nativeAIConsent(owner, new AbortController().signal), null);
  for (const response of [
    () => Response.json({ version: "old", decided: true, accepted: true }),
    () => Response.json({ version: NATIVE_AI_CONSENT_VERSION, decided: false, accepted: true }),
    () => Response.json({ version: NATIVE_AI_CONSENT_VERSION, decided: true, accepted: false }),
    () => new Response(null, { status: 503 }),
  ]) {
    const c = await fixture({ response });
    await assert.rejects(
      c.nativeAIConsent(owner, new AbortController().signal, true),
      /unverified|unavailable/,
    );
  }
  const c = await fixture();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(c.nativeAIConsent(owner, controller.signal, true), /identity_changed/);
  assert.deepEqual(c.calls, []);
});
