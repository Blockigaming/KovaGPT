import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../../src/routes/knowledge-graph.tsx", import.meta.url), "utf8");

test("A crowded knowledge graph only labels hubs and the selected node until hover or focus", () => {
  assert.match(page, /const showAllLabels = positioned\.length <= 24;/);
  assert.match(page, /group-hover:opacity-100 group-focus-visible:opacity-100/);
  assert.match(page, /node\.kind === "project" \|\|\s*node\.kind === "context"/);
  // The full name stays available to hover and screen readers.
  assert.match(page, /<title>\{node\.label\}<\/title>/);
});

test("Saved replies in the knowledge graph drop wrapping Markdown marks", () => {
  assert.match(
    page,
    /node\.kind === "artifact" \? \{ \.\.\.node, label: displayLibraryTitle\(node\.label\) \}/,
  );
});
