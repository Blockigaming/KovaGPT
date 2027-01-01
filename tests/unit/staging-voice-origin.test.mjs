import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { createVoiceHandler } from "../../src/lib/voice/handler.server.mjs";
import { isCrossSiteMutation } from "../../src/lib/auth-security.mjs";

const source = readFileSync(new URL("../../src/server.ts", import.meta.url), "utf8");
const helper = source.slice(
  source.indexOf("function normalizeStagingIntegrationRequest"),
  source.indexOf("export default {"),
);
const host = "staging.example.org";
const origin = "https://" + host;
const env = { AZURE_ENVIRONMENT: "staging", KOVA_STAGING_PUBLIC_ORIGIN: origin };
const normalize = new Function(
  "process",
  ts.transpile(helper, { target: ts.ScriptTarget.ES2022 }) +
    "\nreturn normalizeStagingIntegrationRequest;",
)({ env });
function post(path, headers = {}) {
  return new Request("http://" + host + path, {
    method: "POST",
    body: "{}",
    headers: {
      host,
      origin,
      "x-forwarded-proto": "https",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
  });
}
test("staging voice reaches authentication without bypassing it", async () => {
  const handle = createVoiceHandler({
    requireUser: async () => new Response(null, { status: 401 }),
  });
  assert.equal((await handle(normalize(post("/api/voice")))).status, 401);
  for (const headers of [
    { origin: "https://other.example.org" },
    { "sec-fetch-site": "cross-site" },
    { host: "other.example.org" },
    { "x-forwarded-host": "other.example.org" },
    { "x-forwarded-proto": "http" },
  ]) {
    assert.equal((await handle(normalize(post("/api/voice", headers)))).status, 403);
  }
});
test("staging chat and speech keep body and query, unrelated paths stay untouched", async () => {
  for (const path of [
    "/api/voice",
    "/api/chat",
    "/api/chat/history",
    "/api/speech",
    "/api/integrations/test",
  ]) {
    const req = normalize(post(path + "?a=1"));
    assert.equal(req.url, origin + path + "?a=1");
    assert.equal(isCrossSiteMutation(req), false);
    assert.equal(await req.text(), "{}");
  }
  for (const path of ["/api/voice2", "/api/chat/admin", "/api/auth"]) {
    const req = post(path);
    assert.equal(normalize(req), req);
  }
});
