import assert from "node:assert/strict";
import test from "node:test";
import * as flows from "../../src/integrations/connection-flows.mjs";
import {
  createHookHarness,
  elements,
  loadUiModule,
  settle,
  text,
} from "../helpers/ui-state-harness.mjs";

const account = (id, ...granted_scopes) => ({
  id,
  account_label: id + "@example.test",
  provider_id: "microsoft",
  status: "connected",
  token_expires_at: null,
  granted_scopes,
});
const chats = account("chat-only", "Chat.Read");
const teams = account("teams-only", "Team.ReadBasic.All");
const mail = account("mail-only", "Mail.Read");
const button = (tree, label) =>
  elements(tree, (element) => element.type === "button" && text(element).trim() === label)[0]
    ?.props;

function panel(id = "ms-teams", initiallySearchTeamsMessages = false) {
  const hooks = createHookHarness();
  const requests = [];
  const { ConnectedAccountManager } = loadUiModule("src/components/ConnectedAccountManager.tsx", {
    react: hooks.react,
    "@tanstack/react-start": { useServerFn: (fn) => fn },
    "@/components/auth/ClerkSafe": { useUser: () => ({ user: { id: "owner" } }) },
    "@/components/ui/select": {
      Select: "select",
      SelectContent: "content",
      SelectValue: "value",
      SelectTrigger: "trigger",
      SelectItem: "item",
    },
    "@/components/ConfirmActionDialog": { ConfirmActionDialog: "confirm" },
    "@/components/ConnectorWriteControls": { ConnectorWriteControls: "write" },
    "@/lib/connector-write-actions": { isExtraWriteConnector: () => false },
    "@/lib/auth-fetch": {
      fetchWithTimeoutAuthenticated: async (url, init) => {
        requests.push({ url, ...JSON.parse(init.body) });
        return { ok: false, json: async () => ({}) };
      },
    },
    "@/lib/connected-accounts.functions": {
      searchConnectedAccount: async ({ data }) => {
        requests.push({ ...data });
        return { error: "Try again" };
      },
    },
    "@/integrations/connection-flows.mjs": flows,
    sonner: { toast: { error() {} } },
  });
  return {
    requests,
    render(accounts) {
      const tree = hooks.render(ConnectedAccountManager, {
        id,
        initiallySearchTeamsMessages,
        data: accounts ? { configuredProviders: [{ id: "microsoft" }], accounts } : null,
        loading: !accounts,
        error: false,
        reload: async () => true,
      });
      return {
        tree,
        selection: elements(tree, (item) => item.type === "select")[0]?.props,
        input: elements(tree, (item) => item.type === "input")[0]?.props,
        rows: elements(tree, (item) => item.type === "li"),
      };
    },
  };
}

test("late Teams chat grants select message search and keep a typed query on that operation", async () => {
  const p = panel();
  assert.equal(p.render().selection.value, "teams");
  const ready = p.render([chats, mail]);
  assert.equal(ready.selection.value, "messages");
  assert.equal(ready.input.placeholder, "Enter a phrase from a chat");
  ready.input.onChange({ target: { value: "review" } });
  const refreshed = p.render([teams, chats, mail]);
  assert.equal(refreshed.selection.value, "messages");
  assert.equal(refreshed.input.value, "review");
  assert.deepEqual(
    refreshed.rows.map((row) => button(row, "Search this account").disabled),
    [true, false, true],
  );
  assert.deepEqual(p.requests, []);
  button(refreshed.rows[1], "Search this account").onClick();
  await settle();
  assert.deepEqual(p.requests, [
    { connectionId: "ms-teams-messages", accountId: chats.id, query: "review" },
  ]);
  const failed = p.render([teams, chats, mail]);
  assert.match(text(failed.tree), /Try again/);
  failed.selection.onValueChange("teams");
  const switched = p.render([chats, mail]);
  assert.equal(switched.selection.value, "teams");
  assert.equal(switched.input.value, "");
  assert.doesNotMatch(text(switched.tree), /Try again/);
  assert.match(text(switched.rows[0]), /has not granted read access to Microsoft Teams/);
});

test("Teams preserves the consent route and only asks for the selected service on update", async () => {
  const p = panel("ms-teams", true);
  const view = p.render([teams, mail]);
  assert.equal(view.selection.value, "messages");
  assert.equal(view.rows.length, 2);
  button(view.rows[0], "Reconnect or add read access").onClick();
  await settle();
  assert.deepEqual(p.requests[0], {
    url: "/api/integrations/oauth/start",
    provider: "microsoft",
    optionalScopes: ["Chat.Read"],
    returnPath: "/apps?connection_view=ms-teams-messages",
    existingAccountId: teams.id,
  });
  button(p.render([teams, mail]).tree, "Connect another account").onClick();
  await settle();
  assert.equal(p.requests.length, 2);
  assert.equal(p.requests[1].existingAccountId, undefined);
  assert.deepEqual(p.requests[1].optionalScopes, ["Chat.Read"]);
});

test("Microsoft search hints match each adapter and ungranted accounts remain available for consent", () => {
  for (const [id, hint] of [
    ["outlook", "inbox:recent"],
    ["outlook-calendar", "upcoming"],
    ["sharepoint", "site name"],
    ["onedrive", "root:recent"],
    ["ms-teams", "teams:joined"],
  ]) {
    const p = panel(id);
    const view = p.render([mail]);
    assert.ok(view.input.placeholder.includes(hint), id);
    assert.equal(view.rows.length, 1);
    assert.equal(button(view.rows[0], "Reconnect or add read access").disabled, false);
    assert.equal(button(view.rows[0], "Search this account").disabled, true);
    assert.deepEqual(p.requests, []);
  }
});
