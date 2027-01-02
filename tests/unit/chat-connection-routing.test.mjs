import assert from "node:assert/strict";
import test from "node:test";
import {
  chatConnectionIntent,
  chatAccountQuestion,
  chooseChatAccount,
  scopeChatConnectionTools,
} from "../../src/lib/chat-connection-routing.mjs";
import { CONNECTION_FLOWS } from "../../src/integrations/connection-flows.mjs";

const intent = (text, messages = []) => chatConnectionIntent({ text, messages });
const googleTool = (name) => ({
  type: "function",
  function: { name, description: name, parameters: { type: "object", properties: {} } },
});
const account = (id, provider = "microsoft", label = id) => ({
  id,
  provider_id: provider,
  account_label: label,
  status: "connected",
  granted_scopes: [],
  updated_at: "2026-01-01",
});
const connectedTool = (id, accounts) => ({
  type: "function",
  function: {
    name: CONNECTION_FLOWS[id].tool,
    description: `${id}. Accounts: ${JSON.stringify(accounts)}`,
    parameters: {
      type: "object",
      properties: {
        account_id: { type: "string", enum: accounts.map(({ id }) => id) },
        query: { type: "string" },
      },
    },
  },
});
const githubContext = (names) => ({
  accounts: [],
  tools: [
    {
      type: "function",
      function: {
        name: "github_read",
        description: "Read granted repositories",
        parameters: { type: "object", properties: { repository: { type: "string", enum: names } } },
      },
    },
  ],
  github: {
    ownerId: "owner",
    repositories: names.map((name, index) => ({
      name,
      id: index + 1,
      accountId: `account-${index}`,
      installationId: index,
      repositoryVersion: "r",
      accountVersion: "a",
      installationVersion: "i",
    })),
    tools: [],
  },
});

test("retired Salesforce requests never route to unrelated accounts or stale tool bindings", () => {
  assert.deepEqual(intent("Find my Salesforce files").connectorIds, []);
  assert.deepEqual(intent("Search Salesforce and Slack").connectorIds, ["slack"]);
  assert.deepEqual(
    chatConnectionIntent({ text: "Show my files", connectorIds: ["salesforce"] }).connectorIds,
    [],
  );
  const accounts = [account("old", "salesforce")];
  const scoped = scopeChatConnectionTools(
    { ...intent("Search"), connectorIds: ["salesforce"] },
    null,
    { accounts, tools: [connectedTool("salesforce", accounts)] },
  );
  assert.deepEqual(scoped.tools, []);
  assert.deepEqual(scoped.connectedContext.accounts, []);
});

test("ordinary prompts and provider explanations do not discover private connections", () => {
  for (const text of [
    "Hello",
    "What is 12 times 13?",
    "Explain linear regression",
    "Draw a box plot",
    "What is Gmail?",
    "How do I connect GitHub?",
    "Compare Outlook pricing",
    "Calculate the gamma function",
    "Suggest a granola recipe",
    "Search the web for Notion pricing",
    "Explain Gmail to me",
    "Tell me about Gmail",
    "How do I read my Gmail?",
    "Can you access my Gmail?",
  ])
    assert.deepEqual(intent(text).connectorIds, [], text);
});

test("named private sources and generic personal tasks infer tools without a composer selection", () => {
  for (const [text, ids] of [
    ["Read README.md in my connected GitHub repository", ["github"]],
    ["Check Gmail for unread mail", ["gmail"]],
    ["What's on my calendar tomorrow?", ["google-calendar", "outlook-calendar", "calendly"]],
    ["Show my Outlook calendar", ["outlook-calendar"]],
    ["Search my Linear issues", ["linear"]],
    ["Read my Teams messages", ["ms-teams"]],
    ["Find my files in Google Drive", ["google-drive"]],
    ["Show my Vercel deployments", ["vercel"]],
    ["Find meeting notes in Granola", ["granola"]],
    ["Find my recent files", ["google-drive", "onedrive", "box"]],
  ])
    assert.deepEqual(intent(text).connectorIds, ids, text);
});

test("source opt-outs override former selection and do not affect separately requested services", () => {
  assert.deepEqual(
    chatConnectionIntent({
      text: "Do not use connected tools. Explain email.",
      connectorIds: ["gmail"],
    }).connectorIds,
    [],
  );
  assert.deepEqual(intent("Do not use Gmail; check my Outlook inbox").connectorIds, ["outlook"]);
  assert.deepEqual(intent("Do not read my emails. Explain gravity.").connectorIds, []);
  assert.deepEqual(intent("Don't check my calendar; read my Gmail inbox").connectorIds, ["gmail"]);
});

test("generic mail asks which eligible provider before exposing either tool", () => {
  const accounts = [account("outlook-a")];
  const scoped = scopeChatConnectionTools(
    intent("Check my inbox"),
    { tools: [googleTool("gmail_search")] },
    { accounts, tools: [connectedTool("outlook", accounts)] },
  );
  assert.match(scoped.clarification, /Which connected app.*Gmail or Outlook/);
  assert.deepEqual(scoped.tools, []);
  assert.equal(scoped.connectedContext, null);
});

test("only one eligible provider and one account can be selected automatically", () => {
  const accounts = [account("outlook-a")];
  const scoped = scopeChatConnectionTools(intent("Check my inbox"), null, {
    accounts,
    tools: [connectedTool("outlook", accounts)],
  });
  assert.equal(scoped.clarification, null);
  assert.deepEqual(scoped.tools[0].function.parameters.properties.account_id.enum, ["outlook-a"]);
  assert.deepEqual(
    scoped.connectedContext.accounts.map(({ id }) => id),
    ["outlook-a"],
  );
});

test("an unbound pair of accounts cannot be selected by the planner", () => {
  const accounts = [
    account("outlook-a", "microsoft", "Personal"),
    account("outlook-b", "microsoft", "Work"),
  ];
  const context = { accounts, tools: [connectedTool("outlook", accounts)] };
  const ambiguous = scopeChatConnectionTools(intent("Check my Outlook inbox"), null, context);
  assert.match(ambiguous.clarification, /Which connected Outlook account.*Personal, Work/);
  const scoped = scopeChatConnectionTools(intent("Check Outlook using Work"), null, context);
  assert.deepEqual(scoped.tools[0].function.parameters.properties.account_id.enum, ["outlook-b"]);
  assert.deepEqual(
    scoped.connectedContext.accounts.map(({ id }) => id),
    ["outlook-b"],
  );
  assert.doesNotMatch(scoped.tools[0].function.description, /outlook-a|Personal/);
});

test("a direct source or account answer carries only the immediately requested context", () => {
  const messages = [
    { role: "user", content: "Check my inbox" },
    {
      role: "assistant",
      content: "Which connected app should I use for your email: Gmail or Outlook?",
    },
    { role: "user", content: "Outlook" },
  ];
  assert.deepEqual(intent("Outlook", messages).connectorIds, ["outlook"]);
  messages[1].content = "Which connected Outlook account should I use: Personal, Work?";
  messages[0].content = "Check my Outlook inbox";
  messages[2].content = "Work";
  assert.match(intent("Work", messages).selectionText, /Account or source choice: Work$/);
  for (const text of [
    "Thanks",
    "Tell me a joke",
    "What is Gmail?",
    "Never mind",
    "Do not use connected tools",
  ])
    assert.deepEqual(intent(text, messages).connectorIds, [], text);
});

test("recipients and sender filters cannot silently switch a saved Google account", () => {
  const accounts = [
    { id: "google-a", email: "a@example.test" },
    { id: "google-b", email: "b@example.test" },
  ];
  for (const text of [
    "Send an email to b@example.test in Gmail",
    "Find email from b@example.test in Gmail",
  ])
    assert.equal(chooseChatAccount(accounts, text, "google-a").account.id, "google-a");
  assert.equal(
    chooseChatAccount(accounts, "Use b@example.test for Gmail", "google-a").account.id,
    "google-b",
  );
  assert.equal(
    chooseChatAccount(accounts, "Use c@example.test for Gmail", "google-a").ambiguous,
    true,
  );
  assert.equal(chooseChatAccount(accounts, "Check Gmail").ambiguous, true);
});

test("successive source and account clarifications retain the task without an account picker", () => {
  const messages = [
    { role: "user", content: "Read my emails" },
    {
      role: "assistant",
      content: "Which connected app should I use for your email: Gmail or Outlook?",
    },
    { role: "user", content: "Outlook" },
    { role: "assistant", content: "Which connected Outlook account should I use: Personal, Work?" },
    { role: "user", content: "Work" },
  ];
  const request = intent("Work", messages);
  assert.deepEqual(request.connectorIds, ["outlook"]);
  assert.match(request.selectionText, /^Read my emails/);
  assert.equal(
    chooseChatAccount(
      [
        { id: "a", label: "Personal" },
        { id: "b", label: "Work" },
      ],
      request.selectionText,
    ).account.id,
    "b",
  );
});

test("account labels are inert text and duplicate labels remain distinguishable", () => {
  const question = chatAccountQuestion("Outlook", [
    { id: "one", label: "![X](https://evil.test/x)\u202e" },
    { id: "two", label: "![X](https://evil.test/x)\u202e" },
  ]);
  assert.doesNotMatch(question, /[!\[\]\u202e]/u);
  assert.match(question, /one/);
  assert.match(question, /two/);
});

test("multiple granted repositories require the requested name and narrow executable grants", () => {
  const context = githubContext(["owner/alpha", "owner/beta"]);
  const question = scopeChatConnectionTools(intent("Read my GitHub README"), null, context);
  assert.match(question.clarification, /Which GitHub repository/);
  const scoped = scopeChatConnectionTools(
    intent("Read README in GitHub owner/beta"),
    null,
    context,
  );
  assert.equal(scoped.clarification, null);
  assert.deepEqual(scoped.tools[0].function.parameters.properties.repository.enum, ["owner/beta"]);
  assert.deepEqual(
    scoped.connectedContext.github.repositories.map(({ name }) => name),
    ["owner/beta"],
  );
});

test("a generic word cannot choose a repository of that name; ungranted names never fall back", () => {
  assert.match(
    scopeChatConnectionTools(
      intent("Read my GitHub repo"),
      null,
      githubContext(["owner/repo", "owner/beta"]),
    ).clarification,
    /Which GitHub repository/,
  );
  const outside = scopeChatConnectionTools(
    intent("Read GitHub repository other/private"),
    null,
    githubContext(["owner/repo"]),
  );
  assert.deepEqual(outside.tools, []);
  assert.match(outside.clarification, /not available through your current grants/);
});

test("duplicate account grants for the same GitHub repository remain ambiguous", () => {
  const scoped = scopeChatConnectionTools(
    intent("Read GitHub owner/repo"),
    null,
    githubContext(["owner/repo", "owner/repo"]),
  );
  assert.deepEqual(scoped.tools, []);
  assert.match(scoped.clarification, /Which connected GitHub account/);
});

test("unknown tool names and unrelated authorized providers are never advertised", () => {
  const accounts = [account("outlook-a")];
  const scoped = scopeChatConnectionTools(
    intent("Read my Gmail inbox"),
    {
      tools: [
        googleTool("gmail_search"),
        googleTool("calendar_list_events"),
        googleTool("arbitrary_read"),
      ],
    },
    { accounts, tools: [connectedTool("outlook", accounts)] },
  );
  assert.deepEqual(
    scoped.tools.map(({ function: fn }) => fn.name),
    ["gmail_search"],
  );
  assert.deepEqual(scoped.connectedContext.accounts, []);
});

test("Docs prompts reach only document tools and preserve account opt-outs", () => {
  const docs = ["drive_docs_search", "drive_docs_read", "drive_docs_append", "drive_docs_create"];
  const tools = [...docs, "drive_search", "drive_read_file", "gmail_search"].map(googleTool);
  for (const text of [
    "Find the project brief in Google Docs",
    "Read my Google Docs document",
    "Append text to the Google Doc titled Brief",
    "Summarize https://docs.google.com/document/d/abc123/edit",
  ]) {
    const request = intent(text);
    assert.deepEqual(request.connectorIds, ["google-docs"], text);
    assert.deepEqual(
      scopeChatConnectionTools(request, { tools }, null).tools.map((t) => t.function.name),
      docs,
    );
  }
  for (const text of [
    "How do I connect Google Docs?",
    "What is Google Docs?",
    "Explain Google Docs pricing",
  ]) {
    assert.deepEqual(intent(text).connectorIds, [], text);
  }
  assert.deepEqual(
    chatConnectionIntent({
      text: "Don't check my Google Docs files",
      connectorIds: ["google-docs"],
    }).connectorIds,
    [],
  );
  assert.deepEqual(
    intent("Read my sheet from https://docs.google.com/spreadsheets/d/abc123/edit").connectorIds,
    ["google-drive"],
  );
  assert.deepEqual(
    scopeChatConnectionTools(intent("Search my Google Drive"), { tools }, null).tools.map(
      (t) => t.function.name,
    ),
    ["drive_search", "drive_read_file"],
  );
});

test("all web chat providers survive selection, ingress and tool scoping", async () => {
  const { normalizeChatPayload } = await import("../../src/lib/chat-ingress.server.mjs");
  const { MASTER_CONNECTOR_IDS } = await import("../../src/lib/connector-master-list.mjs");
  const dedicated = ["apple-health", "android-health-connect", "plaid", "oura", "excalidraw"];
  const chat = MASTER_CONNECTOR_IDS.filter((id) => !dedicated.includes(id));
  assert.equal(chat.length, 32);
  assert.ok(!chat.includes("salesforce"));
  const messages = [{ role: "user", content: "Check the selected account." }];
  for (const id of chat) {
    const { connectorIds } = normalizeChatPayload({ messages, connectorIds: [id] });
    const request = chatConnectionIntent({ text: messages[0].content, connectorIds });
    assert.deepEqual(request.connectorIds, [id], id);
    const flow = CONNECTION_FLOWS[id];
    if (flow) {
      const accounts = [account("intended", flow.provider)];
      const scoped = scopeChatConnectionTools(request, null, {
        accounts,
        tools: [connectedTool(id, accounts)],
      });
      assert.deepEqual(
        scoped.tools.map((tool) => tool.function.name),
        [flow.tool],
        id,
      );
      assert.deepEqual(
        scoped.tools[0].function.parameters.properties.account_id.enum,
        ["intended"],
        id,
      );
    } else if (id === "github") {
      assert.equal(
        scopeChatConnectionTools(request, null, githubContext(["owner/team"])).tools[0].function
          .name,
        "github_read",
      );
    } else {
      const names = {
        gmail: "gmail_search",
        "google-drive": "drive_search",
        "google-calendar": "calendar_list_events",
        "google-docs": "drive_docs_read",
      };
      const context = { tools: Object.values(names).map(googleTool) };
      assert.deepEqual(
        scopeChatConnectionTools(request, context, null).tools.map((tool) => tool.function.name),
        [names[id]],
        id,
      );
    }
  }
  for (const id of dedicated)
    assert.throws(() => normalizeChatPayload({ messages, connectorIds: [id] }));
});

test("distinct Teams and Notion operations select only the relevant grant", () => {
  const cases = [
    ["Show my Microsoft Teams membership", "ms-teams"],
    ["Search my Teams messages", "ms-teams-messages"],
    ["Read messages from my Teams", "ms-teams-messages"],
    ["Find my Microsoft Teams group but do not use Teams messages", "ms-teams"],
    ["Search my Notion workspace", "notion"],
    ["Read my linked Notion page", "notion-private"],
  ];
  const ids = ["ms-teams", "ms-teams-messages", "notion", "notion-private"];
  const context = (allowed) => ({
    accounts: allowed.map((id) => account(id, CONNECTION_FLOWS[id].provider)),
    tools: allowed.map((id) => connectedTool(id, [account(id, CONNECTION_FLOWS[id].provider)])),
  });
  for (const [text, id] of cases) {
    const request = intent(text);
    const scoped = scopeChatConnectionTools(request, null, context(ids));
    assert.deepEqual(
      scoped.tools.map((t) => t.function.name),
      [CONNECTION_FLOWS[id].tool],
      text,
    );
    assert.deepEqual(
      scoped.connectedContext.accounts.map((a) => a.id),
      [id],
      text,
    );
    assert.deepEqual(
      scopeChatConnectionTools(request, null, context(ids.filter((v) => v !== id))).tools,
      [],
      text,
    );
  }
});

test("an explicit Docs exclusion survives a separate Google Drive request", () => {
  const request = intent("Search my Google Drive but don't use Google Docs");
  assert.deepEqual(request.connectorIds, ["google-drive"]);
  assert.deepEqual(request.excludedIds, ["google-docs"]);
});
