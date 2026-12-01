import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

const testAssertion = /(?:^|\n)\s*(?:Error:\s*)?expect\(/;
const stalledInfrastructure =
  /(?:net::ERR_|ECONNREFUSED|ECONNRESET|browserType.launch|has been closed|worker process exited|Target page, context or browser)/i;

function suggestedFix(title, errors) {
  if (errors.some((message) => message.includes("toHaveScreenshot"))) {
    return "Compare the diff. Restore the affected component's spacing, color, or geometry if unintended.";
  }
  if (title.includes("Workspace search popup")) {
    return "Check popup placement, stacking, and focus transfer on the affected viewport.";
  }
  if (title.includes("/settings/") || title.includes("appearance controls")) {
    return "Check the affected Settings section for overflowing or misaligned controls.";
  }
  return "Inspect the first failing assertion and trace before changing the affected control.";
}

export function collectRepairCandidates(report) {
  const candidates = [];
  let needsTriage = 0;
  let pendingBaselines = 0;

  function collect(suites) {
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) {
        for (const test of spec.tests ?? []) {
          pendingBaselines += (test.annotations ?? []).filter(
            (annotation) => annotation.type === "visual-baseline-missing",
          ).length;
          if (test.status !== "unexpected" || test.expectedStatus !== "passed") continue;
          const failure = test.results?.at(-1);
          const errors = [...(failure?.errors ?? []), failure?.error].map((entry) =>
            stripVTControlCharacters(entry?.message ?? ""),
          );
          if (
            failure?.status !== "failed" ||
            !errors.some((message) => testAssertion.test(message)) ||
            errors.some((message) => stalledInfrastructure.test(message))
          ) {
            needsTriage++;
            continue;
          }
          candidates.push({
            test: spec.title,
            project: test.projectName,
            source: [spec.file, spec.line].join(":"),
            suggestedFix: suggestedFix(spec.title, errors),
            screenshots: (failure.attachments ?? [])
              .filter((attachment) => attachment.contentType === "image/png" && attachment.path)
              .map((attachment) => attachment.path),
          });
        }
      }
      collect(suite.suites ?? []);
    }
  }

  collect(report.suites ?? []);
  return { candidates, needsTriage, pendingBaselines };
}

function summarize(reportPath, summaryPath) {
  if (!reportPath || !summaryPath) throw new Error("Playwright report and job summary are required");
  const heading = "## UI repair candidates\n\n";
  if (!existsSync(reportPath)) {
    appendFileSync(
      summaryPath,
      heading + "The browser suite produced no report. Inspect the CI log.\n",
    );
    return;
  }

  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const { candidates, needsTriage, pendingBaselines } = collectRepairCandidates(report);
  const preview = candidates.slice(0, 20);
  const detail =
    `${candidates.length} unexpected assertion failures to reproduce; ` +
    `${needsTriage} other failures need manual triage; ` +
    `${pendingBaselines} screenshot baselines await approval. ` +
    "Full errors and available browser screenshots are in the CI artifact.\n";
  const evidence = preview.length
    ? `\n\`\`\`json\n${JSON.stringify(preview, null, 2).replaceAll("`", "\\u0060")}\n\`\`\`\n`
    : "";
  appendFileSync(summaryPath, heading + detail + evidence);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  summarize(process.argv[2], process.env.GITHUB_STEP_SUMMARY);
}
