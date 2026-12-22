import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const html = new TextEncoder().encode("<!doctype html><html><body>Not found</body></html>");

function kovasClient(status) {
  return loadUiModule(
    "src/lib/custom-kovas-client.ts",
    {
      "./endpoint-reliability.mjs": { readResponseBytesBounded: async () => html },
      "./chat-summary-snapshot.mjs": {
        fetchForPrincipal: async () => ({ ok: status < 400, status }),
      },
    },
    { AbortSignal, DOMException, TextDecoder },
  );
}

test("Kovas shows a plain message, not a parser error, when the server sends a page", async () => {
  for (const status of [200, 404, 502]) {
    const { requestKovas } = kovasClient(status);
    await assert.rejects(
      requestKovas("owner", "/api/kovas", new AbortController().signal),
      (error) => {
        assert.doesNotMatch(error.message, /JSON|Unexpected token|doctype/i);
        assert.match(error.message, /Kovas are unavailable|Sign in|unavailable/);
        return true;
      },
    );
  }
});

test("Library, Sites and original-file clients guard against a page in place of data", () => {
  for (const [path, name] of [
    ["src/lib/library-items-client.ts", "value"],
    ["src/lib/sites-client.ts", "value"],
    ["src/lib/library-original-client.ts", "result"],
  ]) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(
      source,
      new RegExp(`const ${name} = JSON\\.parse\\(new TextDecoder\\(\\)\\.decode\\(bytes\\)\\);`),
      path,
    );
    assert.match(
      source,
      new RegExp(`const ${name} = \\(\\(\\) => \\{\\s*try \\{\\s*return JSON\\.parse\\(`),
      path,
    );
  }
});

test("Sites calls an outage an outage instead of asking to retry a request", () => {
  const { siteError, SiteRequestError } = loadUiModule("src/lib/sites-client.ts", {
    "@/integrations/supabase/client": { supabase: {} },
  });
  const outage = "Sites are unavailable right now. Refresh to try again.";
  assert.equal(siteError(new SiteRequestError(503, "site_response_invalid")), outage);
  assert.equal(siteError(new SiteRequestError(502, "site_request_failed")), outage);
  assert.equal(
    siteError(new SiteRequestError(409, "conflict")),
    "The Site changed. Refresh before applying another change.",
  );
  for (const lang of ["ar", "de", "es", "fr", "ja", "ko", "pt-BR"]) {
    const labels = JSON.parse(readFileSync(`src/lib/app-labels/${lang}.json`, "utf8"));
    assert.ok(labels[outage], lang);
  }
});
