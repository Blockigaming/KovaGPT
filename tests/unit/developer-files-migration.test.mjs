import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import { KovaGPT } from "../../sdk/javascript/index.mjs";
import { privateDocument, compactConversation } from "../../sdk/javascript/examples.mjs";
import {
  parseDeveloperFileSearch,
  searchDeveloperFileRecords,
} from "../../src/lib/pricing/developer-file-search-policy.mjs";
import { developerHttpError } from "../../src/lib/pricing/developer-http-errors.mjs";
import { developerOpenApi } from "../../src/lib/developer-openapi.mjs";
import { readAccountExportRows } from "../../src/lib/account-export-pagination.mjs";
const spec = developerOpenApi();
const receiptSchema = (route, method, status = 200) =>
  spec.paths["/api/v1/" + route][method].responses[status].content["application/json"].schema;
function receiptFields(schema, value) {
  if (schema.type === "object") {
    assert.ok(value && typeof value === "object" && !Array.isArray(value));
    for (const key of schema.required ?? [])
      assert.ok(Object.hasOwn(value, key), `Missing receipt field: ${key}`);
    for (const [key, field] of Object.entries(value)) {
      if (schema.additionalProperties === false)
        assert.ok(Object.hasOwn(schema.properties, key), `Undocumented receipt field: ${key}`);
      if (schema.properties?.[key]) receiptFields(schema.properties[key], field);
    }
  }
  if (schema.type === "array") {
    assert.ok(Array.isArray(value));
    for (const item of value) receiptFields(schema.items, item);
  }
  if (Object.hasOwn(schema, "const")) assert.equal(value, schema.const);
  if (schema.enum) assert.ok(schema.enum.includes(value), `Unexpected receipt value: ${value}`);
}

const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const owner = id(1),
  other = id(2),
  key = id(3),
  limits = { request: 10, daily: 100, monthly: 1000, concurrent: 2 };
async function fixture() {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema kova_private;
   create table auth.users(id uuid primary key);create function kova_private.auth_user_exists(p_id uuid) returns boolean language sql security definer set search_path='' as $$select exists(select 1 from auth.users where id=p_id)$$;
   revoke all on function kova_private.auth_user_exists(uuid) from public;grant usage on schema auth,kova_private to service_role;grant execute on function kova_private.auth_user_exists(uuid) to service_role;
   create table account_deletion_fences(user_id uuid);create table banned_users(user_id uuid);create table user_preferences(user_id uuid,settings jsonb);grant select on account_deletion_fences,banned_users,user_preferences to service_role;
   insert into auth.users values('${owner}'),('${other}');`);
    for (const name of [
      "20260803143000_developer_api_profit_protection.sql",
      "20260905004111_developer_billing_runtime.sql",
      "20260905005610_developer_platform_identity.sql",
      "20260905035000_developer_private_files.sql",
    ])
      await db.exec(await readFile(`supabase/migrations/${name}`, "utf8"));
    await db.exec("set role service_role");
    const manage = async (operation, input, user = owner) =>
      (
        await db.query("select manage_developer_workspace($1,$2,$3) result", [
          user,
          operation,
          input,
        ])
      ).rows[0].result;
    const account = await manage("create_account", { name: "Developer", currency: "USD" });
    await manage("issue_key", {
      accountId: account.accountId,
      projectId: account.projectId,
      keyId: key,
      name: "Server",
      digest: "a".repeat(64),
      suffix: "abcdef",
      scopes: ["chat", "files"],
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      limits,
    });
    const file = async (operation, input = {}, options = {}) =>
      (
        await db.query("select manage_developer_files($1,$2,$3,$4,$5) result", [
          options.owner ?? owner,
          Object.hasOwn(options, "key") ? options.key : key,
          Object.hasOwn(options, "project") ? options.project : account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    return { db, manage, account, file };
  } catch (error) {
    await db.close();
    throw error;
  }
}
const upload = (text = "hello", digest = "b".repeat(64)) => ({
  filename: "example.txt",
  mimeType: "text/plain",
  text,
  requestDigest: digest,
});
test("private text files are immutable, scoped, secret-free in export and actually erased with Auth", async () => {
  const f = await fixture();
  try {
    const created = await f.file("create", upload());
    receiptFields(receiptSchema("files", "post", 201), created);
    receiptFields(receiptSchema("files", "get").oneOf[0], await f.file("list", { page: 0 }));
    receiptFields(receiptSchema("files", "get").oneOf[1], await f.file("get", { id: created.id }));
    assert.equal(created.byte_size, 5);
    assert.equal(created.content, undefined);
    assert.equal((await f.file("get", { id: created.id })).content, "hello");
    assert.equal((await f.file("create", upload())).id, created.id);
    await assert.rejects(f.file("create", upload("changed")), /idempotency_conflict/);
    await assert.rejects(f.file("get", { id: created.id }, { owner: other }), /scope_required/);
    assert.equal(
      (await f.db.query("select has_table_privilege('service_role','auth.users','select') allowed"))
        .rows[0].allowed,
      false,
    );
    for (const role of ["anon", "authenticated"])
      for (const action of ["select", "insert", "update", "delete"])
        assert.equal(
          (
            await f.db.query("select has_table_privilege($1,'developer_files',$2) allowed", [
              role,
              action,
            ])
          ).rows[0].allowed,
          false,
        );
    await assert.rejects(
      f.db.query("update developer_files set content='changed'"),
      /permission denied/,
    );
    const exported = (await f.db.query("select * from developer_file_export_records")).rows[0];
    assert.equal(exported.content, "hello");
    assert.equal(exported.request_digest, undefined);
    await f.db.exec(`reset role;delete from auth.users where id='${owner}';set role service_role`);
    assert.equal((await f.db.query("select count(*)::int n from developer_files")).rows[0].n, 0);
  } finally {
    await f.db.close();
  }
});
test("file limits count every owned developer project and idempotent retries consume no extra quota", async () => {
  const f = await fixture();
  try {
    const a = await f.manage("create_account", { name: "Second", currency: "USD" });
    // These are still real service-only INSERTs; fill near the boundary to test atomic RPC admission.
    for (let n = 0; n < 63; n++)
      await f.db.query(
        "insert into developer_files(owner_id,project_id,filename,mime_type,content,request_digest) values($1,$2,$3,$4,$5,$6)",
        [
          owner,
          n % 2 ? a.projectId : f.account.projectId,
          "file.txt",
          "text/plain",
          "x".repeat(32768),
          String(n).padStart(64, "0"),
        ],
      );
    const results = await Promise.allSettled([
      f.file("create", upload("x".repeat(32768), "c".repeat(64))),
      f.file("create", upload("x".repeat(32768), "d".repeat(64))),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.match(
      String(results.find((result) => result.status === "rejected").reason),
      /quota_exceeded/,
    );
    assert.equal(
      (await f.db.query("select sum(byte_size)::int n from developer_files")).rows[0].n,
      2097152,
    );
    const winning = results[0].status === "fulfilled" ? "c" : "d";
    assert.ok((await f.file("create", upload("x".repeat(32768), winning.repeat(64)))).id);
    await f.db.exec("delete from developer_files");
    for (let n = 0; n < 100; n++)
      await f.db.query(
        "insert into developer_files(owner_id,project_id,filename,mime_type,content,request_digest) values($1,$2,$3,$4,$5,$6)",
        [
          owner,
          n % 2 ? a.projectId : f.account.projectId,
          "file.txt",
          "text/plain",
          "x",
          String(n).padStart(64, "0"),
        ],
      );
    await assert.rejects(f.file("create", upload()), /quota_exceeded/);
    let count = 0;
    for (let page = 0; page < 4; page++) {
      const data = await f.file("list", { page }, { key: null, project: null });
      count += data.data.length;
      assert.equal(data.hasMore, page < 3);
    }
    assert.equal(count, 100);
  } finally {
    await f.db.close();
  }
});
test("retention cleanup works without a generation flag and account deletion fences block delayed create/read", async () => {
  const f = await fixture();
  try {
    const expired = id(10);
    await f.db.query(
      "insert into developer_files(id,owner_id,project_id,filename,mime_type,content,request_digest,created_at,expires_at) values($1,$2,$3,'old.txt','text/plain','old',$4,now()-interval '31 days',now()-interval '1 day')",
      [expired, owner, f.account.projectId, "e".repeat(64)],
    );
    assert.equal((await f.db.query("select expire_developer_files(100) n")).rows[0].n, 1);
    const current = await f.file("create", upload());
    await f.db.exec(
      `reset role;insert into account_deletion_fences values('${owner}');set role service_role`,
    );
    await assert.rejects(f.file("create", upload("new", "d".repeat(64))), /owner_unavailable/);
    await assert.rejects(f.file("get", { id: current.id }), /owner_unavailable/);
  } finally {
    await f.db.close();
  }
});
test("current project ownership, file scope and owner-only cleanup are rechecked by SQL", async () => {
  const f = await fixture();
  try {
    const current = await f.file("create", upload());
    await f.db.query("update developer_billing_keys set capabilities=array['chat'] where id=$1", [
      key,
    ]);
    await assert.rejects(f.file("get", { id: current.id }), /scope_required/);
    assert.equal((await f.file("get", { id: current.id }, { key: null })).content, "hello");
    assert.equal((await f.file("delete", { id: current.id }, { key: null })).deleted, true);
    await assert.rejects(f.file("get", { id: current.id }, { key: null }), /file_not_found/);
    for (const bad of [
      upload(""),
      upload("é".repeat(16385)),
      { ...upload(), filename: "../file.txt" },
      { ...upload(), mimeType: "text/html" },
      { ...upload(), filename: "file.json", mimeType: "application/json", text: "not json" },
    ])
      await assert.rejects(f.file("create", bad, { key: null }), /scope_required/);
  } finally {
    await f.db.close();
  }
});

test("last-mile file dispatch rejects revoked scope, deleted file and changed digest while returning the held credit", async () => {
  const f = await fixture();
  try {
    const version = id(8);
    await f.db.query("update developer_credit_accounts set available_amount=100 where id=$1", [
      f.account.accountId,
    ]);
    await f.db.query(
      "insert into api_pricing_versions(id,version,currency,minimum_request_charge,rounding_increment,allowance_configuration,public_price_configuration,status,approved_by,approved_at,effective_at,expires_at) values($1,1,'USD',1,.0001,'{}','{}','approved',$2,now(),now()-interval '1 hour',now()+interval '1 day')",
      [version, owner],
    );
    await f.manage("set_limits", { accountId: f.account.accountId, scope: "organization", limits });
    await f.manage("set_limits", {
      accountId: f.account.accountId,
      scope: "project",
      scopeId: f.account.projectId,
      limits,
    });
    const file = await f.file("create", upload());
    const quote = {
      pricingVersionId: version,
      currency: "USD",
      customerCharge: 5,
      maximumReservedCharge: 5,
      promotionalSubsidy: 0,
      estimatedUpstreamCost: 1,
      riskBufferAmount: 1,
      roundingDifference: 0,
      upstreamBreakdown: { input_tokens: 1 },
    };
    const reserve = async (name) =>
      (
        await f.db.query("select admit_developer_billing($1,$2,$3,$4,$5,$6,$7,$8,$9) result", [
          key,
          name,
          "a".repeat(64),
          "azure_openai",
          "luna",
          "chat",
          version,
          quote,
          {},
        ])
      ).rows[0].result;
    const dispatch = async (r, bindings) =>
      (
        await f.db.query("select dispatch_developer_billing_with_files($1,$2,$3) ok", [
          r.request_id,
          r.lease_token,
          bindings,
        ])
      ).rows[0].ok;
    const release = async (r) =>
      (
        await f.db.query("select finish_developer_billing($1,$2,'released','{}') ok", [
          r.request_id,
          r.lease_token,
        ])
      ).rows[0].ok;
    const bindings = [{ id: file.id, digest: file.content_digest }];
    let r = await reserve("changed:0");
    assert.equal(await dispatch(r, [{ id: file.id, digest: "0".repeat(64) }]), false);
    assert.equal(await release(r), true);
    r = await reserve("scope:0");
    await f.db.query("update developer_billing_keys set capabilities=array['chat'] where id=$1", [
      key,
    ]);
    assert.equal(await dispatch(r, bindings), false);
    assert.equal(await release(r), true);
    await f.db.query(
      "update developer_billing_keys set capabilities=array['chat','files'] where id=$1",
      [key],
    );
    r = await reserve("deleted:0");
    await f.file("delete", { id: file.id }, { key: null });
    assert.equal(await dispatch(r, bindings), false);
    assert.equal(await release(r), true);
    assert.deepEqual(
      (
        await f.db.query(
          "select available_amount::float8 a,reserved_amount::float8 r from developer_credit_accounts",
        )
      ).rows[0],
      { a: 100, r: 0 },
    );
    const current = await f.file("create", upload("new", "d".repeat(64)));
    r = await reserve("valid:0");
    assert.equal(await dispatch(r, [{ id: current.id, digest: current.content_digest }]), true);
    assert.equal(
      (
        await f.db.query("select settlement_state from developer_api_requests where id=$1", [
          r.request_id,
        ])
      ).rows[0].settlement_state,
      "dispatched",
    );
  } finally {
    await f.db.close();
  }
});

test("vector stores persist cosine retrieval, enforce scopes and erase linked file entries", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_vector_stores_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    await f.db.query(
      "update developer_billing_keys set capabilities=array['chat','files','embeddings'] where id=$1",
      [key],
    );
    const run = async (operation, input, identity = [owner, key, f.account.projectId]) =>
      (
        await f.db.query("select manage_developer_vector_stores_v1($1,$2,$3,$4,$5) result", [
          ...identity,
          operation,
          input,
        ])
      ).rows[0].result;
    const input = {
      name: "Docs",
      model: "kova-embedding",
      dimensions: 3,
      request_digest: "c".repeat(64),
    };
    const store = await run("create", input);
    assert.equal((await run("create", input)).id, store.id);
    await assert.rejects(run("create", { ...input, name: "Other" }), /vector_conflict/);
    const linked = await f.file("create", upload("relevant document"));
    const base = { store_id: store.id, model: input.model };
    await run("upsert", {
      ...base,
      entry_id: "relevant",
      vector: [2, 0, 0],
      text: "relevant document",
      file_id: linked.id,
    });
    await run("upsert", {
      ...base,
      entry_id: "different",
      vector: [0, 1, 0],
      text: "other text",
    });
    const batch = [
      { entry_id: "batch-a", vector: [1, 0, 0], text: "relevant", file_id: linked.id },
      { entry_id: "batch-b", vector: [0, 1, 0], text: "document", file_id: linked.id },
    ];
    assert.equal((await run("upsert_batch", { ...base, entries: batch })).data.length, 2);
    await assert.rejects(
      run("upsert_batch", {
        ...base,
        entries: [
          { ...batch[0], entry_id: "rollback" },
          { ...batch[1], text: "not in the source" },
        ],
      }),
      /vector_not_found/,
    );
    await assert.rejects(
      run("get_entry", { store_id: store.id, entry_id: "rollback" }),
      /vector_not_found/,
    );
    await assert.rejects(
      run("upsert_batch", { ...base, entries: [batch[0], batch[0]] }),
      /vector_invalid/,
    );
    await run("delete_entry", { store_id: store.id, entry_id: "batch-a" });
    await run("delete_entry", { store_id: store.id, entry_id: "batch-b" });
    const search = await run("search", { ...base, vector: [1, 0, 0], limit: 2 });
    assert.equal(search.search_type, "cosine");
    assert.deepEqual(
      search.data.map((row) => row.entry_id),
      ["relevant", "different"],
    );
    assert.equal(search.data[0].score, 1);
    assert.equal(search.data[1].score, 0);
    const entry = await run("get_entry", { store_id: store.id, entry_id: "relevant" });
    assert.deepEqual(entry.embedding, [1, 0, 0]);
    await assert.rejects(run("search", { ...base, vector: [1, 0], limit: 2 }), /vector_invalid/);
    await assert.rejects(
      run("search", { ...base, model: "different", vector: [1, 0, 0], limit: 2 }),
      /vector_invalid/,
    );
    await assert.rejects(
      run("get", { store_id: store.id }, [other, key, f.account.projectId]),
      /scope_required/,
    );
    await f.file("delete", { id: linked.id });
    assert.deepEqual(
      (await run("search", { ...base, vector: [1, 0, 0], limit: 2 })).data.map(
        (row) => row.entry_id,
      ),
      ["different"],
    );
    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_vector_entries_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    await f.db.query("update developer_billing_keys set capabilities=array['files'] where id=$1", [
      key,
    ]);
    await assert.rejects(run("get", { store_id: store.id }), /scope_required/);
    await f.db.exec(`reset role;delete from auth.users where id='${owner}';set role service_role`);
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_vector_stores_v1")).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});

test("developer conversations serialize revisions, retain retry fences and erase content", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_conversations_v1.sql", "utf8"));
    await f.db.exec(
      await readFile("supabase/pending/developer_conversation_compaction_v1.sql", "utf8"),
    );
    await f.db.exec("set role service_role");
    const run = async (operation, input, user = owner) =>
      (
        await f.db.query("select manage_developer_conversations_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const conversation = id(50),
      itemId = id(51),
      otherItem = id(52);
    const item = { id: itemId, role: "user", content: "private example" };
    const create = { id: conversation, title: "Example" };
    assert.equal((await run("create", create)).revision, 0);
    assert.equal((await run("create", create)).id, conversation);
    const append = { id: conversation, expected_revision: 0, item };
    assert.equal((await run("append", append)).revision, 1);
    assert.equal((await run("append", append)).revision, 1);
    await assert.rejects(
      run("append", { ...append, item: { ...item, content: "changed" } }),
      /conversation_conflict/,
    );
    await assert.rejects(
      run("append", { ...append, item: { ...item, id: otherItem } }),
      /conversation_conflict/,
    );
    assert.deepEqual((await run("get", { id: conversation })).items, [item]);
    assert.equal(
      (await run("get_item", { id: conversation, item_id: itemId })).item.content,
      item.content,
    );
    assert.equal((await run("list", {})).data[0].items, undefined);
    await assert.rejects(run("get", { id: conversation }, other), /scope_required/);
    const remove = { id: conversation, item_id: itemId, expected_revision: 1 };
    assert.equal((await run("remove", remove)).revision, 2);
    assert.equal((await run("remove", remove)).revision, 2);
    assert.deepEqual((await run("get", { id: conversation })).items, []);
    await assert.rejects(run("get_item", { id: conversation, item_id: itemId }), /not_found/);
    await assert.rejects(run("append", append), /conversation_conflict/);
    const exported = (
      await f.db.query("select items from developer_conversation_export_records_v1")
    ).rows[0];
    assert.deepEqual(exported.items, [{ id: itemId, deleted: true }]);
    const first = { id: otherItem, role: "user", content: "old secret one" };
    const second = { id: id(53), role: "assistant", content: "old secret two" };
    const newest = { id: id(54), role: "user", content: "retain newest" };
    for (const [i, value] of [first, second, newest].entries())
      await run("append", { id: conversation, expected_revision: i + 2, item: value });
    const draft = {
      id: conversation,
      expected_revision: 5,
      item_ids: [first.id, second.id],
      summary: { id: id(55), content: "Caller summary" },
    };
    await assert.rejects(
      run("compact", { ...draft, item_ids: [second.id, newest.id] }),
      /conversation_conflict/,
    );
    await assert.rejects(run("compact", draft, other), /scope_required/);
    const compacted = await run("compact", draft);
    assert.equal(compacted.revision, 6);
    assert.equal(compacted.item.role, "assistant");
    assert.deepEqual((await run("get", { id: conversation })).items, [compacted.item, newest]);
    assert.deepEqual(await run("compact", draft), compacted);
    await assert.rejects(
      run("compact", { ...draft, summary: { ...draft.summary, content: "changed" } }),
      /conversation_conflict/,
    );
    await assert.rejects(
      run("append", { id: conversation, expected_revision: 6, item: first }),
      /conversation_conflict/,
    );
    assert.doesNotMatch(
      JSON.stringify(
        (await f.db.query("select items from developer_conversation_export_records_v1")).rows,
      ),
      /old secret/,
    );
    for (let i = 0; i < 25; i++)
      await run("append", {
        id: conversation,
        expected_revision: 6 + i,
        item: { id: id(100 + i), role: "user", content: "message " + i },
      });
    const page = await run("get_page", { id: conversation, page: 0, revision: 31 });
    assert.equal(page.data.length, 25);
    assert.equal(page.has_more, true);
    const last = await run("get_page", { id: conversation, page: 1, revision: 31 });
    assert.equal(last.data.length, 2);
    assert.equal(last.has_more, false);
    await assert.rejects(
      run("get_page", { id: conversation, page: 1, revision: 30 }),
      /conversation_conflict/,
    );
    assert.equal((await run("list_page", { page: 0 })).data[0].id, conversation);
    assert.deepEqual((await run("list_page", { page: 1 })).data, []);
    receiptFields(receiptSchema("conversations", "get").oneOf[4], page);
    receiptFields(
      receiptSchema("conversations", "get").oneOf[3],
      await run("list_page", { page: 0 }),
    );
    // 100 active messages remains the server ceiling even with separate retry tombstones.
    for (let i = 0; i < 73; i++)
      await run("append", {
        id: conversation,
        expected_revision: 31 + i,
        item: { id: id(200 + i), role: "user", content: "more " + i },
      });
    await assert.rejects(
      run("append", {
        id: conversation,
        expected_revision: 104,
        item: { id: id(300), role: "user", content: "over ceiling" },
      }),
      /conversation_quota_exceeded/,
    );
    const prefix = (await run("get", { id: conversation })).items.slice(0, 2).map((x) => x.id);
    await run("compact", {
      id: conversation,
      expected_revision: 104,
      item_ids: prefix,
      summary: { id: id(301), content: "second summary" },
    });
    assert.equal(
      (
        await run("append", {
          id: conversation,
          expected_revision: 105,
          item: { id: id(300), role: "user", content: "now within ceiling" },
        })
      ).revision,
      106,
    );
    assert.equal((await run("get", { id: conversation })).items.length, 100);

    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_conversations_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    await f.db.exec(`reset role;delete from auth.users where id='${owner}';set role service_role`);
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_conversations_v1")).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});

test("agent definitions preserve immutable revisions and owner boundaries", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_agents_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input, user = owner) =>
      (
        await f.db.query("select manage_developer_agents_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const agent = id(61);
    const definition = {
      name: "Reviewer",
      model: "kova-fast",
      instructions: "Summarize evidence.",
      max_output_tokens: 100,
    };
    const create = { id: agent, definition };
    assert.equal((await run("create", create)).version, 1);
    assert.equal((await run("create", create)).version, 1);
    const update = {
      id: agent,
      expected_version: 1,
      definition: { ...definition, instructions: "List evidence." },
    };
    assert.equal((await run("update", update)).version, 2);
    assert.equal((await run("update", update)).version, 2);
    await assert.rejects(
      run("update", { ...update, definition: { ...definition, instructions: "Changed" } }),
      /agent_conflict/,
    );
    assert.equal(
      (await run("get", { id: agent, version: 1 })).definition.instructions,
      definition.instructions,
    );
    assert.equal((await run("get", { id: agent })).version, 2);
    assert.equal((await run("list", {})).data[0].definition, undefined);
    await assert.rejects(run("get", { id: agent }, other), /scope_required/);
    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_agent_versions_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    await run("delete", { id: agent });
    await assert.rejects(run("get", { id: agent, version: 1 }), /agent_not_found/);
    await run("create", create);
    await f.db.exec(`reset role;delete from auth.users where id='${owner}';set role service_role`);
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_agent_versions_v1")).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});

test("skill versions are private, immutable and project scoped", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_skills_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input, user = owner) =>
      (
        await f.db.query("select manage_developer_skills_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const skill = id(71);
    const definition = {
      name: "Review",
      description: "Review evidence",
      instructions: "Cite the evidence.",
    };
    const create = { id: skill, definition };
    assert.equal((await run("create", create)).version, 1);
    assert.equal((await run("create", create)).version, 1);
    await assert.rejects(
      run("create", { ...create, definition: { ...definition, code: "run" } }),
      /skill_invalid/,
    );
    const update = {
      id: skill,
      expected_version: 1,
      definition: { ...definition, instructions: "List evidence." },
    };
    assert.equal((await run("update", update)).version, 2);
    assert.equal((await run("update", update)).version, 2);
    await assert.rejects(
      run("update", { ...update, definition: { ...definition, instructions: "Changed" } }),
      /skill_conflict/,
    );
    assert.equal(
      (await run("get", { id: skill, version: 1 })).definition.instructions,
      definition.instructions,
    );
    assert.equal((await run("get", { id: skill })).version, 2);
    assert.equal((await run("list", {})).data[0].definition, undefined);
    await assert.rejects(run("get", { id: skill }, other), /scope_required/);
    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_skill_versions_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    await run("delete", { id: skill });
    await assert.rejects(run("get", { id: skill, version: 1 }), /skill_not_found/);
    await run("create", create);
    await f.db.exec(`reset role;delete from auth.users where id='${owner}';set role service_role`);
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_skill_versions_v1")).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});

test("prompt versions are private, immutable and project scoped", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_prompts_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input, user = owner) =>
      (
        await f.db.query("select manage_developer_prompts_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const prompt = id(71);
    const definition = {
      name: "Review",
      description: "Review evidence",
      prompt: "Cite the evidence.",
    };
    const create = { id: prompt, definition };
    assert.equal((await run("create", create)).version, 1);
    assert.equal((await run("create", create)).version, 1);
    const secondAccount = await f.manage("create_account", {
      name: "Second project",
      currency: "USD",
    });
    const secondKey = id(72);
    await f.manage("issue_key", {
      accountId: secondAccount.accountId,
      projectId: secondAccount.projectId,
      keyId: secondKey,
      name: "Second key",
      digest: "d".repeat(64),
      suffix: "abcdef",
      scopes: ["chat"],
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      limits,
    });
    const scoped = async (pKey, pProject, operation, input) =>
      (
        await f.db.query("select manage_developer_prompts_v1($1,$2,$3,$4,$5) result", [
          owner,
          pKey,
          pProject,
          operation,
          input,
        ])
      ).rows[0].result;
    assert.deepEqual((await scoped(secondKey, secondAccount.projectId, "list", {})).data, []);
    await assert.rejects(
      scoped(secondKey, secondAccount.projectId, "get", { id: prompt }),
      /prompt_not_found/,
    );
    await assert.rejects(
      scoped(key, secondAccount.projectId, "get", { id: prompt }),
      /scope_required/,
    );
    await scoped(secondKey, secondAccount.projectId, "create", {
      ...create,
      definition: { ...definition, prompt: "Second project only" },
    });
    assert.equal((await run("get", { id: prompt })).definition.prompt, definition.prompt);
    await assert.rejects(
      run("create", { ...create, definition: { ...definition, code: "run" } }),
      /prompt_invalid/,
    );
    const update = {
      id: prompt,
      expected_version: 1,
      definition: { ...definition, prompt: "List evidence." },
    };
    assert.equal((await run("update", update)).version, 2);
    assert.equal((await run("update", update)).version, 2);
    await assert.rejects(
      run("update", { ...update, definition: { ...definition, prompt: "Changed" } }),
      /prompt_conflict/,
    );
    assert.equal(
      (await run("get", { id: prompt, version: 1 })).definition.prompt,
      definition.prompt,
    );
    assert.equal((await run("get", { id: prompt })).version, 2);
    assert.equal((await run("list", {})).data[0].definition, undefined);
    await assert.rejects(run("get", { id: prompt }, other), /scope_required/);
    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_prompt_versions_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    const exported = (
      await f.db.query(
        "select definition from developer_prompt_export_records_v1 where project_id=$1",
        [f.account.projectId],
      )
    ).rows;
    assert.equal(exported.length, 2);
    await run("delete", { id: prompt });
    assert.equal(
      (
        await f.db.query(
          "select count(*)::int n from developer_prompt_export_records_v1 where project_id=$1",
          [f.account.projectId],
        )
      ).rows[0].n,
      0,
    );
    await assert.rejects(run("get", { id: prompt, version: 1 }), /prompt_not_found/);
    assert.equal(
      (await scoped(secondKey, secondAccount.projectId, "get", { id: prompt })).definition.prompt,
      "Second project only",
    );
    await run("create", create);
    await f.db.exec(`reset role;delete from auth.users where id='${owner}';set role service_role`);
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_prompt_versions_v1")).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});

test("outgoing webhook registration, stable test events, lease retry and rotation remain key scoped", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_webhooks_v1.sql", "utf8"));
    await f.db.exec(await readFile("supabase/pending/developer_webhook_retry_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input, user = owner) =>
      (
        await f.db.query("select manage_developer_webhooks_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const endpoint = id(81),
      event = id(82);
    const create = {
      id: endpoint,
      url: "https://hooks.example.com/kova",
      events: ["request.settled"],
    };
    const first = await run("create", create);
    assert.equal(first.generation, 1);
    assert.equal((await run("create", create)).secret_nonce, first.secret_nonce);
    assert.equal((await run("get", { id: endpoint })).secret_nonce, undefined);
    await assert.rejects(run("get", { id: endpoint }, other), /scope_required/);
    await assert.rejects(
      run("create", { ...create, url: "https://hooks.example.com/other" }),
      /webhook_conflict/,
    );
    assert.equal((await run("rotate", { id: endpoint, expected_generation: 1 })).generation, 2);
    assert.equal((await run("rotate", { id: endpoint, expected_generation: 1 })).generation, 2);
    await run("test", { id: endpoint, event_id: event });
    await run("test", { id: endpoint, event_id: event });
    const claim = async () =>
      (await f.db.query("select claim_developer_webhooks_v1(3) result")).rows[0].result;
    const claimed = await claim();
    assert.equal(claimed.length, 1);
    assert.equal(claimed[0].event.id, event);
    assert.equal(claimed[0].event.type, "webhook.test");
    assert.equal(claimed[0].endpoint.generation, 2);
    assert.deepEqual(await claim(), []);
    const finish = async (lease, status) =>
      (
        await f.db.query("select finish_developer_webhook_v1($1,$2,$3,$4,$5) result", [
          f.account.projectId,
          endpoint,
          event,
          lease,
          status,
        ])
      ).rows[0].result;
    assert.equal(await finish(id(99), 200), false);
    assert.equal(await finish(claimed[0].lease_token, 503), true);
    assert.equal((await run("deliveries", { id: endpoint })).data[0].status, "pending");
    assert.deepEqual(await claim(), []);
    const manualRetry = async (attempts, user = owner, target = endpoint, eventId = event) =>
      (
        await f.db.query("select retry_developer_webhook_v1($1,$2,$3,$4,$5,$6) result", [
          user,
          key,
          f.account.projectId,
          target,
          eventId,
          attempts,
        ])
      ).rows[0].result;
    await assert.rejects(manualRetry(0), /webhook_invalid/);
    await assert.rejects(manualRetry(2), /webhook_conflict/);
    await assert.rejects(manualRetry(1, other), /scope_required/);
    await assert.rejects(manualRetry(1, owner, id(94)), /webhook_not_found/);
    await assert.rejects(manualRetry(1, owner, endpoint, id(95)), /webhook_not_found/);
    assert.deepEqual(await manualRetry(1), { id: event, status: "pending" });
    assert.deepEqual(await manualRetry(1), { id: event, status: "pending" });
    assert.equal((await run("deliveries", { id: endpoint })).data[0].attempts, 1);
    const retry = await claim();
    assert.equal(retry[0].event.id, event);
    assert.notEqual(retry[0].lease_token, claimed[0].lease_token);
    await assert.rejects(manualRetry(2), /webhook_conflict/);
    assert.equal(await finish(retry[0].lease_token, 204), true);
    assert.equal((await run("deliveries", { id: endpoint })).data[0].status, "delivered");
    await assert.rejects(manualRetry(2), /webhook_conflict/);
    await assert.rejects(manualRetry(5), /webhook_invalid/);
    assert.deepEqual(await claim(), []);
    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_webhook_endpoints_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    await run("delete", { id: endpoint });
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_webhook_deliveries_v1")).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});

test("batch leases, aggregate maximums, cancellation and isolation", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_batches_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input, user = owner) =>
      (
        await f.db.query("select manage_developer_batches_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const batch = id(91),
      first = id(92),
      second = id(93);
    const item = (id, n) => ({
      id,
      input: {
        model: "kova-fast",
        messages: [{ role: "user", content: "hello" }],
        max_completion_tokens: 100,
      },
      authorization: "test-authorization",
      maximum_ticks: 100,
      request_group: n.repeat(64),
    });
    const input = {
      id: batch,
      currency: "USD",
      maximum_ticks: 200,
      request_digest: "a".repeat(64),
      expires_at: new Date(Date.now() + 3600000).toISOString(),
      items: [item(first, "b"), item(second, "c")],
    };
    await assert.rejects(run("create", { ...input, maximum_ticks: 199 }), /batch_budget_invalid/);
    const created = await run("create", input);
    receiptFields(receiptSchema("batches", "post", 202), created);
    receiptFields(receiptSchema("batches", "get").oneOf[0], await run("list", {}));
    assert.equal(created.id, batch);
    assert.equal((await run("create", input)).id, batch);
    await assert.rejects(
      run("create", { ...input, request_digest: "d".repeat(64) }),
      /batch_conflict/,
    );
    await assert.rejects(run("get", { id: batch }, other), /scope_required/);
    const claim = async () =>
      (await f.db.query("select claim_developer_batch_v1() result")).rows[0].result;
    const claimed = await claim();
    assert.equal(claimed.item.id, first);
    assert.equal(await claim(), null);
    receiptFields(receiptSchema("batches", "post").oneOf[1], await run("cancel", { id: batch }));
    const state = await run("get", { id: batch });
    receiptFields(receiptSchema("batches", "get").oneOf[1], state);
    receiptFields(
      receiptSchema("batches", "get").oneOf[2],
      await run("get_item", { id: batch, item_id: first }),
    );
    assert.deepEqual(
      state.items.map((item) => item.state),
      ["running", "canceled"],
    );
    assert.equal((await run("get_item", { id: batch, item_id: first })).authorization, undefined);
    const finish = async (lease) =>
      (
        await f.db.query("select finish_developer_batch_v1($1,$2,$3,$4,$5) result", [
          f.account.projectId,
          batch,
          first,
          lease,
          null,
        ])
      ).rows[0].result;
    assert.equal(await finish(id(99)), false);
    assert.equal(await finish(claimed.item.lease_token), true);
    assert.equal((await run("get_item", { id: batch, item_id: first })).state, "uncertain");
    assert.equal(await claim(), null);
    for (const role of ["anon", "authenticated"])
      assert.equal(
        (
          await f.db.query(
            "select has_table_privilege($1,'developer_batch_items_v1','select') allowed",
            [role],
          )
        ).rows[0].allowed,
        false,
      );
    assert.equal(
      (await f.db.query("select count(*)::int n from developer_batch_export_records_v1")).rows[0].n,
      2,
    );
  } finally {
    await f.db.close();
  }
});

test("scheduled automations are separately scoped and respect due time and pause", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_batches_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input) =>
      (
        await f.db.query("select manage_developer_batches_v1($1,$2,$3,$4,$5) result", [
          owner,
          key,
          f.account.projectId,
          operation,
          { ...input, resource_kind: "automation" },
        ])
      ).rows[0].result;
    const batch = id(101),
      item = id(102);
    await run("create", {
      id: batch,
      currency: "USD",
      maximum_ticks: 100,
      request_digest: "a".repeat(64),
      expires_at: new Date(Date.now() + 3600000).toISOString(),
      items: [
        {
          id: item,
          input: { model: "kova-fast" },
          authorization: "test-authorization",
          maximum_ticks: 100,
          request_group: "b".repeat(64),
          run_at: new Date(Date.now() + 600000).toISOString(),
        },
      ],
    });
    const claim = async (enabled) =>
      (await f.db.query("select claim_developer_batch_v1($1) result", [enabled])).rows[0].result;
    assert.equal(await claim(true), null);
    await assert.rejects(
      f.db.query("select manage_developer_batches_v1($1,$2,$3,'get',$4)", [
        owner,
        key,
        f.account.projectId,
        { id: batch },
      ]),
      /batch_not_found/,
    );
    const paused = await run("pause", { id: batch });
    receiptFields(receiptSchema("automations", "post").oneOf[2], paused);
    assert.ok(paused.paused_at);
    await f.db.query(
      "update developer_batch_items_v1 set run_at=now()-interval '1 second' where id=$1",
      [item],
    );
    assert.equal(await claim(true), null);
    assert.equal((await run("resume", { id: batch })).paused_at, null);
    assert.equal(await claim(false), null);
    const due = await claim(true);
    assert.equal(due.item.id, item);
    await run("cancel", { id: batch });
    assert.equal(await claim(true), null);
  } finally {
    await f.db.close();
  }
});

test("resumable uploads validate byte offsets and digest, erase temporary data, and retain scoped receipts", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    await f.db.exec(await readFile("supabase/pending/developer_uploads_v1.sql", "utf8"));
    await f.db.exec("set role service_role");
    const run = async (operation, input = {}, user = owner) =>
      (
        await f.db.query("select manage_developer_uploads_v1($1,$2,$3,$4,$5) result", [
          user,
          key,
          f.account.projectId,
          operation,
          input,
        ])
      ).rows[0].result;
    const bytes = Buffer.from("café\n");
    const sha256 = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
    const metadata = {
      id: id(81),
      filename: "note.txt",
      mime_type: "text/plain",
      total_bytes: bytes.length,
      sha256,
    };
    assert.equal((await run("create", metadata)).received_bytes, 0);
    assert.equal((await run("create", metadata)).id, metadata.id);
    await assert.rejects(run("create", { ...metadata, total_bytes: 7 }), /idempotency_conflict/);
    await assert.rejects(run("get", { id: metadata.id }, other), /scope_required/);
    await assert.rejects(
      run("append", { id: metadata.id, offset: 1, data: "YQ==" }),
      /offset_conflict/,
    );
    const part = { id: metadata.id, offset: 0, data: bytes.subarray(0, 4).toString("base64") };
    assert.equal((await run("append", part)).received_bytes, 4);
    assert.equal((await run("append", part)).part_count, 1);
    await assert.rejects(run("append", { ...part, data: "YQ==" }), /idempotency_conflict/);
    await assert.rejects(run("complete", { id: metadata.id }), /digest_conflict/);
    await run("append", { id: metadata.id, offset: 4, data: bytes.subarray(4).toString("base64") });
    const receipt = await run("complete", { id: metadata.id });
    assert.equal(receipt.state, "completed");
    assert.equal((await run("complete", { id: metadata.id })).file_id, receipt.file_id);
    assert.equal((await f.file("get", { id: receipt.file_id })).content, "café\n");
    assert.equal(receipt.payload, undefined);
    assert.equal(
      (await f.db.query("select payload from developer_uploads_v1 where id=$1", [metadata.id]))
        .rows[0].payload,
      null,
    );
    await assert.rejects(run("cancel", { id: metadata.id }), /state_conflict/);
    const canceled = { ...metadata, id: id(82) };
    await run("create", canceled);
    await run("append", { ...part, id: canceled.id });
    assert.equal((await run("cancel", { id: canceled.id })).state, "canceled");
    assert.equal((await run("cancel", { id: canceled.id })).state, "canceled");
    await assert.rejects(run("complete", { id: canceled.id }), /state_conflict/);
    assert.equal((await run("list")).data.length, 2);
    assert.equal(
      (
        await f.db.query(
          "select count(*)::int n from developer_upload_export_records_v1 where payload_base64 is not null",
        )
      ).rows[0].n,
      0,
    );
    await f.db.exec(
      "update developer_uploads_v1 set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour'",
    );
    assert.equal((await f.db.query("select expire_developer_uploads_v1(100) n")).rows[0].n, 2);
    await assert.rejects(run("get", { id: metadata.id }), /not_found/);
    assert.equal((await f.file("get", { id: receipt.file_id })).content, "café\n");
  } finally {
    await f.db.close();
  }
});

test("SDK storage cookbooks reach actual HTTP handlers and PostgreSQL lifecycle functions", async () => {
  const f = await fixture();
  const slot = Symbol.for("kova.cookbook-storage-fixture");
  try {
    await f.db.exec("reset role");
    for (const name of ["developer_conversations_v1", "developer_conversation_compaction_v1"])
      await f.db.exec(await readFile(`supabase/pending/${name}.sql`, "utf8"));
    await f.db.exec("set role service_role");
    const allowed = new Set(["manage_developer_files", "manage_developer_conversations_v1"]);
    const rpc = (name, args) => ({
      abortSignal: async () => {
        assert.ok(allowed.has(name));
        try {
          const result = await f.db.query(`select public.${name}($1,$2,$3,$4,$5) result`, [
            args.p_owner,
            args.p_key,
            args.p_project,
            args.p_operation,
            args.p_input,
          ]);
          return { data: result.rows[0].result, error: null };
        } catch (error) {
          return { data: null, error: { message: error.message } };
        }
      },
    });
    const apiKey = `kova_${key}_${"a".repeat(43)}`;
    globalThis[slot] = {
      auth: async (request) => {
        if (request.headers.get("authorization") !== `Bearer ${apiKey}`)
          throw Error("developer_unauthorized");
        return {
          ownerId: owner,
          id: key,
          project_id: f.account.projectId,
          capabilities: ["chat", "files"],
          db: { rpc },
        };
      },
      db: { rpc },
      failure: (error) => {
        const { status, code, message } = developerHttpError(error);
        return Response.json({ error: { code, message } }, { status });
      },
    };
    async function handler(name) {
      let source = await readFile(`src/lib/pricing/${name}.server.ts`, "utf8");
      source = source.replace(/import\s*\{[^}]+\}\s*from\s*"([^"]+)";/g, (full, path) => {
        if (path === "node:crypto") return full;
        if (path === "./developer-platform.server")
          return 'const x=globalThis[Symbol.for("kova.cookbook-storage-fixture")], authenticateDeveloper=x.auth,developerDatabase=()=>x.db,developerJson=(data,status=200)=>Response.json(data,{status}),developerFailure=x.failure;';
        if (path === "@/lib/runtime-env.server") return 'const runtimeEnv=()=>"true";';
        if (path === "@/lib/distributed-rate-limit.server")
          return 'const consumeApplicationRateLimit=async()=>({allowed:true,status:"allowed"});';
        if (path === "@/lib/api-auth.server")
          return 'const requireVerifiedUser=async()=>{throw Error("unexpected owner path")};';
        if (path === "@/lib/auth-security.mjs") return "const isCrossSiteMutation=()=>false;";
        if (path.endsWith(".mjs"))
          return full.replace(
            JSON.stringify(path),
            JSON.stringify(
              new URL(
                path.startsWith("@/")
                  ? `../../src/${path.slice(2)}`
                  : `../../src/lib/pricing/${path.slice(2)}`,
                import.meta.url,
              ).href,
            ),
          );
        throw Error("unexpected dependency: " + path);
      });
      const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      return import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
    }
    const { handleDeveloperFiles } = await handler("developer-files");
    const { handleDeveloperConversations } = await handler("developer-conversations");
    const client = new KovaGPT({
      apiKey,
      fetch: async (url, init) => {
        const request = new Request(url, init);
        const path = new URL(url).pathname;
        if (path === "/api/v1/files") return handleDeveloperFiles(request);
        if (path === "/api/v1/conversations") return handleDeveloperConversations(request);
        if (path === "/api/v1/file-search") {
          try {
            await globalThis[slot].auth(request);
            const input = parseDeveloperFileSearch(await request.json());
            const files = await Promise.all(input.fileIds.map((id) => f.file("get", { id })));
            return Response.json(searchDeveloperFileRecords(input, files));
          } catch (error) {
            return globalThis[slot].failure(error);
          }
        }
        throw Error("unexpected dispatch");
      },
    });
    const document = await privateDocument(client, {
      uploadKey: "cookbook-file",
      text: "Private orchid care notes",
      query: "orchid",
    });
    assert.equal(document.file.content, "Private orchid care notes");
    assert.equal(document.hits.data[0].file_id, document.file.id);
    assert.equal(document.hits.data[0].snippet, document.file.content);
    assert.equal((await client.files.list()).data.length, 0);
    await assert.rejects(client.files.retrieve(document.file.id), (e) => e.status === 404);
    const page = await compactConversation(client, {
      id: id(80),
      firstId: id(81),
      secondId: id(82),
      summaryId: id(83),
      first: "First message",
      second: "Second message",
      summary: "Caller summary",
    });
    assert.equal(page.revision, 3);
    assert.deepEqual(page.data, [{ id: id(83), role: "assistant", content: "Caller summary" }]);
    assert.equal((await client.conversations.list()).data.length, 0);
    await assert.rejects(client.conversations.retrieve(id(80)), (e) => e.status === 404);
  } finally {
    delete globalThis[slot];
    await f.db.close();
  }
});

test("developer resource isolation across independently authenticated tenants, sibling projects and consumer IDs", async () => {
  const f = await fixture();
  try {
    await f.db.exec("reset role");
    for (const name of [
      "developer_vector_stores_v1",
      "developer_conversations_v1",
      "developer_agents_v1",
      "developer_skills_v1",
      "developer_prompts_v1",
      "developer_uploads_v1",
      "developer_webhooks_v1",
      "developer_batches_v1",
    ])
      await f.db.exec(await readFile(`supabase/pending/${name}.sql`, "utf8"));
    const consumerId = id(700);
    await f.db.exec(`create table projects(id uuid primary key,owner_id uuid,name text);
      create table library_file_uploads(id uuid primary key,owner_id uuid,filename text);
      create table chat_history_records(id uuid primary key,owner_id uuid,content text);
      insert into projects values('${consumerId}','${owner}','consumer-private');
      insert into library_file_uploads values('${consumerId}','${owner}','consumer-private');
      insert into chat_history_records values('${consumerId}','${owner}','consumer-private');
      grant select on projects,library_file_uploads,chat_history_records to service_role;
      set role service_role`);
    const scopes = ["chat", "files", "embeddings"];
    await f.db.query("update developer_billing_keys set capabilities=$1 where id=$2", [
      scopes,
      key,
    ]);
    const issue = async (actor, name, keyId) => {
      const workspace = await f.manage("create_account", { name, currency: "USD" }, actor);
      await f.manage(
        "issue_key",
        {
          accountId: workspace.accountId,
          projectId: workspace.projectId,
          keyId,
          name,
          digest: "d".repeat(64),
          suffix: "abcdef",
          scopes,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          limits,
        },
        actor,
      );
      return [actor, keyId, workspace.projectId];
    };
    const own = [owner, key, f.account.projectId];
    const sibling = await issue(owner, "Sibling", id(701));
    const foreign = await issue(other, "Foreign", id(702));
    const run = async (rpc, principal, operation, input) =>
      (await f.db.query(`select ${rpc}($1,$2,$3,$4,$5) result`, [...principal, operation, input]))
        .rows[0].result;
    const resourceId = id(703);
    const cases = [
      [
        "manage_developer_agents_v1",
        {
          id: resourceId,
          definition: {
            name: "Private A",
            model: "kova-fast",
            instructions: "private-a",
            max_output_tokens: 100,
          },
        },
      ],
      [
        "manage_developer_skills_v1",
        {
          id: resourceId,
          definition: { name: "Private A", description: "Review", instructions: "private-a" },
        },
      ],
      [
        "manage_developer_prompts_v1",
        {
          id: resourceId,
          definition: { name: "Private A", description: "Review", prompt: "private-a" },
        },
      ],
      ["manage_developer_conversations_v1", { id: resourceId, title: "private-a" }],
      [
        "manage_developer_uploads_v1",
        {
          id: resourceId,
          filename: "private-a.txt",
          mime_type: "text/plain",
          total_bytes: 1,
          sha256: "a".repeat(64),
        },
      ],
      [
        "manage_developer_webhooks_v1",
        { id: resourceId, url: "https://hooks.example.com/private-a", events: ["request.settled"] },
      ],
    ];
    for (const [rpc, input] of cases) {
      const created = await run(rpc, own, "create", input);
      assert.equal(created.id, resourceId, rpc);
      for (const principal of [sibling, foreign]) {
        assert.deepEqual((await run(rpc, principal, "list", {})).data, [], rpc);
        await assert.rejects(run(rpc, principal, "get", { id: resourceId }), /not_found/, rpc);
      }
      await assert.rejects(run(rpc, own, "get", { id: consumerId }), /not_found/, rpc);
      await assert.rejects(
        run(rpc, [other, key, f.account.projectId], "get", { id: resourceId }),
        /scope_required/,
        rpc,
      );
      assert.equal((await run(rpc, own, "get", { id: resourceId })).id, resourceId, rpc);
      for (const role of ["anon", "authenticated"])
        assert.equal(
          (
            await f.db.query("select has_function_privilege($1,$2,'execute') allowed", [
              role,
              `${rpc}(uuid,uuid,uuid,text,jsonb)`,
            ])
          ).rows[0].allowed,
          false,
          rpc,
        );
    }
    const file = await f.file("create", upload("private-a"));
    const vectorRpc = "manage_developer_vector_stores_v1";
    const vector = await run(vectorRpc, own, "create", {
      name: "private-a",
      model: "kova-embedding",
      dimensions: 3,
      request_digest: "a".repeat(64),
    });
    for (const principal of [sibling, foreign]) {
      assert.deepEqual(
        (await run("manage_developer_files", principal, "list", { page: 0 })).data,
        [],
      );
      await assert.rejects(
        run("manage_developer_files", principal, "get", { id: file.id }),
        /not_found/,
      );
      assert.deepEqual((await run(vectorRpc, principal, "list", { page: 0 })).data, []);
      await assert.rejects(run(vectorRpc, principal, "get", { store_id: vector.id }), /not_found/);
    }
    await assert.rejects(f.file("get", { id: consumerId }), /not_found/);
    await assert.rejects(
      run(vectorRpc, own, "upsert", {
        store_id: vector.id,
        model: "kova-embedding",
        entry_id: "consumer",
        vector: [1, 0, 0],
        text: "consumer-private",
        file_id: consumerId,
      }),
      /not_found/,
    );
    const batchRpc = "manage_developer_batches_v1";
    await run(batchRpc, own, "create", {
      id: resourceId,
      currency: "USD",
      maximum_ticks: 100,
      request_digest: "a".repeat(64),
      expires_at: new Date(Date.now() + 3600000).toISOString(),
      items: [
        {
          id: id(704),
          input: { model: "kova-fast", input: "private-a" },
          authorization: "private-a",
          maximum_ticks: 100,
          request_group: "b".repeat(64),
        },
      ],
    });
    for (const principal of [sibling, foreign]) {
      assert.deepEqual((await run(batchRpc, principal, "list", {})).data, []);
      await assert.rejects(run(batchRpc, principal, "get", { id: resourceId }), /not_found/);
    }
    // Same resource IDs in different projects and multiple revisions must not make
    // an owner export unstable at a page boundary, or reveal a foreign owner's rows.
    for (const [rpc, input] of cases.filter(([rpc]) => /prompts|uploads/.test(rpc))) {
      await run(rpc, sibling, "create", input);
      await run(rpc, foreign, "create", input);
      if (rpc.includes("prompts"))
        await run(rpc, own, "update", {
          ...input,
          expected_version: 1,
          definition: { ...input.definition, prompt: "revision 2" },
        });
    }
    for (const [table, keys, count] of [
      ["developer_prompt_export_records_v1", ["project_id", "id", "version"], 3],
      ["developer_upload_export_records_v1", ["project_id", "id"], 2],
    ]) {
      const query = () => {
        const order = [];
        return {
          order(key) {
            order.push(key);
            return this;
          },
          async range(from, to) {
            assert.deepEqual(order, keys);
            return {
              data: (
                await f.db.query(
                  `select * from ${table} where owner_id=$1 order by ${order.join(",")} limit $2 offset $3`,
                  [owner, to - from + 1, from],
                )
              ).rows,
              error: null,
            };
          },
        };
      };
      const rows = await readAccountExportRows(query, table, 1, 10);
      assert.equal(rows.length, count);
      assert.ok(rows.every((row) => row.owner_id === owner));
      assert.equal(new Set(rows.map((row) => keys.map((key) => row[key]).join(":"))).size, count);
    }
    // A revoked, previously valid key must not retain access to any of the resource families.
    await f.db.query(
      "update developer_billing_keys set enabled=false,revoked_at=now() where id=$1",
      [key],
    );
    for (const rpc of [...cases.map(([rpc]) => rpc), vectorRpc, batchRpc, "manage_developer_files"])
      await assert.rejects(run(rpc, own, "list", {}), /scope_required/, rpc);
  } finally {
    await f.db.close();
  }
});
