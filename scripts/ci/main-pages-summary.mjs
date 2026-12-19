// Groups every finding from the main-pages Playwright JSON reports, so one job
// log lists each problem once with every page, screen and theme it showed on.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? "results";

function reports(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return reports(path);
    return name.endsWith(".json") ? [path] : [];
  });
}

function* specs(suite) {
  for (const spec of suite.specs ?? []) yield spec;
  for (const child of suite.suites ?? []) yield* specs(child);
}

const counts = { passed: 0, failed: 0, skipped: 0, other: 0 };
const findings = new Map();
const errors = new Map();
const files = reports(root);
for (const file of files) {
  const report = JSON.parse(readFileSync(file, "utf8"));
  for (const suite of report.suites ?? [])
    for (const spec of specs(suite))
      for (const run of spec.tests ?? []) {
        const result = run.results?.at(-1);
        const status = result?.status ?? "skipped";
        if (status === "passed") counts.passed += 1;
        else if (status === "skipped") counts.skipped += 1;
        else if (status === "failed" || status === "timedOut") counts.failed += 1;
        else counts.other += 1;
        // Title: "<surface> | <state> | <theme> | <contrast>".
        const [surface, state, theme, contrast] = spec.title.split(" | ");
        const where = `${run.projectName} ${theme}/${contrast}`;
        const annotation = (result?.annotations ?? run.annotations ?? []).find(
          (item) => item.type === "main-pages-findings",
        );
        if (annotation) {
          for (const finding of JSON.parse(annotation.description)) {
            // Numbers differ by screen; group on the words.
            const shape = finding.detail.replace(/-?\d+(\.\d+)?/g, "#");
            const key = `${surface} (${state}) | ${finding.check} | ${shape}`;
            const entry = findings.get(key) ?? { sample: finding.detail, where: new Set() };
            entry.where.add(where);
            findings.set(key, entry);
          }
        } else if (status === "failed" || status === "timedOut") {
          const message = (result?.error?.message ?? result?.errors?.[0]?.message ?? status)
            .replace(/\u001b\[[0-9;]*m/g, "")
            .split("\n")[0]
            .slice(0, 240);
          const key = `${surface} (${state}) | ${message}`;
          const entry = errors.get(key) ?? new Set();
          entry.add(where);
          errors.set(key, entry);
        }
      }
}

console.log(`Reports: ${files.length}`);
console.log(
  `Tests: ${counts.passed} passed, ${counts.failed} failed, ${counts.skipped} skipped, ${counts.other} other`,
);
console.log(`\nDistinct findings: ${findings.size}`);
for (const [key, entry] of [...findings].sort((a, b) => b[1].where.size - a[1].where.size)) {
  const where = [...entry.where];
  console.log(`\n[${where.length}x] ${key}\n    e.g. ${entry.sample}`);
  console.log(`    on: ${where.slice(0, 12).join(", ")}${where.length > 12 ? ", ..." : ""}`);
}
console.log(`\nFailures without findings (crashes, timeouts): ${errors.size}`);
for (const [key, where] of [...errors].sort((a, b) => b[1].size - a[1].size)) {
  const list = [...where];
  console.log(`\n[${list.length}x] ${key}`);
  console.log(`    on: ${list.slice(0, 12).join(", ")}${list.length > 12 ? ", ..." : ""}`);
}
if (files.length === 0) {
  console.log("No reports were found.");
  process.exitCode = 1;
}
if (counts.failed > 0 || counts.other > 0) process.exitCode = 1;
