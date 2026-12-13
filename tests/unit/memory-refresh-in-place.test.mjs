import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(new URL("../../src/routes/memory.tsx", import.meta.url), "utf8");

test("a focus or timer refresh keeps the Memory search, filter and list on screen", () => {
  const effect = route.slice(
    route.indexOf("let active = true;"),
    route.indexOf("}, [isLoaded, isSignedIn, list, reloadKey, userKey]);"),
  );
  assert.match(
    effect,
    /const refreshOnly = Boolean\(isSignedIn && userKey\) && shownUserKeyRef\.current === userKey;/,
  );
  const reset = effect.slice(0, effect.indexOf("if (!isSignedIn || !userKey)"));
  assert.match(
    reset,
    /if \(!refreshOnly\) \{[\s\S]*setItems\(\[\]\);[\s\S]*setQuery\(""\);[\s\S]*setSource\("all"\);/,
  );
  assert.match(
    effect,
    /if \(!refreshOnly\) \{\s*setLoading\(true\);\s*setResolvedUserKey\(null\);\s*\}/,
  );
  assert.match(effect, /if \(!active \|\| refreshOnly\) return;/);
  assert.match(effect, /shownUserKeyRef\.current = userKey;/);
});

test("a memory title cut at the saved limit ends on a word with an ellipsis", () => {
  const start = route.indexOf("const MEMORY_TITLE_LIMIT");
  const body = route.slice(
    start,
    route.indexOf("\n}\n", route.indexOf("function memoryHeading")) + 2,
  );
  const memoryHeading = new Function(
    `${body.replace("(title: string)", "(title)")}; return memoryHeading;`,
  )();
  assert.equal(memoryHeading("  Test, test, test.  "), "Test, test, test.");
  const long =
    "Use my connected Gmail account to look up at most one recent inbox message. For this connectivity test, report only whet";
  assert.equal(long.length, 120);
  assert.equal(
    memoryHeading(long),
    "Use my connected Gmail account to look up at most one recent inbox message. For this connectivity test, report only…",
  );
  assert.match(route, /<h2 className="font-medium">\{memoryHeading\(item\.title\)\}<\/h2>/);
});
