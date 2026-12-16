import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  NATIVE_AI_CONSENT_PATH,
  NATIVE_AI_CONSENT_VERSION,
  nativeAPIRequiresConsent,
  makeNativeAIConsentPolicy,
} from "../../src/lib/native-ai-consent-policy.mjs";
import { processWorkspaceSearchJobs } from "../../src/lib/workspace-search-policy.server.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const ios = "Mozilla/5.0 KovaGPTNative/iOS KovaGPTApp/1.0";
const car = "Mozilla/5.0 KovaGPTNative/CarPlay KovaGPTApp/1.0";
const web = "Mozilla/5.0 Safari";
const decision = (accepted) => ({ version: NATIVE_AI_CONSENT_VERSION, accepted });
function request(
  path = NATIVE_AI_CONSENT_PATH,
  { method = "GET", ua = ios, expected = owner, body, origin = "https://kovagpt.com" } = {},
) {
  return new Request("https://kovagpt.com" + path, {
    method,
    headers: {
      "user-agent": ua,
      "x-kova-expected-user": expected,
      "content-type": "application/json",
      origin,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function fixture({
  enabled = true,
  initial = { version: NATIVE_AI_CONSENT_VERSION, decided: false, accepted: false },
  signedIn = true,
  fail = false,
} = {}) {
  let state = initial;
  const writes = [];
  const policy = makeNativeAIConsentPolicy({
    enabled: () => enabled,
    authenticate: async () => (signedIn ? { userId: owner } : null),
    read: async (auth) => {
      assert.equal(auth.userId, owner);
      if (fail) throw Error("transient");
      return state;
    },
    decide: async (auth, accepted) => {
      writes.push([auth.userId, accepted]);
      state = { ...decision(accepted), decided: true };
      return state;
    },
  });
  return { policy, writes };
}
test("native API and server-function admission default-denies AI paths while necessary account controls remain available", () => {
  for (const p of [
    "/api/chat",
    "/api/voice",
    "/api/speech",
    "/api/generate-image",
    "/api/write",
    "/api/title",
    "/api/ai/services",
    "/api/discovery",
    "/api/tasks/run",
    "/api/agents/runs",
    "/api/workspace/search",
    "/api/project-files",
    "/_serverFn/abcdef",
    "/%61pi/chat",
    "/api/new-provider",
  ]) {
    assert.equal(nativeAPIRequiresConsent(request(p)), true, p);
    assert.equal(nativeAPIRequiresConsent(request(p, { ua: car })), true, p);
    assert.equal(nativeAPIRequiresConsent(request(p, { ua: web })), false, p);
  }
  for (const p of [
    "/",
    "/privacy",
    "/contact-support",
    "/api/auth/login",
    "/api/auth/google/exchange",
    "/api/account",
    "/api/account/export",
    "/api/account/native-ai-consent",
    "/api/public/help-submit",
    "/api/billing/apple",
  ]) {
    assert.equal(nativeAPIRequiresConsent(request(p)), false, p);
  }
});
test("consent is inactive until enabled, explicit, current-version and owner-bound; revocation fails closed", async () => {
  const off = fixture({ enabled: false });
  assert.equal((await off.policy.endpoint(request())).status, 404);
  assert.equal(await off.policy.requireConsent(request("/api/chat")), null);
  const { policy, writes } = fixture();
  assert.deepEqual(await (await policy.endpoint(request())).json(), {
    version: NATIVE_AI_CONSENT_VERSION,
    decided: false,
    accepted: false,
  });
  assert.equal((await policy.requireConsent(request("/api/chat"))).status, 428);
  assert.equal((await policy.requireConsent(request("/api/voice", { ua: car }))).status, 428);
  assert.equal(await policy.requireConsent(request("/api/chat", { ua: web })), null);
  for (const [opts, status] of [
    [{ expected: other, body: decision(true) }, 409],
    [{ body: { ...decision(true), userId: other } }, 400],
    [{ body: { version: "old", accepted: true } }, 400],
    [{ body: { version: NATIVE_AI_CONSENT_VERSION, accepted: "true" } }, 400],
    [{ body: decision(true), origin: "https://evil.example" }, 403],
    [{ body: decision(true), ua: car }, 403],
    [{ body: decision(true), ua: web }, 404],
  ])
    assert.equal(
      (await policy.endpoint(request(undefined, { method: "POST", ...opts }))).status,
      status,
    );
  assert.deepEqual(writes, []);
  const allow = await policy.endpoint(request(undefined, { method: "POST", body: decision(true) }));
  assert.equal(allow.status, 200);
  assert.equal((await allow.json()).accepted, true);
  assert.equal(await policy.requireConsent(request("/api/chat")), null);
  const revoke = await policy.endpoint(
    request(undefined, { method: "POST", body: decision(false) }),
  );
  assert.equal((await revoke.json()).accepted, false);
  assert.equal((await policy.requireConsent(request("/api/chat"))).status, 428);
  assert.deepEqual(writes, [
    [owner, true],
    [owner, false],
  ]);
  assert.equal(
    (await fixture({ signedIn: false }).policy.requireConsent(request("/api/chat"))).status,
    428,
  );
  assert.equal(
    (await fixture({ fail: true }).policy.requireConsent(request("/api/chat"))).status,
    503,
  );
  assert.equal(
    (
      await fixture({
        initial: { version: "old", accepted: true, decided: true },
      }).policy.requireConsent(request("/api/chat"))
    ).status,
    428,
  );
});
test("real PostgreSQL consent migration isolates accounts, forbids client grants, revokes queued work, and cascades account deletion", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create table auth.users(id uuid primary key);
      insert into auth.users values ('${owner}'),('${other}');
      create table public.scheduled_tasks(id uuid primary key,user_id uuid);
      create table public.chat_context_summaries(id uuid primary key,user_id uuid);
      create table public.workspace_search_index(id uuid primary key,owner_id uuid);
      insert into scheduled_tasks values ('${owner}','${owner}'),('${other}','${other}');
      insert into chat_context_summaries values ('${owner}','${owner}');
      insert into workspace_search_index values ('${owner}','${owner}'),('${other}','${other}');
      grant select on scheduled_tasks,chat_context_summaries,workspace_search_index to service_role;`);
    await db.exec(
      await readFile("supabase/migrations/20261216194000_kova_native_ai_consent.sql", "utf8"),
    );
    const grants = (
      await db.query(`select
      has_function_privilege('anon','public.kova_native_ai_consent_decide(uuid,text,boolean)','execute') as anonymous,
      has_function_privilege('authenticated','public.kova_native_ai_consent_decide(uuid,text,boolean)','execute') as authenticated,
      has_function_privilege('service_role','public.kova_native_ai_consent_decide(uuid,text,boolean)','execute') as service,
      has_table_privilege('authenticated','public.kova_native_ai_consent','select') as read`)
    ).rows[0];
    assert.deepEqual(grants, {
      anonymous: false,
      authenticated: false,
      service: true,
      read: false,
    });
    await db.exec("set role service_role");
    const rpc = async (name, args) =>
      (
        await db.query(
          `select public.${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) as value`,
          args,
        )
      ).rows[0].value;
    const status = (u) => rpc("kova_native_ai_consent_state", [u]);
    const decide = (u, version, accepted) =>
      rpc("kova_native_ai_consent_decide", [u, version, accepted]);
    const background = (kind, id) => rpc("kova_native_ai_background_allowed", [kind, id]);
    assert.deepEqual(await status(owner), {
      version: NATIVE_AI_CONSENT_VERSION,
      decided: false,
      accepted: false,
    });
    assert.equal(await background("scheduled_task", owner), false);
    await assert.rejects(decide(owner, "old", true), /native_ai_consent_invalid/);
    assert.deepEqual(await decide(owner, NATIVE_AI_CONSENT_VERSION, true), {
      ...decision(true),
      decided: true,
    });
    assert.equal(await background("workspace_index", other), true);
    for (const kind of ["scheduled_task", "chat_summary", "workspace_index"])
      assert.equal(await background(kind, owner), true);
    await decide(owner, NATIVE_AI_CONSENT_VERSION, false);
    for (const kind of ["scheduled_task", "chat_summary", "workspace_index"])
      assert.equal(await background(kind, owner), false);
    assert.equal(await background("workspace_index", other), true);
    assert.equal(await background("unknown", owner), false);
    await db.exec("reset role");
    await db.query("delete from auth.users where id=$1", [owner]);
    assert.equal(
      (await db.query("select count(*)::int n from kova_native_ai_consent")).rows[0].n,
      0,
    );
  } finally {
    await db.close();
  }
});
test("mixed-owner background indexing sends only currently authorized text", async () => {
  const sent = [],
    settled = [];
  const vector = Array(1536).fill(0.25);
  const result = await processWorkspaceSearchJobs({
    model: "test",
    authorizeJob: async (id) => id === other,
    embed: async (input) => {
      sent.push(...input);
      return [vector];
    },
    rpc: async (name, args) =>
      name === "claim_workspace_search_jobs"
        ? {
            data: [
              { id: owner, input_text: "private revoked account text" },
              { id: other, input_text: "allowed" },
            ],
          }
        : (settled.push(args), { data: true }),
  });
  assert.deepEqual(sent, ["allowed"]);
  assert.equal(settled[0].p_embedding, null);
  assert.deepEqual(settled[1].p_embedding, vector);
  assert.deepEqual(result, { claimed: 2, completed: 1, retrying: 1, superseded: 0 });
});
