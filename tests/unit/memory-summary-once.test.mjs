import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { elements, loadUiModule, text } from "../helpers/ui-state-harness.mjs";
import { memoryEditorHarness } from "../helpers/account-memory-editor-harness.mjs";

test("the Memory page renders one shared summary surface and one page heading", async () => {
  const editor = memoryEditorHarness();
  const body = await editor.load();
  assert.equal(body.type, "MemorySummarySurface");
  const layout = loadUiModule("src/components/MemoryPageLayout.tsx", {
    "lucide-react": { Brain: "Brain" },
    "@/components/WorkspacePageHeader": { WorkspacePageHeader: "WorkspacePageHeader" },
    "@/styles/spec400-management.css": {},
    "@/styles/memory-reference.css": {},
  });
  const page = layout.MemoryPageLayout({ children: layout.MemorySummarySurface(body.props) });
  assert.equal(elements(page, (node) => node.props["aria-label"] === "Memory summary").length, 1);
  assert.equal(
    elements(page, (node) => node.type === "WorkspacePageHeader" && node.props.title === "Memory")
      .length,
    1,
  );
  assert.equal(
    elements(page, (node) => node.type === "h2" && text(node) === "Kova's memory").length,
    1,
  );
  editor.unmount();
});

test("long links wrap in the complete memory summary without widening its page", () => {
  const styles = readFileSync("src/styles/memory-reference.css", "utf8");
  assert.match(
    styles,
    /\.kova-core-page\.kova-memory-page\.spec400-management\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/,
  );
  assert.match(
    styles,
    /\.kova-memory-summary-editor\s*\{[^}]*width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/,
  );
});
