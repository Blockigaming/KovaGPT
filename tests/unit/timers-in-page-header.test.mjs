import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

// Pages with a standard header keep Timers beside the title, as Work, Library and Projects do,
// instead of giving one small button a row of its own above the page.
const pages = [
  "src/routes/work.tsx",
  "src/routes/library.tsx",
  "src/routes/projects.tsx",
  "src/routes/memory.tsx",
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
