import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/routes/knowledge-graph.tsx", "utf8");

// At 1280px with the sidebar open, the graph column beside the 18rem panel is about 648px wide.
test("the graph fits its column on desktop instead of scrolling sideways", () => {
  const svgClass = source.match(/<svg[\s\S]*?className="([^"]*)"/)?.[1] ?? "";
  const minWidth = Number(svgClass.match(/(?:^|\s)min-w-\[(\d+)px\]/)?.[1] ?? 0);
  assert.ok(minWidth > 0 && minWidth <= 640, `graph minimum width ${minWidth}px`);
  assert.match(svgClass, /(^|\s)xl:min-w-0(\s|$)/);
});

test("the details panel sits beside the graph only from extra-large screens, in both views", () => {
  assert.equal(source.match(/xl:grid-cols-\[minmax\(0,1fr\)_18rem\]/g)?.length, 2);
  assert.doesNotMatch(source, /(^|\s)lg:grid-cols-\[minmax\(0,1fr\)_18rem\]/);
});
