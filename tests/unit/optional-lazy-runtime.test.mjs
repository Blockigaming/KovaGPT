import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadOptional } from "../../src/lib/optional-lazy.mjs";

const Part = () => null;

test("a background part that loads is used as is", async () => {
  const loaded = await loadOptional(async () => Part, 0);
  assert.equal(loaded.default, Part);
});

test("a background part whose file fails once is loaded again", async () => {
  let calls = 0;
  const loaded = await loadOptional(async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("error loading dynamically imported module");
    return Part;
  }, 0);
  assert.equal(calls, 2);
  assert.equal(loaded.default, Part);
});

test("a background part that never loads renders nothing instead of breaking the page", async () => {
  let calls = 0;
  const loaded = await loadOptional(async () => {
    calls += 1;
    throw new TypeError("error loading dynamically imported module");
  }, 0);
  assert.equal(calls, 2);
  assert.equal(loaded.default(), null);
});

test("the always-mounted sync and install runtimes load as optional parts", () => {
  const runtime = readFileSync("src/components/PlatformRuntime.tsx", "utf8");
  for (const name of ["WorkSyncRuntime", "PwaRuntime", "ChatHistoryRuntime"])
    assert.match(runtime, new RegExp(`const ${name} = optionalLazy\\(`));
  const controls = readFileSync("src/components/ChatWorkspaceControls.tsx", "utf8");
  assert.match(controls, /const HistoryStatus = optionalLazy\(/);
});
