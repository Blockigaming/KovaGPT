import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const read = (path) => readFileSync(path, "utf8");

test("workspace sources remain authorized while chat history stays searchable in the shell", () => {
  const fn = read("src/lib/workspace.functions.ts"),
    home = read("src/routes/index.tsx"),
    sidebar = read("src/components/Sidebar.tsx"),
    palette = read("src/components/CommandPalette.tsx");
  for (const table of ["projects", "user_library_items", "scheduled_tasks"])
    assert.match(fn, new RegExp(`\\"${table}\\"`));
  assert.match(home, /loadConversations/);
  assert.match(sidebar, /searchConversations/);
  assert.match(sidebar, /aria-labelledby="sidebar-chats-heading"/);
  assert.match(
    sidebar,
    /<h2\s+id="sidebar-chats-heading"[\s\S]*?>\s*\{t\("Recent chats"\)\}\s*<\/h2>/,
  );
  assert.match(palette, /searchConversations/);
});
test("Memory Center autosaves the editable account summary and explains its scope", () => {
  const route = read("src/routes/memory.tsx"),
    fn = read("src/lib/workspace.functions.ts"),
    layout = read("src/components/MemoryPageLayout.tsx"),
    client = read("src/lib/account-memory-summary-client.ts"),
    summary = read("src/lib/account-memory-summary.mjs");
  assert.match(fn, /chat_memories/);
  assert.match(fn, /project_memory/);
  assert.match(route, /<textarea[\s\S]*?value=\{draft\}/);
  assert.match(route, /saveAccountMemorySummary\(ownerId, text, base.version\)/);
  assert.match(route, /window.setTimeout\(\(\) => void persist\(\), 750\)/);
  assert.match(client, /operation: "save_account_summary", text, expectedVersion/);
  assert.match(summary, /export function appendAccountMemory/);
  assert.match(layout, /Temporary chats are never stored here/);
  assert.match(layout, /How memory is used/);
});
test("Context Packs are owner scoped, persisted, and attach to chat", () => {
  const migration = read("supabase/migrations/20260727090000_context_packs.sql"),
    route = read("src/routes/context-packs.tsx"),
    chat = read("src/routes/index.tsx");
  assert.match(migration, /enable row level security/);
  assert.match(migration, /auth\.uid\(\) = user_id/);
  assert.match(route, /createContextPack/);
  assert.match(route, /Use in new chat/);
  assert.match(chat, /kova-active-context-pack/);
});
test("Work exposes scoped execution while legacy history actions remain denial-only", () => {
  const route = read("src/routes/work.tsx"),
    functions = read("src/lib/work.functions.ts");
  assert.match(functions, /requireSupabaseAuth/);
  assert.match(functions, /decision: z\.literal\("denied"\)/);
  assert.match(functions, /action: z\.literal\("cancel"\)/);
  assert.match(route, /<WorkSessionPanel ownerId=\{ownerId\}/);
  assert.match(route, /isLoaded && isSignedIn/);
  assert.doesNotMatch(route, /decision: "approved"|submitWorkExecution/);
});
test("Files and Apps expose truthful professional workflows", () => {
  const files = read("src/routes/files.tsx"),
    apps = read("src/routes/apps.tsx"),
    catalog = read("src/lib/plugin-review-catalog.ts"),
    googleTools = read("src/lib/google-tools.server.ts");
  assert.match(files, /Known storage usage/);
  assert.match(files, /Potential duplicates/);
  assert.match(files, /listMyLibrary/);
  assert.match(apps, /Capabilities and permissions/);
  assert.match(apps, /Use in chat/);
  assert.match(apps, /permissions on Google’s consent screen before approving/);
  assert.match(apps, /confirmed actions remain bound to their original account/);
  assert.match(catalog, /Prepare drafts and review a message before sending/);
  assert.match(
    googleTools,
    /if \(WRITE_TOOL_NAMES\.has\(name\)\) \{\s+return \{\s+error: "requires_confirmation"/,
  );
});
