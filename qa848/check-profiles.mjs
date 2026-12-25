import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const checked = new Set();
for (const shard of [1, 2]) {
  const result = JSON.parse(
    await readFile("test-results/extra-" + shard + "/results.json", "utf8"),
  );
  assert.deepEqual(result.errors, []);
  for (const metric of ["unexpected", "skipped", "flaky"])
    assert.equal(result.stats[metric], 0);
  function walk(suite) {
    for (const child of suite.suites ?? []) walk(child);
    for (const spec of suite.specs ?? [])
      for (const test of spec.tests) {
        const key = test.projectName + " / " + spec.title;
        assert(!checked.has(key), "duplicate " + key);
        assert.equal(test.results.length, 1, key);
        assert.equal(test.results[0].status, "passed", key);
        checked.add(key);
      }
  }
  walk(result);
}
assert.equal(checked.size, 34);
console.log(process.env.ENGINE, "passed all 17 profiles in both themes");
