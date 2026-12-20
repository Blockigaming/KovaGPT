import assert from "node:assert/strict";
import test from "node:test";
import { inferHostedAnalysisTool } from "../../src/lib/chat-hosted-tool-intent.mjs";

const csv = [
  { kind: "text_file", name: "measurements.csv", content: "x,y\n1,2\n3,4", fileType: "text/csv" },
];
const document = [
  { kind: "text_file", name: "report.txt", content: "The total is 6.", fileType: "text/plain" },
];

test("explicit execution requests select the existing data-analysis runtime", () => {
  assert.equal(inferHostedAnalysisTool("Use Python to calculate 3 * 7."), "data_analysis");
  assert.equal(inferHostedAnalysisTool("Run code interpreter on these values."), "data_analysis");
  assert.equal(
    inferHostedAnalysisTool("Analyze the attached CSV and calculate the median", csv),
    "data_analysis",
  );
  assert.equal(inferHostedAnalysisTool("Analyze these data values: 1, 2, 3, 4."), "data_analysis");
});

test("file analysis requires an attached readable source or owner-checked Library reference", () => {
  assert.equal(
    inferHostedAnalysisTool("Search the attached file for the total", document),
    "file_analysis",
  );
  assert.equal(inferHostedAnalysisTool("Summarize this", document), "file_analysis");
  assert.equal(
    inferHostedAnalysisTool("Read my attached document", [
      { kind: "library_file", name: "report.pdf" },
    ]),
    "file_analysis",
  );
  assert.equal(inferHostedAnalysisTool("Search the attached file for the total"), null);
  assert.equal(
    inferHostedAnalysisTool("Analyze this picture", [{ kind: "image", name: "photo.png" }]),
    null,
  );
  assert.equal(
    inferHostedAnalysisTool("Analyze the attached file", [
      { kind: "text_file", name: "empty.csv", content: "" },
    ]),
    null,
  );
});

test("casual analysis words, explanations, code writing and opt-outs do not start hosted tools", () => {
  for (const text of [
    "Explain data analysis",
    "How do I use Python?",
    "What is statistical analysis?",
    "Write Python to calculate the mean",
    "Don't use Python; calculate 1 + 2",
    "Summarize the report without file search",
    "Do not use tools; analyze these data values: 1,2,3",
  ])
    assert.equal(inferHostedAnalysisTool(text, document), null, text);
  assert.equal(inferHostedAnalysisTool("Analyze this poem"), null);
  assert.equal(inferHostedAnalysisTool("Hello", csv), null);
});
