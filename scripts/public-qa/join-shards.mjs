import assert from "node:assert/strict";
import {
  copyFileSync,
  constants,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";

export function joinReports(parts) {
  assert.equal(parts.length, 4);
  const merged = {
    stats: { expected: 0, unexpected: 0, skipped: 0, flaky: 0 },
    suites: [],
    errors: [],
  };
  for (const [index, report] of parts.entries()) {
    assert.deepEqual(report.config.shard, { current: index + 1, total: 4 });
    assert.ok(report.stats.expected > 0);
    for (const key of Object.keys(merged.stats)) {
      assert.ok(Number.isSafeInteger(report.stats[key]) && report.stats[key] >= 0);
      merged.stats[key] += report.stats[key];
    }
    merged.suites.push(...report.suites);
    merged.errors.push(...report.errors);
  }
  return merged;
}

if (import.meta.main) {
  mkdirSync("public-interactions");
  const reports = [1, 2, 3, 4].map((part) => {
    const dir = "parts/" + part;
    for (const file of readdirSync(dir + "/public-interactions"))
      copyFileSync(
        dir + "/public-interactions/" + file,
        "public-interactions/" + file,
        constants.COPYFILE_EXCL,
      );
    return JSON.parse(readFileSync(dir + "/control-results.json", "utf8"));
  });
  writeFileSync("control-results.json", JSON.stringify(joinReports(reports)));
}
