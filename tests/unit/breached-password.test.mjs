import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  checkPasswordBreached,
  countSuffixInRange,
  isValidHashPrefix,
  sha1Hex,
  splitPasswordHash,
} from "../../src/lib/breached-password.mjs";
import { fetchBreachRange } from "../../src/lib/password-breach.server.mjs";

const PASSWORD_SUFFIX = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";

test("hashes and splits a password into a five-character prefix and suffix", async () => {
  const hash = await sha1Hex("password");
  assert.equal(hash, `5BAA6${PASSWORD_SUFFIX}`);
  assert.deepEqual(splitPasswordHash(hash), { prefix: "5BAA6", suffix: PASSWORD_SUFFIX });
  assert.throws(() => splitPasswordHash("XYZ"), /invalid_password_hash/);
});

test("matches suffixes locally and ignores zero-count padding rows", () => {
  const range = `0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n${PASSWORD_SUFFIX}:10437277\r\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:0`;
  assert.equal(countSuffixInRange(range, PASSWORD_SUFFIX.toLowerCase()), 10437277);
  assert.equal(countSuffixInRange(range, "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF"), 0);
  assert.equal(countSuffixInRange(range, "0".repeat(35)), 0);
});

test("only the five-character prefix is sent to the range lookup", async () => {
  const seen = [];
  const result = await checkPasswordBreached("password", async (prefix) => {
    seen.push(prefix);
    return `${PASSWORD_SUFFIX}:42`;
  });
  assert.deepEqual(seen, ["5BAA6"]);
  assert.deepEqual(result, { status: "breached", count: 42 });
  const clear = await checkPasswordBreached("password", async () => "ABC:1");
  assert.equal(clear.status, "clear");
});

test("fails open when the lookup is unavailable", async () => {
  const thrown = await checkPasswordBreached("password", async () => {
    throw new Error("down");
  });
  const empty = await checkPasswordBreached("password", async () => null);
  assert.equal(thrown.status, "unknown");
  assert.equal(empty.status, "unknown");
  assert.equal((await checkPasswordBreached("password", async () => "", null)).status, "unknown");
});

test("the server lookup accepts only a hex prefix and talks to one fixed host", async () => {
  assert.equal(isValidHashPrefix("5BAA6"), true);
  for (const bad of ["5baa", "5BAA6X", "../x1", "5BAA6/../", undefined]) {
    assert.equal(isValidHashPrefix(bad), false);
    await assert.rejects(() => fetchBreachRange(bad), /invalid_prefix/);
  }
  let url;
  let headers;
  const text = await fetchBreachRange("5BAA6", {
    fetchImpl: async (input, init) => {
      url = String(input);
      headers = init.headers;
      return new Response("A:1");
    },
  });
  assert.equal(text, "A:1");
  assert.equal(url, "https://api.pwnedpasswords.com/range/5BAA6");
  assert.equal(headers["Add-Padding"], "true");
  await assert.rejects(
    () => fetchBreachRange("5BAA6", { fetchImpl: async () => new Response("no", { status: 503 }) }),
    /range_unavailable/,
  );
});

test("sign-up and password reset both run the check before saving a password", () => {
  const auth = readFileSync("src/routes/auth.tsx", "utf8");
  const reset = readFileSync("src/routes/reset-password.tsx", "utf8");
  assert.match(auth, /if \(isSignUp\) \{\s*const breach = await checkPasswordAgainstBreaches/);
  assert.ok(
    auth.indexOf("checkPasswordAgainstBreaches(password)") < auth.indexOf("supabase.auth.signUp("),
  );
  assert.ok(
    reset.indexOf("checkPasswordAgainstBreaches(password)") < reset.indexOf("auth.updateUser("),
  );
});
