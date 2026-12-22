import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const chart = readFileSync(join(process.cwd(), "src/components/ChatChart.tsx"), "utf8");

test("inline charts retain plots and accessible values without card controls", () => {
  const css = readFileSync(join(process.cwd(), "src/components/chat-chart.css"), "utf8");
  assert.match(chart, /<figure/);
  assert.match(chart, /<ChartLegend/);
  assert.match(chart, /<table/);
  assert.match(chart, /tableOnly \? "mt-3 overflow-x-auto" : "sr-only"/);
  assert.doesNotMatch(chart, /<button\b|<Select\b|chartToCsv|navigator\.clipboard|data-pinned/);
  assert.match(css, /\.kova-chart\s*\{[\s\S]*?border: 0;[\s\S]*?background: var\(--muted\);/);
});

test("fenced code blocks use the single Copy action owned by the output box", () => {
  const source = readFileSync(
    join(process.cwd(), "src/components/response-enhanced/ResponseEnhanced.tsx"),
    "utf8",
  );
  const markdown = readFileSync(join(process.cwd(), "src/components/ResponseMarkdown.tsx"), "utf8");
  const code = source.slice(
    source.indexOf("function CodeView"),
    source.indexOf("function TableView"),
  );
  assert.doesNotMatch(code, /<button\b|kova-code-tools|LineNumbersGlyph|WrapGlyph/);
  assert.match(markdown, /className="kova-response-copy-button"/);
  assert.match(markdown, /"essay"/);
});

test("all Recharts tooltips select tap on touch and hover on fine pointers", () => {
  assert.match(chart, /interaction === "touch" \? "click" : "hover"/);
  const tooltips = [...chart.matchAll(/<Tooltip\b[\s\S]*?trigger=\{tooltipTrigger\}/g)];
  const count = [...chart.matchAll(/<Tooltip\b/g)].length;
  assert.ok(count > 0);
  assert.equal(tooltips.length, count);
});
