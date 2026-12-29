import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as policy from "../../src/lib/google-account-policy.mjs";
import * as validation from "../../src/lib/google-write-validation.server.mjs";
import * as routing from "../../src/lib/chat-connection-routing.mjs";
import * as summary from "../../src/lib/activity-summary.mjs";
import * as limits from "../../src/lib/endpoint-reliability.mjs";
import * as bounded from "../../src/lib/bounded-json.server.mjs";

// Exercise the production Google tools, direct Drive and Gmail routes and confirmation executor
// with local substitutes only for the provider, account storage, billing and policy.
function compile(path) {
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const load = new Function("exports", "require", "fetch", "console", code);
  return (deps, fetch) => {
    const result = {};
    load(
      result,
      (name) => {
        assert.ok(Object.hasOwn(deps, name), name);
        return deps[name];
      },
      fetch,
      { error() {} },
    );
    return result;
  };
}

const loadDrive = compile("src/lib/google-drive.server.ts");
const loadTools = compile("src/lib/google-tools.server.ts");
const loadGmail = compile("src/routes/api/google/gmail.ts");
const loadRoute = compile("src/routes/api/google/drive.ts");
const loadConfirm = compile("src/routes/api/chat/confirm.ts");
const mime = "application/vnd.google-apps.document";
const id = "Abc-123_def";
const link = `https://docs.google.com/document/d/${id}/edit?usp=sharing#heading=h.a`;
const binding = {
  connectionId: "00000000-0000-4000-8000-000000000001",
  grantId: "00000000-0000-4000-8000-000000000002",
  expectedGoogleSub: "account",
};
const append = "drive_docs_append";
const create = "drive_docs_create";

function fixture() {
  const account = {
    id: binding.connectionId,
    grant_id: binding.grantId,
    google_sub: binding.expectedGoogleSub,
    email: "test@example.test",
    scopes: policy.googleConnectorScopes("google-drive", "read-write"),
    expires_at: "2099-01-01T00:00:00Z",
  };
  const file = {
    id,
    name: "Project",
    mimeType: mime,
    webViewLink: link,
    capabilities: { canEdit: true },
    isAppAuthorized: true,
  };
  const doc = {
    documentId: id,
    title: "Project",
    revisionId: "rev-original",
    tabs: [{ tabId: "t.0" }],
  };
  const state = {
    account,
    file,
    doc,
    tier: "plus",
    write: true,
    audit: [],
    calls: [],
    tokens: [],
    metadata: 0,
    content: "Sample text",
  };
  const db = {
    from(table) {
      assert.equal(table, "pending_tool_actions");
      let update;
      const where = {};
      const query = {
        select: () => query,
        eq(key, value) {
          where[key] = value;
          return query;
        },
        insert(row) {
          assert.equal(state.row, undefined);
          state.row = {
            ...structuredClone(row),
            id: "action",
            status: "pending",
            expires_at: "2099-01-01T00:00:00Z",
          };
          return query;
        },
        update(changes) {
          update = changes;
          return query;
        },
        single: async () => ({ data: { id: state.row.id } }),
        async maybeSingle() {
          assert.ok(where.user_id && where.id);
          if (!Object.entries(where).every(([key, value]) => state.row?.[key] === value))
            return { data: null };
          if (update) Object.assign(state.row, structuredClone(update));
          return { data: structuredClone(state.row) };
        },
      };
      return query;
    },
  };
  const fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, "Bearer fake");
    if (state.gmail) return state.gmail(new URL(url), init);
    assert.equal(init.redirect, "error");
    assert.ok(init.signal);
    const { origin, pathname, searchParams } = new URL(url);
    state.calls.push({ origin, pathname, searchParams, body: init.body && JSON.parse(init.body) });
    if (origin === "https://www.googleapis.com") {
      assert.equal(init.method ?? "GET", "GET");
      if (pathname === "/drive/v3/files")
        return Response.json({
          files: state.files ?? [file, { id: "other", mimeType: "text/plain", name: "Other" }],
        });
      if (pathname === `/drive/v3/files/${id}`) return Response.json(file);
      if (pathname === `/drive/v3/files/${id}/export`) {
        assert.equal(searchParams.get("mimeType"), "text/plain");
        return new Response(state.content, { status: state.exportStatus ?? 200 });
      }
    }
    assert.equal(origin, "https://docs.googleapis.com");
    if (pathname === "/v1/documents") {
      assert.equal(init.method, "POST");
      const { title } = JSON.parse(init.body);
      return Response.json({ documentId: state.newId ?? id, title });
    }
    if (pathname === `/v1/documents/${id}`) {
      assert.equal(init.method ?? "GET", "GET");
      return Response.json(doc);
    }
    assert.equal(pathname, `/v1/documents/${id}:batchUpdate`);
    assert.equal(init.method, "POST");
    if (JSON.parse(init.body).writeControl.requiredRevisionId !== doc.revisionId)
      return new Response("revision changed", { status: 400 });
    return Response.json({ documentId: id, replies: [{}] });
  };
  const oauth = {
    GOOGLE_DOCS_MIME_TYPE: mime,
    canUsePaidGoogleConnector: async () => state.tier !== "free",
    getGoogleConnection: async () => account,
    getGoogleAccountsHealth: async () => {
      state.metadata++;
      return {
        accounts: [policy.googleConnectionHealth(account)],
        selectedConnectionId: account.id,
      };
    },
    getGoogleConnectionHealth: async () => policy.googleConnectionHealth(account),
    getGoogleExecutionBinding: async () => binding,
    getValidGoogleAccessToken: async (owner, request) => {
      assert.equal(owner, "owner");
      if (
        request.connectionId !== account.id ||
        (request.grantId && request.grantId !== account.grant_id) ||
        (request.expectedGoogleSub && request.expectedGoogleSub !== account.google_sub)
      )
        throw new Error("google_connection_changed");
      if (!policy.hasGoogleCapability(account.scopes, request.capability))
        throw new Error("google_permission_incomplete");
      state.tokens.push(request);
      return "fake";
    },
    logAudit: async (entry) => state.audit.push(entry),
  };
  const drive = loadDrive(
    {
      "./google-oauth.server": oauth,
      "./google-account-policy.mjs": policy,
      "./endpoint-reliability.mjs": limits,
    },
    fetch,
  );
  const dependencies = {
    "@supabase/supabase-js": { createClient: () => db },
    "@/lib/connector-write-policy.server": {
      connectorWriteAllowed: async (owner, connector, target) =>
        owner === "owner" && connector === "google-drive" && target === account.id && state.write,
    },
    "@/lib/google-oauth.server": oauth,
    "@/lib/google-drive.server": drive,
    "@/lib/google-account-policy.mjs": policy,
    "@/lib/google-write-validation.server.mjs": validation,
    "@/lib/activity-summary.mjs": summary,
    "@/lib/chat-connection-routing.mjs": routing,
    "@/lib/connectors.server": { safeConnectorError: () => "Unable to read" },
    "@/lib/billing-entitlement.server": { resolveEffectiveBillingTier: async () => state.tier },
    "@/lib/lockdown-policy.mjs": {
      assertLockdownAllows: async () => {
        if (state.lockdown) throw new Error("lockdown");
      },
      enforceLockdownCapability: async () =>
        state.lockdown ? new Response(null, { status: 403 }) : null,
    },
    "@tanstack/react-router": { createFileRoute: () => (value) => value },
    "@/lib/api-auth.server": {
      requireUser: async () => ({ userId: "owner", supabaseAdmin: db }),
      getCallerTier: async () => state.tier,
    },
    "@/lib/google-rate-limit.server": { enforceGoogleRateLimit: async () => null },
    "@/lib/bounded-json.server.mjs": bounded,
  };
  const tools = loadTools(dependencies, fetch);
  const gmail = loadGmail(dependencies, fetch).Route.server.handlers.POST;
  const post = loadRoute(dependencies, fetch).Route.server.handlers.POST;
  const confirmation = loadConfirm({ ...dependencies, "@/lib/google-tools.server": tools }, fetch)
    .Route.server.handlers;
  return {
    state,
    tools,
    context: async () =>
      (
        await tools.getGoogleToolContext("owner", {
          connectorIds: ["google-docs"],
          selectionText: "Read my Google Doc",
        })
      ).tools.map((t) => t.function.name),
    gmailSearch: (query) =>
      gmail({
        request: new Request("https://example.test/api/google/gmail", {
          method: "POST",
          body: JSON.stringify({ action: "search", query, connectionId: account.id }),
        }),
      }),
    direct: (args) =>
      post({
        request: new Request("https://example.test/api/google/drive", {
          method: "POST",
          body: JSON.stringify({ ...args, connectionId: account.id }),
        }),
      }),
    run: (tool, args, options) => tools.runGoogleTool("owner", tool, args, binding, options),
    create: (args) => tools.stagePendingAction("owner", create, args, binding),
    stage: (args) =>
      tools.stagePendingAction("owner", append, { id: link, text: "approved", ...args }, binding),
    confirm: (owner = "owner") => tools.executePendingAction(owner, "action"),
    decide: async (decision, extras = {}) =>
      confirmation.POST({
        request: new Request("https://example.test/api/chat/confirm", {
          method: "POST",
          body: JSON.stringify({ action_id: "action", decision, ...extras }),
        }),
      }),
    status: async () =>
      (
        await confirmation.GET({
          request: new Request("https://example.test/api/chat/confirm?action_id=action"),
        })
      ).json(),
  };
}

test("Google Docs only offers eligible tools on a connected, entitled Drive account", async () => {
  const f = fixture();
  const reads = ["drive_docs_search", "drive_docs_read"];
  f.state.tier = "free";
  assert.deepEqual(await f.context(), []);
  assert.equal(f.state.metadata, 0);
  assert.equal((await f.run("drive_docs_read", { id })).error, "docs_plan_required");
  await assert.rejects(f.stage(), /Plus or Pro/);
  assert.deepEqual(f.state.tokens, []);
  f.state.tier = "plus";
  assert.deepEqual(await f.context(), [...reads, append, create]);
  f.state.write = false;
  assert.deepEqual(await f.context(), reads);
  await assert.rejects(f.stage(), /Enable write access/);
  f.state.write = true;
  f.state.account.scopes = policy.googleConnectorScopes("google-drive", "read");
  assert.deepEqual(await f.context(), reads);
  await assert.rejects(f.stage(), /Reconnect/);
  f.state.account.scopes = policy.googleConnectorScopes("google-calendar");
  assert.deepEqual(await f.context(), []);
  assert.deepEqual(f.state.calls, []);
});

test("Docs search escapes Drive syntax, filters to documents, and reads an exact Docs URL", async () => {
  const f = fixture();
  const found = await f.run("drive_docs_search", { query: "X\\Y's", max_results: 100 });
  assert.deepEqual(
    found.files.map((file) => file.id),
    [id],
  );
  const params = f.state.calls[0].searchParams;
  assert.equal(params.get("pageSize"), "25");
  assert.equal(
    params.get("q"),
    `trashed=false and name contains 'X\\\\Y\\'s' and mimeType = '${mime}'`,
  );
  const doc = await f.run("drive_docs_read", { id: link });
  assert.match(doc.content, /<<<UNTRUSTED_FILE_CONTENT>>>\nSample text/);
  assert.equal(doc.id, id);
  assert.equal(doc.truncated, false);
  assert.deepEqual(f.state.tokens, [
    { ...binding, capability: "drive.read" },
    { ...binding, capability: "drive.read" },
  ]);
  assert.equal(f.state.calls.length, 3);
  f.state.file.mimeType = "text/plain";
  assert.equal((await f.run("drive_docs_read", { id })).error, "not_a_google_doc");
  assert.equal(f.state.calls.length, 4);
});

test("both Drive entry points enforce Docs billing even if the provider includes excluded files", async () => {
  const f = fixture();
  f.state.tier = "free";
  assert.deepEqual(
    (await f.run("drive_search", { query: "" })).files.map((file) => file.id),
    ["other"],
  );
  assert.match(f.state.calls[0].searchParams.get("q"), /mimeType !=/);
  assert.match((await f.run("drive_read_file", { id })).error, /Plus or Pro/);
  assert.deepEqual(
    (await (await f.direct({ action: "search" })).json()).files.map((file) => file.id),
    ["other"],
  );
  assert.equal((await f.direct({ action: "read", id })).status, 403);
  assert.equal((await f.direct({ action: "append", id })).status, 400);
  assert.ok(f.state.calls.every(({ pathname }) => !pathname.endsWith("export")));
});

test("an explicit Docs exclusion also applies to Plus Drive searches and file reads", async () => {
  const f = fixture();
  const exclusion = { excludeDocs: true };
  for (const [name, args] of [
    ["drive_docs_search", { query: "" }],
    ["drive_docs_read", { id }],
    ["drive_read_file", { id: link }],
  ]) {
    assert.equal((await f.run(name, args, exclusion)).error, "docs_excluded");
  }
  assert.equal(f.state.tokens.length, 0);
  assert.equal(f.state.calls.length, 0);
  const result = await f.run("drive_search", { query: "", excludeDocs: false }, exclusion);
  assert.deepEqual(
    result.files.map((file) => file.id),
    ["other"],
  );
  assert.match(f.state.calls[0].searchParams.get("q"), /mimeType !=/);
  const blocked = await f.run("drive_read_file", { id, excludeDocs: false }, exclusion);
  assert.equal(blocked.error, "docs_excluded");
  assert.equal(f.state.calls.length, 2);
  assert.ok(f.state.calls.every(({ pathname }) => !pathname.endsWith("/export")));

  // The exclusion is request-local and does not disable ordinary Drive files.
  assert.equal((await f.run("drive_read_file", { id })).id, id);
  f.state.file.mimeType = "application/pdf";
  assert.equal((await f.run("drive_read_file", { id }, exclusion)).mime_type, "application/pdf");
});

test("rejected exports are failures, never empty successes, and long excerpts are visibly bounded", async () => {
  const f = fixture();
  f.state.exportStatus = 403;
  assert.equal((await f.run("drive_docs_read", { id })).error, "tool_failed");
  assert.equal((await f.direct({ action: "read", id })).status, 502);
  assert.ok(f.state.audit.every((entry) => entry.status === "failure"));
  f.state.exportStatus = 200;
  f.state.content = "a".repeat(39_999) + "🌍" + "z".repeat(150_000);
  const read = await f.run("drive_docs_read", { id });
  assert.equal(read.truncated, true);
  assert.doesNotMatch(read.content, /🌍|z|\p{Cs}/u);
});

test("Drive and Docs previews survive the chat serializer with intact fences and truthful truncation", async () => {
  const f = fixture();
  const open = "<<<UNTRUSTED_FILE_CONTENT>>>\n";
  const close = "\n<<<END_UNTRUSTED_FILE_CONTENT>>>";
  f.state.file.name = 'Project "technical" 🌍';
  for (const tool of ["drive_read_file", "drive_docs_read"]) {
    for (const text of ["x".repeat(30_000), '"\\\n\t🌍'.repeat(3500), "🌍".repeat(15_000)]) {
      f.state.content = text;
      const result = await f.run(tool, { id });
      const serialized = JSON.stringify(result);
      assert.deepEqual(JSON.parse(serialized.slice(0, 24_000)), result);
      assert.equal(result.truncated, true);
      assert.ok(result.content.startsWith(open));
      assert.ok(result.content.endsWith(close));
      const excerpt = result.content.slice(open.length, -close.length);
      assert.ok(excerpt.length > 0 && text.startsWith(excerpt));
      assert.doesNotMatch(excerpt, /\p{Cs}/u);
      assert.ok(serialized.length >= 23_997 && serialized.length <= 24_000);
    }
  }
  f.state.content = "a".repeat(59_999);
  const direct = await (await f.direct({ action: "read", id })).json();
  assert.equal(direct.truncated, false);
  assert.equal(direct.content, f.state.content);
});

test("long Drive and Docs search results contain only complete entries in chat", async () => {
  const f = fixture();
  f.state.files = Array.from({ length: 25 }, (_, index) => ({
    ...f.state.file,
    id: `item-${index}`,
    name: '"'.repeat(650),
  }));
  for (const tool of ["drive_search", "drive_docs_search"]) {
    const result = await f.run(tool, { query: "", max_results: 25 });
    const sent = JSON.parse(JSON.stringify(result).slice(0, 24_000));
    assert.equal(sent.truncated, true);
    assert.ok(sent.files.length > 0 && sent.files.length < 25);
    assert.match(sent.files.at(-1).name, /<<<END_UNTRUSTED_FILE_NAME>>>$/u);
  }
  const direct = await (await f.direct({ action: "search", maxResults: 25 })).json();
  assert.equal(direct.files.length, 25);
});

test("invalid links, hidden or oversized edits and forged revision fields never drive a provider write", async () => {
  const f = fixture();
  for (const bad of [
    "/x",
    "https://example.test/document/d/abc",
    "abc?alt=media",
    "../other",
    link.replace("document", "spreadsheets"),
  ]) {
    assert.equal((await f.run("drive_docs_read", { id: bad })).error, "invalid_file_id");
    await assert.rejects(f.stage({ id: bad }), /valid Google Doc/);
  }
  for (const text of [
    "",
    "x".repeat(8001),
    "bad\u0000character",
    "hidden\u202econtent",
    "\ud800",
  ]) {
    await assert.rejects(f.stage({ text }), validation.GoogleWriteValidationError);
  }
  assert.equal((await f.run(append, { id, text: "go" })).error, "requires_confirmation");
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.state.row, undefined);
});

test("append review pins the title, account, exact text and revision, then only posts once", async () => {
  const f = fixture();
  const text = "\n" + "hello".repeat(1500);
  const review = await f.stage({ title: "fake", revisionId: "fake", text });
  assert.deepEqual(review.args_preview, {
    document_title: "Project",
    document_id: id,
    body_preview: text,
    google_account: "test@example.test",
    connection_id: binding.connectionId,
  });
  assert.equal(f.state.row.result.staged_document_revision, "rev-original");
  assert.deepEqual(f.state.row.args, { id, text });
  assert.ok(f.state.calls.every(({ body }) => !body));
  assert.equal((await f.confirm("other")).ok, false);
  const results = await Promise.all([f.confirm(), f.confirm()]);
  assert.ok(results.some((result) => result.ok));
  assert.equal((await f.confirm()).ok, true);
  assert.deepEqual(
    f.state.calls.filter((call) => call.body).map((call) => call.body),
    [
      {
        writeControl: { requiredRevisionId: "rev-original" },
        requests: [{ insertText: { endOfSegmentLocation: {}, text } }],
      },
    ],
  );
  assert.equal(
    f.state.tokens.every((token) => token.capability === "drive.write"),
    true,
  );
});

test("Docs append refuses missing per-file permission, wrong file types and ambiguous tabs", async () => {
  for (const patch of [
    { isAppAuthorized: false },
    { capabilities: { canEdit: false } },
    { trashed: true },
    { mimeType: "text/plain" },
  ]) {
    const f = fixture();
    Object.assign(f.state.file, patch);
    await assert.rejects(f.stage(), /write_not_authorized/);
    assert.equal(f.state.row, undefined);
  }
  const f = fixture();
  f.state.doc.tabs.push({ tabId: "t.1" });
  await assert.rejects(f.stage(), /single_editable_tab/);
  assert.equal(f.state.row, undefined);
});

test("confirmation blocks a changed account, revoked policy, plan downgrade and unknown revision", async () => {
  for (const change of [
    (state) => (state.account.grant_id = "replacement"),
    (state) => (state.account.google_sub = "other"),
    (state) => (state.account.scopes = policy.googleConnectorScopes("google-drive", "read")),
    (state) => (state.write = false),
    (state) => (state.tier = "free"),
    (state) => delete state.row.result.staged_document_revision,
  ]) {
    const f = fixture();
    await f.stage();
    change(f.state);
    assert.equal((await f.confirm()).ok, false);
    assert.equal(
      f.state.calls.some((call) => call.body),
      false,
    );
  }
  const f = fixture();
  await f.stage();
  f.state.doc.revisionId = "edited-while-pending";
  assert.equal((await f.confirm()).ok, false);
  assert.equal(f.state.row.status, "failed");
  assert.equal((await f.confirm()).ok, false);
  assert.equal(f.state.calls.filter((call) => call.body).length, 1);
});

test("the confirmation endpoint handles cancel, Lockdown Mode and duplicate submits using only staged text", async () => {
  const cancelled = fixture();
  await cancelled.stage();
  assert.equal((await cancelled.decide("cancel")).status, 200);
  assert.equal((await cancelled.decide("confirm")).status, 400);
  assert.equal((await cancelled.status()).status, "cancelled");
  assert.equal(
    cancelled.state.calls.some((call) => call.body),
    false,
  );
  const f = fixture();
  await f.stage();
  f.state.lockdown = true;
  assert.equal((await f.decide("confirm")).status, 403);
  assert.equal(
    f.state.calls.some((call) => call.body),
    false,
  );
  f.state.lockdown = false;
  const responses = await Promise.all([
    f.decide("confirm", { id: "other", text: "replaced" }),
    f.decide("confirm", { args: { text: "different" } }),
  ]);
  assert.ok(responses.some((response) => response.status === 200));
  assert.equal((await f.decide("confirm")).status, 200);
  assert.equal((await f.status()).status, "confirmed");
  const writes = f.state.calls.filter((call) => call.body);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.requests[0].insertText.text, "approved");
});

test("blank Doc creation needs a title, account, scope, policy, plan and a separate explicit confirmation", async () => {
  const f = fixture();
  const title = "Project follow-up";
  for (const invalid of [
    {},
    { title: " " },
    { title: "one\ntwo" },
    { title: "x".repeat(201) },
    { title, text: "extra" },
    { title, permissions: ["public"] },
  ]) {
    await assert.rejects(f.create(invalid), validation.GoogleWriteValidationError);
  }
  assert.equal((await f.run(create, { title })).error, "requires_confirmation");
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.state.row, undefined);
  const review = await f.create({ title });
  assert.deepEqual(review.args_preview, {
    document_title: title,
    google_account: "test@example.test",
    connection_id: binding.connectionId,
  });
  assert.match(review.summary, /blank Google Doc in My Drive/);
  assert.deepEqual(f.state.calls, []);
  await Promise.all([f.decide("confirm"), f.decide("confirm")]);
  const replay = await (await f.decide("confirm")).json();
  assert.equal(
    replay.result_text,
    `Created a blank Google Doc. https://docs.google.com/document/d/${id}/edit`,
  );
  assert.equal(f.state.calls.length, 1);
  assert.equal(f.state.calls[0].pathname, "/v1/documents");
  assert.deepEqual(f.state.calls[0].body, { title });
  assert.deepEqual(f.state.tokens, [{ ...binding, capability: "drive.write" }]);
  for (const change of [
    (state) => (state.tier = "free"),
    (state) => (state.write = false),
    (state) => (state.account.scopes = policy.googleConnectorScopes("google-drive", "read")),
    (state) => (state.account.grant_id = "replaced"),
  ]) {
    const g = fixture();
    await g.create({ title });
    change(g.state);
    assert.equal((await g.decide("confirm")).status, 400);
    assert.deepEqual(g.state.calls, []);
    const h = fixture();
    change(h.state);
    await assert.rejects(h.create({ title }));
    assert.deepEqual(h.state.calls, []);
  }
});

test("an ambiguous Doc creation response never triggers an automatic retry or a fabricated link", async () => {
  const f = fixture();
  await f.create({ title: "Demo" });
  f.state.newId = "https://example.test/doc";
  assert.equal((await f.decide("confirm")).status, 400);
  assert.equal((await f.status()).status, "failed");
  assert.equal((await f.decide("confirm")).status, 400);
  assert.equal(f.state.calls.length, 1);
});

for (const entry of ["chat", "direct"]) {
  test(`Gmail ${entry} search distinguishes an empty inbox from missing or partial metadata`, async () => {
    const f = fixture();
    f.state.account.scopes = policy.googleConnectorScopes("gmail", "read");
    const query = "subject:fixture";
    let ids = [];
    let failure;
    f.state.gmail = async (url, init) => {
      assert.equal(url.origin, "https://gmail.googleapis.com");
      assert.equal(init.method ?? "GET", "GET");
      const messages = "/gmail/v1/users/me/messages";
      if (url.pathname === messages) {
        assert.equal(url.searchParams.get("q"), query);
        return Response.json(
          ids.length ? { messages: ids.map((id) => ({ id })) } : { resultSizeEstimate: 0 },
        );
      }
      const id = url.pathname.slice(messages.length + 1);
      assert.ok(ids.includes(id));
      assert.equal(url.searchParams.get("format"), "metadata");
      if (id === "b" && failure === "mismatch") return Response.json({ id: "wrong" });
      if (id === "b" && failure) return new Response("private failure detail", { status: failure });
      return Response.json({ id, payload: { headers: [{ name: "Subject", value: "Example" }] } });
    };
    const run = async (error = false) => {
      if (entry === "chat") return f.run("gmail_search", { query });
      const response = await f.gmailSearch(query);
      assert.equal(response.status, error ? 502 : 200);
      return response.json();
    };
    assert.deepEqual((await run()).messages, []);
    ids = ["a", "b"];
    assert.deepEqual(
      (await run()).messages.map((message) => message.id),
      ids,
    );
    for (const status of [403, 429, 503, "mismatch"]) {
      failure = status;
      for (ids of [["b"], ["a", "b"]]) {
        const result = await run(true);
        assert.equal(result.error, entry === "chat" ? "tool_failed" : "gmail_failed");
        assert.equal(result.messages, undefined);
        assert.doesNotMatch(JSON.stringify(result), /private failure detail/u);
        if (entry === "direct") assert.equal(f.state.audit.at(-1).status, "failure");
      }
    }
  });
}
