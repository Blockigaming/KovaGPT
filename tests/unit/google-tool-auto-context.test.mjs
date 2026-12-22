import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as routing from "../../src/lib/chat-connection-routing.mjs";

const ast = ts.createSourceFile(
  "google-tools.server.ts",
  readFileSync("src/lib/google-tools.server.ts", "utf8"),
  ts.ScriptTarget.Latest,
  true,
);
const declaration = ast.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === "getGoogleToolContext",
);
assert.ok(declaration);
const source = ts.transpileModule(declaration.getText(ast), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const account = (id, email) => ({
  id,
  email,
  connected: true,
  has: { gmail: true, gmailWrite: true, calendar: true, calendarWrite: true, drive: true },
});

function fixture() {
  const state = {
    tier: "plus",
    selectedConnectionId: "account-a",
    accounts: [account("account-a", "a@example.test"), account("account-b", "b@example.test")],
    calls: [],
  };
  const modules = {
    ...routing,
    admin: () => ({}),
    assertLockdownAllows: async () => {
      state.calls.push("lockdown");
      if (state.lockdown) throw Error("lockdown");
    },
    resolveEffectiveBillingTier: async () => state.tier,
    getGoogleAccountsHealth: async () => {
      state.calls.push("metadata");
      return state;
    },
    getGoogleExecutionBinding: async (_owner, connectionId) => {
      state.calls.push(["binding", connectionId]);
      return {
        connectionId,
        grantId: `grant-${connectionId}`,
        expectedGoogleSub: `sub-${connectionId}`,
      };
    },
    getAvailableGoogleTools: async () =>
      [
        "gmail_search",
        "gmail_send",
        "calendar_list_events",
        "calendar_create_event",
        "drive_search",
      ].map((name) => ({
        type: "function",
        function: { name, description: name, parameters: {} },
      })),
  };
  const exported = {};
  new Function("exports", ...Object.keys(modules), source)(exported, ...Object.values(modules));
  return { ...exported, state };
}

test("automatic Google tools preserve the saved account and immutable grant binding", async () => {
  const f = fixture();
  const context = await f.getGoogleToolContext("owner", {
    connectorIds: ["gmail"],
    selectionText: "Check my Gmail",
  });
  assert.equal(context.binding.connectionId, "account-a");
  assert.equal(context.binding.grantId, "grant-account-a");
  assert.deepEqual(
    context.tools.map(({ function: fn }) => fn.name),
    ["gmail_search", "gmail_send"],
  );
});

test("explicit user account choice overrides the saved choice for this request only", async () => {
  const f = fixture();
  const context = await f.getGoogleToolContext("owner", {
    connectorIds: ["google-drive"],
    selectionText: "Use b@example.test for my Google Drive files",
  });
  assert.equal(context.binding.connectionId, "account-b");
  assert.equal(f.state.selectedConnectionId, "account-a");
  assert.deepEqual(
    context.tools.map(({ function: fn }) => fn.name),
    ["drive_search"],
  );
});

test("multiple accounts without a valid saved choice ask before resolving any credential binding", async () => {
  const f = fixture();
  f.state.selectedConnectionId = "revoked-account";
  const context = await f.getGoogleToolContext("owner", {
    connectorIds: ["google-calendar"],
    selectionText: "Check my Google Calendar",
  });
  assert.match(
    context.clarification,
    /Which connected Google account.*a@example.test, b@example.test/,
  );
  assert.deepEqual(context.tools, []);
  assert.equal(context.binding, null);
  assert.equal(
    f.state.calls.some((call) => Array.isArray(call) && call[0] === "binding"),
    false,
  );
});

test("Free Gmail remains unavailable without listing private account metadata", async () => {
  const f = fixture();
  f.state.tier = "free";
  const context = await f.getGoogleToolContext("owner", {
    connectorIds: ["gmail"],
    selectionText: "Read Gmail",
  });
  assert.deepEqual(context.tools, []);
  assert.equal(f.state.calls.includes("metadata"), false);
});

test("revoked accounts and unavailable capabilities cannot become automatic defaults", async () => {
  const f = fixture();
  f.state.accounts[0].connected = false;
  f.state.accounts[1].has.drive = false;
  const context = await f.getGoogleToolContext("owner", {
    connectorIds: ["google-drive"],
    selectionText: "Read my Drive files",
  });
  assert.deepEqual(context.tools, []);
  assert.equal(context.binding, null);
});

test("lockdown blocks discovery before account metadata or grant reads", async () => {
  const f = fixture();
  f.state.lockdown = true;
  const context = await f.getGoogleToolContext("owner", {
    connectorIds: ["google-calendar"],
    selectionText: "Read my calendar",
  });
  assert.deepEqual(context.tools, []);
  assert.deepEqual(f.state.calls, ["lockdown"]);
});
