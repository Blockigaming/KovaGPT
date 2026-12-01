import assert from "node:assert/strict";
import { test } from "node:test";
import { collectRepairCandidates } from "../../scripts/ci/report-ui-repair-candidates.mjs";

const failed = {
  status: "failed",
  errors: [{ message: "Error: expect(locator).toBeVisible() failed" }],
  attachments: [
    { contentType: "image/png", path: "test-results/before.png" },
    { contentType: "application/zip", path: "test-results/trace.zip" },
  ],
};

function report(...tests) {
  return {
    suites: [
      {
        suites: [
          {
            specs: [
              { title: "Library controls stay visible", file: "library.spec.ts", line: 12, tests },
            ],
          },
        ],
      },
    ],
  };
}

function outcome(result, status = "unexpected", expectedStatus = "passed") {
  return { status, expectedStatus, projectName: "webkit-390", results: [result] };
}

test("reports failures outside Settings and keeps real screenshot references", () => {
  assert.deepEqual(collectRepairCandidates(report(outcome(failed))), {
    candidates: [
      {
        test: "Library controls stay visible",
        project: "webkit-390",
        source: "library.spec.ts:12",
        suggestedFix:
          "Inspect the first failing assertion and trace before changing the affected control.",
        screenshots: ["test-results/before.png"],
      },
    ],
    needsTriage: 0,
    pendingBaselines: 0,
  });
});

test("separates infrastructure errors and ignores known, flaky, and skipped cases", () => {
  const connection = { ...failed, error: { message: "net::ERR_CONNECTION_REFUSED" } };
  const result = collectRepairCandidates(
    report(
      outcome(connection),
      outcome({ status: "timedOut" }),
      outcome(failed, "flaky"),
      outcome(failed, "skipped"),
      outcome(failed, "expected", "failed"),
    ),
  );
  assert.deepEqual(result, { candidates: [], needsTriage: 2, pendingBaselines: 0 });
});

test("counts unapproved screenshots without claiming a regression", () => {
  const pending = {
    ...outcome({ status: "passed" }, "expected"),
    annotations: [{ type: "visual-baseline-missing" }],
  };
  assert.deepEqual(collectRepairCandidates(report(pending)), {
    candidates: [],
    needsTriage: 0,
    pendingBaselines: 1,
  });
});

test("suggests a visual fix and retains comparison evidence", () => {
  const visual = {
    ...failed,
    errors: [{ message: "Error: expect(page).toHaveScreenshot() failed" }],
    attachments: ["expected", "actual", "diff"].map((name) => ({
      contentType: "image/png",
      path: `${name}.png`,
    })),
  };
  const { candidates } = collectRepairCandidates(report(outcome(visual)));
  assert.equal(candidates.length, 1);
  assert.match(candidates[0].suggestedFix, /Compare the diff/);
  assert.deepEqual(candidates[0].screenshots, ["expected.png", "actual.png", "diff.png"]);
});
