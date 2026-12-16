import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_SIDEBAR_LAYOUT,
  readSidebarLayout,
  saveSidebarLayout,
  sidebarLayoutKey,
} from "../../src/lib/sidebar-layout.mjs";
import {
  googleConnectorScopes,
  hasGoogleCapability,
} from "../../src/lib/google-account-policy.mjs";

test("Inbox is absent by default and is removed from existing sidebar layouts", () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const key = sidebarLayoutKey("owner");
  assert.equal(DEFAULT_SIDEBAR_LAYOUT.shortcuts.includes("inbox"), false);
  data.set(key, JSON.stringify({ shortcuts: ["library", "inbox", "memory"] }));
  const migrated = readSidebarLayout(storage, "owner");
  assert.deepEqual(migrated.shortcuts, ["library", "memory"]);
  assert.equal(saveSidebarLayout(storage, "owner", migrated), true);
  assert.deepEqual(readSidebarLayout(storage, "owner").shortcuts, ["library", "memory"]);
  assert.equal(readSidebarLayout(storage, "other").shortcuts.includes("inbox"), false);
});

test("mailbox mutations require modify permission, not a read-only Google grant", () => {
  const read = googleConnectorScopes("gmail", "read");
  const write = googleConnectorScopes("gmail", "read-write");
  assert.equal(hasGoogleCapability(read, "gmail.modify"), false);
  assert.equal(hasGoogleCapability(write, "gmail.modify"), true);
});

test("Inbox is not exposed in the sidebar; existing mail actions keep their permission fences", () => {
  const sidebar = readFileSync("src/components/Sidebar.tsx", "utf8");
  const rpc = readFileSync("src/lib/inbox.functions.ts", "utf8");
  const server = readFileSync("src/lib/inbox.server.ts", "utf8");
  const route = readFileSync("src/routes/inbox.tsx", "utf8");
  assert.doesNotMatch(sidebar, /useInboxAccounts|inboxAccounts|inbox: Mail/);
  assert.match(server, /checkOwner\(data.owner, context.userId\)/);
  assert.match(server, /connectorWriteAllowed\(owner, provider, account\)/);
  assert.match(rpc, /confirmed: z.literal\(true\)/);
  assert.doesNotMatch(rpc, /from .*\.server["\']/);
  assert.match(route, /if \(!mounted.current \|\| !result.sent\) return/);
  assert.doesNotMatch(route, /chat\/send|onSendMessage|useChatController/);
});

test("Inbox success notifications use the shared application toast and no private popup", () => {
  const route = readFileSync("src/routes/inbox.tsx", "utf8");
  const styles = readFileSync("src/styles/inbox.css", "utf8");
  assert.match(
    route,
    /if \(!mounted.current \|\| !result.sent\) return;\s*setDraft\(""\);\s*toast.success\("Email sent"\);/,
  );
  assert.doesNotMatch(route + styles, /kova-inbox-sent/);
});

test("Inbox account polling is deferred and uses the authenticated owner-bound RPC", () => {
  const hook = readFileSync("src/hooks/use-inbox-accounts.ts", "utf8");
  const client = readFileSync("src/lib/inbox-accounts-client.ts", "utf8");
  assert.match(hook, /import\("@\/lib\/inbox-accounts-client"\)/);
  assert.doesNotMatch(hook, /from "@\/lib\/inbox.functions"/);
  assert.match(hook, /current.current === owner/);
  assert.match(hook, /return \(\) => controller.abort\(\)/);
  assert.match(client, /listInboxAccounts\(\{ data: \{ owner \} \}\)/);
  assert.match(client, /!signal.aborted && request === revision/);
});
