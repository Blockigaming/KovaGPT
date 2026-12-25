import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  analysisCleanupBinding,
  analysisCleanupReady,
  attemptAnalysisCleanup,
  deleteObservedAnalysisContainer,
  registerAndDisposeAnalysisContainer,
  registerAndDisposeAnalysisContainers,
} from "../../src/lib/pricing/developer-analysis-cleanup.mjs";

const key = "fixture-key-not-a-real-provider-key";
const binding = analysisCleanupBinding(key);
const other = analysisCleanupBinding(key + "2");
const id = "cntr_fixture";
const lease = "11111111-1111-4111-8111-111111111111";

test("durable cleanup retains failed obligations, excludes stale leases and wrong credentials", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
    await db.exec(await readFile("supabase/pending/developer_analysis_cleanup_v1.sql", "utf8"));
    const rpc = async (name, args) =>
      (
        await db.query(
          `select public.${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) as result`,
          args,
        )
      ).rows[0].result;
    const enqueue = (b) => rpc("enqueue_developer_analysis_cleanup_v1", [id, b]);
    const claim = (b = binding) => rpc("claim_developer_analysis_cleanup_v1", [b, id]);
    const finish = (token, success, b = binding) =>
      rpc("finish_developer_analysis_cleanup_v1", [b, id, token, success]);
    await db.exec("set role anon");
    await assert.rejects(enqueue(binding), /permission denied/);
    await db.exec("reset role;set role service_role");
    assert.equal(await enqueue(binding), true);
    assert.equal(await enqueue(binding), true);
    assert.equal(await enqueue(other), false);
    assert.equal(await claim(other), null);
    const first = await claim();
    assert.equal(first.container_id, id);
    assert.equal(await claim(), null);
    assert.equal(await finish(first.lease_token, true, other), false);
    assert.equal(await finish(first.lease_token, false), true);
    assert.equal(await claim(), null);
    assert.equal(
      analysisCleanupReady(await rpc("developer_analysis_cleanup_health_v1", [binding])),
      true,
    );
    assert.equal(
      analysisCleanupReady(await rpc("developer_analysis_cleanup_health_v1", [other])),
      false,
    );
    await db.exec(
      "update developer_analysis_cleanup_v1 set next_attempt_at=now()-interval '1 second', observed_at=now()-interval '11 minutes'",
    );
    assert.equal(
      analysisCleanupReady(await rpc("developer_analysis_cleanup_health_v1", [binding])),
      false,
    );
    const second = await claim();
    assert.notEqual(second.lease_token, first.lease_token);
    assert.equal(await finish(first.lease_token, true), false);
    await db.exec(
      "update developer_analysis_cleanup_v1 set lease_expires_at=now()-interval '1 second'",
    );
    const third = await claim();
    assert.notEqual(third.lease_token, second.lease_token);
    assert.equal(await finish(second.lease_token, true), false);
    assert.equal(await finish(third.lease_token, true), true);
    assert.equal(await claim(), null);
    assert.equal(
      analysisCleanupReady(await rpc("developer_analysis_cleanup_health_v1", [binding])),
      true,
    );
  } finally {
    await db.close();
  }
});

test("provider deletion accepts only bound ID confirmation or absence", async () => {
  const send = async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/containers/" + id);
    assert.equal(init.method, "DELETE");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer " + key);
    return Response.json({ id, deleted: true });
  };
  await deleteObservedAnalysisContainer(id, key, send);
  await deleteObservedAnalysisContainer(id, key, async () => new Response(null, { status: 404 }));
  for (const response of [
    Response.json({ id: "cntr_wrong", deleted: true }),
    Response.json({ id, deleted: false }),
    new Response("x".repeat(8193)),
    new Response(null, { status: 403 }),
  ])
    await assert.rejects(
      deleteObservedAnalysisContainer(id, key, async () => response),
      /cleanup_unavailable/,
    );
  await assert.rejects(
    deleteObservedAnalysisContainer("../wrong", key, send),
    /cleanup_unavailable/,
  );
});

test("register first, retain failed deletions and never dispose across credential conflicts", async () => {
  const calls = [];
  const ops = {
    enqueue: async (container) => (calls.push(["enqueue", container]), true),
    claim: async (container) => (
      calls.push(["claim", container]),
      { container_id: id, lease_token: lease }
    ),
    dispose: async (container) => {
      calls.push(["delete", container]);
    },
    finish: async (container, token, success) => (
      calls.push(["finish", container, token, success]),
      true
    ),
  };
  await registerAndDisposeAnalysisContainer(ops, id);
  assert.deepEqual(calls, [
    ["enqueue", id],
    ["claim", id],
    ["delete", id],
    ["finish", id, lease, true],
  ]);
  calls.length = 0;
  await assert.rejects(
    registerAndDisposeAnalysisContainer({ ...ops, enqueue: async () => false }, id),
    /cleanup_unavailable/,
  );
  assert.deepEqual(calls, []);
  await assert.rejects(
    registerAndDisposeAnalysisContainer(
      {
        ...ops,
        enqueue: async () => {
          throw Error("database down");
        },
      },
      id,
    ),
    /cleanup_unavailable/,
  );
  assert.deepEqual(calls, [["delete", id]]);
  calls.length = 0;
  assert.equal(
    await attemptAnalysisCleanup(
      {
        ...ops,
        dispose: async () => {
          throw Error("timeout");
        },
      },
      id,
    ),
    "retry",
  );
  assert.deepEqual(calls, [
    ["claim", id],
    ["finish", id, lease, false],
  ]);
  await assert.rejects(
    attemptAnalysisCleanup(
      { ...ops, claim: async () => ({ container_id: "cntr_wrong", lease_token: lease }) },
      id,
    ),
    /cleanup_unavailable/,
  );
});

test("batch registration persists all observed IDs and never overwrites a conflicting binding", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
    await db.exec(await readFile("supabase/pending/developer_analysis_cleanup_v1.sql", "utf8"));
    await db.exec(
      await readFile("supabase/pending/developer_analysis_cleanup_batch_v2.sql", "utf8"),
    );
    const batch = async (ids, b = binding) =>
      (await db.query("select enqueue_developer_analysis_cleanup_batch_v2($1,$2) result", [ids, b]))
        .rows[0].result;
    await db.exec("set role authenticated");
    await assert.rejects(batch([id]), /permission denied/);
    await db.exec("reset role;set role service_role");
    assert.equal(await batch([id], other), true);
    assert.equal(await batch([id, "cntr_second", "cntr_third"]), false);
    assert.equal(await batch(["cntr_second", "cntr_third"]), true);
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from developer_analysis_cleanup_v1 where credential_binding=$1",
          [binding],
        )
      ).rows[0].n,
      2,
    );
    for (const ids of [
      [],
      [id, id],
      ["invalid"],
      Array.from({ length: 257 }, (_, i) => "cntr_" + i),
    ])
      await assert.rejects(batch(ids), /cleanup_invalid/);
  } finally {
    await db.close();
  }
});
test("multi-ID cleanup persists before deletion and limits synchronous calls to two", async () => {
  const calls = [];
  const ids = [id, "cntr_second", "cntr_third"];
  const ops = {
    enqueueBatch: async (values) => (calls.push(["batch", ...values]), true),
    claim: async (container) => ({ container_id: container, lease_token: lease }),
    dispose: async (container) => {
      calls.push(["delete", container]);
    },
    finish: async () => true,
  };
  await registerAndDisposeAnalysisContainers(ops, ids);
  assert.deepEqual(calls, [
    ["batch", ...ids],
    ["delete", id],
    ["delete", "cntr_second"],
  ]);
  calls.length = 0;
  await assert.rejects(
    registerAndDisposeAnalysisContainers({ ...ops, enqueueBatch: async () => false }, ids),
    /cleanup_unavailable/,
  );
  assert.deepEqual(calls, []);
});
