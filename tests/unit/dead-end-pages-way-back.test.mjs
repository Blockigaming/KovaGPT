import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../src/routes/${path}`, import.meta.url), "utf8");

test("the skip link has a target on the app approval and sign-in return pages", () => {
  for (const path of ["oauth.consent.tsx", "~oauth.callback.tsx"]) {
    assert.match(read(path), /<main\s+id="main-content"\s+tabIndex=\{-1\}/, path);
  }
});

test("an incomplete app approval link explains itself in plain words and offers a way back", () => {
  const consent = read("oauth.consent.tsx");
  assert.doesNotMatch(consent, /Missing authorization_id/);
  assert.match(
    consent,
    /This link is incomplete\. Start again from the app that asked for access\./,
  );
  const message = consent.slice(consent.indexOf("function Message"));
  assert.match(message, /<Link to="\/"[^>]*>\s*Back to KovaGPT\s*<\/Link>/);
});

test("the unsubscribe page offers a way back once there is nothing left to do", () => {
  const page = read("unsubscribe.tsx");
  assert.match(
    page,
    /status\.kind !== "ready" && status\.kind !== "submitting" && status\.kind !== "loading" && \(\s*<Link to="\/"[^>]*>\s*Back to KovaGPT\s*<\/Link>/,
  );
});
