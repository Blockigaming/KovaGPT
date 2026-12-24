import assert from "node:assert/strict";
import { linkSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configuration, textSizes } from "./matrix.mjs";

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

export function joinTarget(parts, output, env) {
  const brand =
    env.KOVA_FULL_EDGE === "true" ? "edge-" : env.KOVA_FULL_CHROME === "true" ? "chrome-" : "";
  const groups = textSizes.map((size) => {
    const key = configuration(env.MODE, env.TARGET, size).key;
    return [size, [1, 2, 3, 4].map((part) => "shard-" + brand + key + "-" + part)];
  });
  mkdirSync(output);
  const errors = [];
  // Keep valid sizes available for independent verification if a sibling failed.
  try {
    assert.deepEqual(
      readdirSync(parts).sort(),
      groups.flatMap(([, names]) => names).sort(),
      "Expected exactly four shards for each text size",
    );
  } catch (error) {
    errors.push(error);
  }
  for (const [size, names] of groups) {
    const dir = join(output, String(size));
    const actions = join(dir, "public-interactions");
    try {
      mkdirSync(actions, { recursive: true });
      const reports = names.map((name) => {
        const shard = join(parts, name);
        const source = join(shard, "public-interactions");
        // Hard links fail on duplicate evidence and avoid copying large action files.
        for (const file of readdirSync(source)) linkSync(join(source, file), join(actions, file));
        return JSON.parse(readFileSync(join(shard, "control-results.json"), "utf8"));
      });
      writeFileSync(join(dir, "control-results.json"), JSON.stringify(joinReports(reports)));
    } catch (error) {
      errors.push(new Error("Failed to join text size " + size, { cause: error }));
    }
  }
  if (errors.length) throw new AggregateError(errors, "Incomplete target interaction evidence");
}

if (import.meta.main) joinTarget("parts", "joined", process.env);
