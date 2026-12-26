import test from "node:test";
import assert from "node:assert/strict";
import { isBrowserSignIn, KOVA_URL } from "../policy.mjs";

test("recognize only browser sign-in returning to the app", () => {
  const url = new URL("https://project.supabase.co/auth/v1/authorize");
  url.searchParams.set("redirect_to", KOVA_URL + "~oauth/callback");
  for (const provider of ["google", "github"]) {
    url.searchParams.set("provider", provider);
    assert.equal(isBrowserSignIn(url.href), true);
  }
  assert.equal(isBrowserSignIn("https://github.com/"), false);
  url.searchParams.set("redirect_to", KOVA_URL + "settings");
  assert.equal(isBrowserSignIn(url.href), false);
  url.searchParams.set("redirect_to", "https://example.org/~oauth/callback");
  assert.equal(isBrowserSignIn(url.href), false);
});
