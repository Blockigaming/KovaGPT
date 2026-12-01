import { appendFileSync, existsSync, readFileSync } from "node:fs";

const reportPath = process.argv[2];
const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (!reportPath || !summaryPath) throw new Error("Playwright report and job summary are required");

const heading = "## UI repair candidates\n\n";
if (!existsSync(reportPath)) {
  appendFileSync(
    summaryPath,
    heading + "The browser suite produced no report. Inspect the CI log.\n",
  );
} else {
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const candidates = [];

  function collect(suites) {
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) {
        if (!/workspace fits: \/settings\/|appearance controls reach|repair probe:/.test(spec.title)) {
          continue;
        }
        for (const test of spec.tests ?? []) {
          if (test.status !== "unexpected" || test.expectedStatus !== "passed") continue;
          const failure = test.results?.findLast((result) => result.status === "failed");
          if (!failure) continue;
          candidates.push({
            test: spec.title,
            project: test.projectName,
            source: [spec.file, spec.line].join(":"),
            screenshots: (failure.attachments ?? [])
              .filter((attachment) => attachment.contentType === "image/png")
              .map((attachment) => attachment.path)
              .filter(Boolean),
          });
        }
      }
      collect(suite.suites ?? []);
    }
  }

  collect(report.suites ?? []);
  const detail = candidates.length
    ? "Unexpected failures to reproduce. Full assertions and screenshots are in the job artifact.\n"
    : "No matching failures were recorded. Check the browser job for unrelated failures.\n";
  const evidence = candidates.length
    ? `\n\`\`\`json\n${JSON.stringify(candidates, null, 2).replaceAll("`", "\\u0060")}\n\`\`\`\n`
    : "";
  appendFileSync(summaryPath, heading + detail + evidence);
}
