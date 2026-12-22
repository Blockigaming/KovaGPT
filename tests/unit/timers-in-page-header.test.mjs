import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

// Pages with a standard header keep Timers beside the title, as Work, Library and Projects do,
// instead of giving one small button a row of its own above the page.
const pages = [
  "src/routes/work.tsx",
  "src/routes/library.tsx",
  "src/routes/projects.tsx",
  "src/routes/goals.tsx",
  "src/routes/files.tsx",
  "src/routes/notifications.tsx",
  "src/routes/prompt-studio.tsx",
  "src/routes/audit-log.tsx",
  "src/routes/omega.tsx",
  "src/components/SitesPage.tsx",
  "src/components/OrganizationAdminPage.tsx",
];

test("pages with a WorkspacePageHeader show Timers in that header", () => {
  for (const path of pages) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /<WorkspacePageHeader/, path);
    assert.match(source, /<AppShell[^>]*\butilitiesInHeader\b/, path);
  }
});

test("Memory keeps working Timers in its shared page header", () => {
  const route = readFileSync("src/routes/memory.tsx", "utf8");
  const layout = readFileSync("src/components/MemoryPageLayout.tsx", "utf8");
  assert.match(route, /import\s*\{[\s\S]*?MemoryPageLayout[\s\S]*?\}\s*from/);
  assert.match(route, /<MemoryPageLayout\b/);
  assert.match(layout, /<WorkspacePageHeader[\s\S]*?title="Memory"/);
  assert.match(route, /<AppShell[^>]*\butilitiesInHeader\b/);
  assert.doesNotMatch(route, /<AppShell[^>]*\bhideUtilities\b/);
});
