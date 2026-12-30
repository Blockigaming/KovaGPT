import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { isRetiredConnector } from "../../src/integrations/connection-flows.mjs";
import {
  composerPluginConnection,
  rankConnectedComposerPlugins,
} from "../../src/lib/composer-plugin-usage.mjs";

const source = readFileSync(new URL("../../src/lib/chat-edit-draft.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext },
}).outputText;
const { beginChatEdit, restoreChatEditDraft, hasPendingChatAttachments } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);

test("editing successive old prompts retains an independent copy of the unsent draft", () => {
  const files = [
    {
      kind: "text_file",
      name: "Draft.txt",
      textContent: "original",
      dataUrl: "",
      status: "complete",
    },
  ];
  const first = beginChatEdit(null, "account-a", "chat-a", "prompt-1", "Unsent text", files);
  files[0].name = "changed";
  const second = beginChatEdit(first, "account-a", "chat-a", "prompt-2", "An edited prompt", []);
  const restored = restoreChatEditDraft(second, "account-a", "chat-a");
  assert.equal(restored.text, "Unsent text");
  assert.equal(restored.attachments[0].name, "Draft.txt");
  restored.attachments[0].name = "modified restore";
  assert.equal(
    restoreChatEditDraft(second, "account-a", "chat-a").attachments[0].name,
    "Draft.txt",
  );
});

test("draft restoration rejects another account or conversation and pending reads block editing", () => {
  const edit = beginChatEdit(null, "account-a", "chat-a", "prompt-1", "Private draft", []);
  assert.equal(restoreChatEditDraft(edit, "account-b", "chat-a"), null);
  assert.equal(restoreChatEditDraft(edit, "account-a", "chat-b"), null);
  assert.equal(hasPendingChatAttachments([{ status: "uploading" }]), true);
  assert.equal(hasPendingChatAttachments([{ status: "selected" }]), true);
  assert.equal(hasPendingChatAttachments([{ status: "complete" }]), false);
});

test("plugin order counts saved read requests once across branches, excluding temporary activity", () => {
  const message = {
    id: "answer",
    role: "assistant",
    activities: [
      { tool: "gmail_search", status: "done" },
      { tool: "gmail_send", status: "done" },
      { tool: "github.file", status: "running" },
    ],
  };
  assert.deepEqual(
    rankConnectedComposerPlugins(
      [
        { messages: [message] },
        { messages: [message] },
        { temporary: true, messages: [{ ...message, id: "temporary" }] },
      ],
      ["github", "gmail"],
    ),
    [
      { id: "gmail", count: 1 },
      { id: "github", count: 0 },
    ],
  );
});

test("a plugin connection never inherits another account's status or incomplete permissions", () => {
  const snapshot = {
    principal: "account-a",
    loading: false,
    google: {
      configured: true,
      connected: true,
      state: "connected",
      has: { gmail: true },
    },
  };
  assert.equal(
    composerPluginConnection("gmail", { userId: "account-b", authLoaded: true, snapshot })
      .connected,
    false,
  );
  assert.equal(
    composerPluginConnection("gmail", { userId: "account-a", authLoaded: true, snapshot }).label,
    "Access unverified",
  );
  assert.equal(
    composerPluginConnection("gmail", { userId: null, authLoaded: true, snapshot }).connected,
    false,
  );
});

test("GitHub composer status reflects the server's read binding and fails closed", () => {
  const snapshot = {
    principal: "owner-a",
    loading: false,
    githubReadAccess: true,
    github: {
      configured: true,
      health: "healthy",
      accounts: [{ status: "connected" }],
      repositories: [{ explicitly_granted: true, revoked_at: null }],
    },
  };
  const status = (changes = {}, userId = "owner-a") =>
    composerPluginConnection("github", {
      userId,
      authLoaded: true,
      snapshot: { ...snapshot, ...changes },
    });
  assert.deepEqual(status(), { label: "View only", connected: true, action: "Review" });
  assert.equal(status({ githubReadAccess: undefined }).label, "Access unverified");
  assert.equal(status({ githubReadAccess: false }).connected, false);
  assert.equal(status({ githubReadAccess: false }).label, "Read access unavailable");
  assert.equal(status({}, "owner-b").connected, false);
  assert.equal(
    status({ githubReadAccess: false, github: { ...snapshot.github, repositories: [] } }).label,
    "Choose repositories",
  );
});

test("Google composer accepts the actual status DTO without an invented configured field", () => {
  const google = {
    state: "connected",
    connected: true,
    has: { gmail: true, gmailWrite: false, calendar: true, calendarWrite: false, drive: true },
  };
  const status = (id, changes = {}) =>
    composerPluginConnection(id, {
      userId: "owner-a",
      authLoaded: true,
      snapshot: { principal: "owner-a", loading: false, google: { ...google, ...changes } },
    });
  for (const id of ["gmail", "google-calendar", "google-drive"])
    assert.deepEqual(status(id), { label: "View only", connected: true, action: "Review" });
  assert.equal(status("gmail", { has: { gmail: true } }).connected, false);
  assert.equal(status("gmail", { configured: false }).label, "Requires setup");
  assert.equal(status("gmail", { state: "temporarily_unavailable" }).connected, false);
});

test("GitHub read requests count once even when saved branches repeat their activity", () => {
  const message = {
    id: "github-answer",
    role: "assistant",
    activities: [
      { tool: "github_read", status: "done" },
      { tool: "github_read", status: "running" },
      { tool: "github_write", status: "done" },
    ],
  };
  assert.deepEqual(
    rankConnectedComposerPlugins([{ messages: [message] }, { messages: [message] }], ["github"]),
    [{ id: "github", count: 1 }],
  );
});

test("retired connector handoffs cannot replace a draft, including saved previews", () => {
  const route = readFileSync(new URL("../../src/routes/index.tsx", import.meta.url), "utf8");
  const start = route.indexOf("consume<AppChatContextHandoff>");
  const end = route.indexOf("consume<ConversationWorkflowSkill>", start);
  assert.ok(start >= 0 && end > start);
  const { outputText } = ts.transpileModule(route.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  let draft = "My unfinished draft";
  const prepare = vm.runInNewContext(outputText, {
    consume: (_, callback) => callback,
    isRetiredConnector,
    userKey: "owner",
    setInput: (value) => {
      draft = value;
    },
  });
  const connector = { id: "salesforce", label: "Salesforce" };
  for (const connectionExample of [false, true]) {
    assert.throws(() => prepare({ connector, prompt: "Old example", connectionExample }));
    assert.equal(draft, "My unfinished draft");
    assert.equal(
      typeof prepare({
        connector: { id: "box", label: "Box" },
        prompt: "Find a file",
        connectionExample,
      }),
      "function",
    );
  }
  prepare("What is Salesforce?")();
  assert.equal(draft, "What is Salesforce?");
});

test("home draft restoration runs before the interactive composer is painted", () => {
  const route = readFileSync(new URL("../../src/routes/index.tsx", import.meta.url), "utf8");
  const start = route.indexOf("const temporaryDraftTransitionRef =");
  const end = route.indexOf("const pending = pendingDraftLoadRef.current;", start);
  assert.ok(start >= 0 && end > start);
  const restore = route.slice(start, end);
  assert.match(restore, /useLayoutEffect\(\(\) => \{/);
  assert.match(restore, /text = loadDraft\(userKey, activeId\)/);
  assert.match(restore, /setInput\(text\)/);
  assert.ok(restore.indexOf("useLayoutEffect") < restore.indexOf("text = loadDraft"));
});

test("a connection example never replaces the saved draft or follows a conversation switch", () => {
  const route = readFileSync(new URL("../../src/routes/index.tsx", import.meta.url), "utf8");
  const section = (start, end, after = 0) => {
    const from = route.indexOf(start, after);
    const to = route.indexOf(end, from);
    assert.ok(from >= 0 && to > from);
    return route.slice(from, to);
  };
  // Run the route's actual draft effects and selection handlers, with in-memory storage.
  const compile = (source) =>
    new vm.Script(
      ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
      }).outputText,
    );
  const render = compile(
    section("const currentSelection =", "const pluginContexts =") +
      section(
        "useLayoutEffect(",
        "const [settingsOpen,",
        route.indexOf("const temporaryDraftTransitionRef ="),
      ),
  );
  const detach = compile(
    "(" +
      section("onRemoveConnection={", "hostedModel={")
        .slice("onRemoveConnection={".length)
        .trimEnd()
        .slice(0, -1) +
      ")();",
  );
  const sent = compile(
    section("if (activePluginContexts.length && pluginSelection)", "const existingConversation ="),
  );
  const drafts = new Map([
    ["new", "My unsent draft"],
    ["other", "Other chat"],
  ]);
  const example = { id: "google-drive", label: "Google Drive", previewOnly: true };
  const state = {
    window: {},
    storagePrincipal: "owner",
    userKey: "owner",
    activeId: null,
    principalReady: true,
    tempChat: false,
    editingMessage: null,
    pluginSelection: { owner: "owner", chat: null, value: [], example },
    input: "Edited example",
    attachments: [],
    attachmentDraftsRef: { current: new Map() },
    attachmentDraftPrincipalRef: { current: "owner" },
    temporaryDraftTransitionRef: { current: null },
    composerRevisionRef: { current: 0 },
    pendingDraftLoadRef: { current: null },
    lastLoadedDraftRef: { current: null },
    useLayoutEffect: (fn) => fn(),
    useEffect: (fn) => fn(),
    restoreChatEditDraft,
    draftStorageKey: (_, id) => id ?? "new",
    loadDraft: (_, id) => drafts.get(id ?? "new") ?? "",
    saveDraft: (_, id, value) => drafts.set(id ?? "new", value),
    setPluginSelection: (value) => {
      state.pluginSelection = value;
    },
    setInput: (value) => {
      state.input = value;
    },
    setAttachments: (value) => {
      state.attachments = value;
    },
  };
  render.runInNewContext({ ...state });
  assert.equal(state.input, "Edited example");
  assert.equal(drafts.get("new"), "My unsent draft");
  state.activeId = "other";
  render.runInNewContext({ ...state });
  assert.equal(state.pluginSelection, null);
  assert.equal(state.input, "Other chat");
  state.activeId = null;
  render.runInNewContext({ ...state });
  assert.equal(state.input, "My unsent draft");

  const connected = {
    owner: "owner",
    chat: null,
    value: [{ id: example.id }],
    example: { ...example, previewOnly: false },
  };
  state.pluginSelection = connected;
  sent.runInNewContext({ ...state, activePluginContexts: connected.value, nextConvId: "first" });
  assert.equal(state.pluginSelection, null);
  assert.equal(drafts.get("new"), "My unsent draft");
  state.pluginSelection = connected;
  state.lastLoadedDraftRef.current = null;
  state.input = "Keep these edits";
  detach.runInNewContext({ ...state });
  render.runInNewContext({ ...state });
  assert.equal(state.pluginSelection, null);
  assert.equal(state.input, "Keep these edits");
});
