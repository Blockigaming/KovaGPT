import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  enterpriseStorageFixture,
  owner,
  member,
  outsider,
  org,
} from "../helpers/enterprise-storage-fixture.mjs";
const runId = "55000000-0000-4000-8000-000000000001",
  stepId = "66000000-0000-4000-8000-000000000001";
const artifactId = "77000000-0000-4000-8000-000000000001",
  runnerId = "88000000-0000-4000-8000-000000000001";
const inputHash = "a".repeat(64),
  sha = "b".repeat(64);
const writeAttempt = "99000000-0000-4000-8000-000000000001";
async function fixture(t) {
  const db = await enterpriseStorageFixture(t);
  await db.exec(`
    create table work_execution_runs(id uuid primary key,owner_id uuid,request_id uuid,request_hash text,revision bigint,status text,state jsonb,updated_at timestamptz default now());
    create table work_execution_receipts(owner_id uuid,mutation_id uuid,mutation_hash text,run_id uuid,revision bigint);
    create table work_saved_records(id uuid,owner_id uuid,kind text,deleted_at timestamptz,revision bigint,payload jsonb);
    create table work_execution_events(run_id uuid,owner_id uuid,revision bigint,kind text,detail jsonb);
    create table work_execution_outputs(id uuid,owner_id uuid,run_id uuid,project_file_id uuid,sha256 text);
    create table account_deletion_fences(user_id uuid);
    create table user_preferences(user_id uuid,settings jsonb);
    create table notification_preferences(user_id uuid,in_app_enabled boolean,categories jsonb);
    create table app_notifications(owner_id uuid,type text,title text,safe_preview text,action_url text,source_entity text,delivery_state text);
    create table user_library_items(id uuid,user_id uuid);
    create table projects(id uuid,deletion_requested_at timestamptz);
    create table project_members(project_id uuid,user_id uuid,role text);
    create table project_files(id uuid,project_id uuid,status text,content_sha256 text);
    create function kova_private.auth_user_exists(uuid) returns boolean language sql stable as $$select true$$;
  `);
  const source = readFileSync(
    "supabase/migrations/20261106182723_kova_work_browser_launch_forward.sql",
    "utf8",
  );
  for (const signature of [
    "create function public.assert_work_execution_lease(",
    "create or replace function public.commit_work_execution(",
  ]) {
    const start = source.indexOf(signature);
    await db.exec(source.slice(start, source.indexOf("end $$;", start) + 7));
  }
  await db.exec(
    readFileSync("supabase/migrations/20261202204500_enterprise_work_output_storage.sql", "utf8"),
  );
  const state = {
    protocol: "kova-work-v1",
    id: runId,
    ownerId: owner,
    epoch: 1,
    revision: 1,
    status: "running",
    runnerId,
    requestHash: inputHash,
    request: { organizationId: org, mutationId: artifactId },
    enterpriseScope: { organizationId: org, revision: 1 },
    stepIds: [stepId],
    step: { id: stepId, epoch: 1, inputHash },
    lease: { expiresAt: Date.now() + 60_000 },
    deadline: Date.now() + 600_000,
    outputRefs: [],
    event: { kind: "running", detail: {} },
  };
  await db.query("insert into work_execution_runs values ($1,$2,$3,$4,1,'running',$5,now())", [
    runId,
    owner,
    artifactId,
    inputHash,
    JSON.stringify(state),
  ]);
  await db.query(
    "insert into enterprise_workspace_usage(organization_id,request_id,member_id,period_start,model,reasoning,state,input_tokens,output_tokens,cost_micros,contract_revision,execution_context) values($1,$2,$3,now(),'kova-argon-4.6','lite','settled',5,5,100,1,$4)",
    [
      org,
      stepId,
      owner,
      JSON.stringify({ workRunId: runId, stepId, epoch: 1, receiptHash: "c".repeat(64) }),
    ],
  );
  return { db, state };
}
const proof = [owner, runId, 1, 1, stepId, inputHash, artifactId, sha, 12, "text/plain"];
async function reserve(db, values = proof) {
  return (
    await db.query(
      "select reserve_enterprise_work_output($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'result.txt') value",
      values,
    )
  ).rows[0].value;
}
async function publish(db, file) {
  const current = (
    await db.query("select storage_write_state from enterprise_workspace_files where id=$1", [
      file.id,
    ])
  ).rows[0];
  if (current.storage_write_state !== "confirmed") {
    const claim = await claimWrite(db, file);
    await finishWrite(db, file, claim.attemptId, "confirmed");
  }
  return (
    await db.query(
      "select publish_enterprise_work_output($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) value",
      [...proof, file.id],
    )
  ).rows[0].value;
}
async function claimWrite(db, file, attempt = writeAttempt) {
  return (
    await db.query("select claim_enterprise_work_output_write($1,$2,1,$3) value", [
      owner,
      file.id,
      attempt,
    ])
  ).rows[0].value;
}
async function finishWrite(db, file, attempt = writeAttempt, outcome = "confirmed") {
  return (
    await db.query("select finish_enterprise_work_output_write($1,$2,$3,$4,$5) value", [
      owner,
      file.id,
      file.generation,
      attempt,
      outcome,
    ])
  ).rows[0].value;
}
async function access(db, file, operation = "read", actor = owner) {
  return (
    await db.query("select access_enterprise_work_output($1,$2,$3) value", [
      actor,
      file.id,
      operation,
    ])
  ).rows[0].value;
}
async function listOutputs(db, actor = owner) {
  return (await db.query("select list_enterprise_work_outputs($1,$2) value", [actor, runId]))
    .rows[0].value.outputs;
}

test("Enterprise Work output publishes without consumer storage and is owner- and workspace-bound", async (t) => {
  const { db } = await fixture(t),
    file = await reserve(db);
  assert.equal(file.source, "work");
  await assert.rejects(
    db.query("select claim_enterprise_file_write($1,$2,$3,$4,$5)", [
      owner,
      org,
      file.id,
      file.generation,
      writeAttempt,
    ]),
    { code: "40001" },
  );
  await assert.rejects(
    db.query("select finish_enterprise_file_write($1,$2,$3,$4,'confirmed')", [
      owner,
      file.id,
      file.generation,
      writeAttempt,
    ]),
    { code: "40001" },
  );
  assert.equal(file.organization_id, org);
  assert.match(file.storage_path, /\.artifact$/);
  assert.deepEqual(await reserve(db), file);
  assert.deepEqual(await listOutputs(db), [
    { kind: "enterpriseFile", id: file.id, fileName: "result.txt", state: "pending", bytes: 12 },
  ]);
  await assert.rejects(listOutputs(db, member), { code: "P0002" });
  await assert.rejects(listOutputs(db, outsider), { code: "P0002" });
  assert.equal((await db.query("select count(*)::int n from user_library_items")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int n from project_files")).rows[0].n, 0);
  await assert.rejects(access(db, file), { code: "P0002" });
  assert.equal((await publish(db, file)).kind, "enterpriseFile");
  await publish(db, file);
  assert.equal((await access(db, file)).id, file.id);
  assert.equal((await listOutputs(db))[0].state, "ready");
  await assert.rejects(access(db, file, "read", member), { code: "P0002" });
  await assert.rejects(access(db, file, "read", outsider), { code: "P0002" });
  await assert.rejects(
    db.query("select access_enterprise_file($1,$2,$3,$4,'read')", [
      owner,
      org,
      file.id,
      file.generation,
    ]),
    { code: "P0002" },
  );
  await assert.rejects(
    db.query("select read_enterprise_inference_context($1,$2,$3)", [member, org, [file.id]]),
    { code: "42501" },
  );
  const list = (
    await db.query("select access_enterprise_file($1,$2,null,null,'list') value", [owner, org])
  ).rows[0].value;
  assert.equal(list.files.length, 0);
  assert.equal(list.storageBytes, 12);
  await db.query(
    "update organization_members set revoked_at=now() where organization_id=$1 and user_id=$2",
    [org, owner],
  );
  await assert.rejects(access(db, file), { code: "42501" });
  await assert.rejects(listOutputs(db), { code: "42501" });
});
test("Enterprise Work output refuses forged provenance and respects shared storage until cleanup succeeds", async (t) => {
  const { db } = await fixture(t);
  for (const replacement of [
    [0, outsider],
    [3, 2],
    [5, "d".repeat(64)],
  ]) {
    const bad = [...proof];
    bad[replacement[0]] = replacement[1];
    await assert.rejects(reserve(db, bad), { code: "42501" });
  }
  const file = await reserve(db);
  const wrong = [...proof];
  wrong[8] = 13;
  await assert.rejects(reserve(db, wrong), { code: "40001" });
  await db.query(
    "update enterprise_workspace_contracts set plan=jsonb_set(plan,'{entitlements,limits,storageBytes}','12') where organization_id=$1",
    [org],
  );
  const next = [...proof];
  next[6] = "77000000-0000-4000-8000-000000000002";
  await assert.rejects(reserve(db, next), { code: "54000" });
  await publish(db, file);
  await access(db, file, "retire");
  assert.equal((await listOutputs(db))[0].state, "deleting");
  await assert.rejects(access(db, file), { code: "P0002" });
  await assert.rejects(reserve(db, next), { code: "54000" });
  await access(db, file, "deleted");
  assert.deepEqual(await listOutputs(db), []);
  assert.equal((await reserve(db, next)).state, "pending");
});
test("Enterprise Work completion requires ready canonical output bindings and rejects Library references", async (t) => {
  const { db, state } = await fixture(t),
    file = await reserve(db);
  const next = {
    ...state,
    status: "completed",
    revision: 2,
    step: null,
    lease: null,
    outputRefs: [{ kind: "enterpriseFile", id: file.id }],
    event: { kind: "completed", detail: {} },
  };
  const commit = (value) =>
    db.query("select commit_work_execution($1,$2,$3,$4,1,$5,null,1) value", [
      owner,
      runId,
      runnerId,
      sha,
      JSON.stringify(value),
    ]);
  await assert.rejects(commit(next), { code: "42501" });
  await publish(db, file);
  await assert.rejects(commit({ ...next, outputRefs: [{ kind: "library", id: file.id }] }), {
    code: "42501",
  });
  const result = await commit(next);
  assert.equal(result.rows[0].value.state.status, "completed");
  assert.equal((await access(db, file)).id, file.id);
});
test("suspended contracts, unverified provider settlement and stale leases cannot publish bytes", async (t) => {
  const { db } = await fixture(t);
  await db.query("update enterprise_workspace_usage set state='uncertain' where request_id=$1", [
    stepId,
  ]);
  await assert.rejects(reserve(db), { code: "42501" });
  await db.query("update enterprise_workspace_usage set state='settled' where request_id=$1", [
    stepId,
  ]);
  const file = await reserve(db);
  await db.query(
    "update enterprise_workspace_contracts set state='suspended' where organization_id=$1",
    [org],
  );
  await assert.rejects(publish(db, file), { code: "42501" });
  await db.query(
    "update enterprise_workspace_contracts set state='active' where organization_id=$1",
    [org],
  );
  await db.query(
    "update work_execution_runs set state=jsonb_set(state,'{lease,expiresAt}','0') where id=$1",
    [runId],
  );
  await assert.rejects(publish(db, file), { code: "42501" });
});

test("retirement fences new writes and keeps capacity until an in-flight upload is resolved and removed", async (t) => {
  const { db } = await fixture(t),
    file = await reserve(db);
  const first = await claimWrite(db, file);
  assert.equal(first.claimed, true);
  const duplicate = await claimWrite(db, file, "99000000-0000-4000-8000-000000000002");
  assert.deepEqual(duplicate, { claimed: false, attemptId: writeAttempt, state: "inflight" });
  await access(db, file, "retire");
  await assert.rejects(access(db, file, "deleted"), { code: "40001" });
  await assert.rejects(claimWrite(db, file), { code: "40001" });
  assert.equal((await listOutputs(db))[0].state, "deleting");
  await db.query(
    "update enterprise_workspace_contracts set state='suspended' where organization_id=$1",
    [org],
  );
  assert.equal(await finishWrite(db, file), true);
  assert.equal(await finishWrite(db, file), true);
  assert.equal(await finishWrite(db, file, writeAttempt, "rejected"), false);
  assert.equal(
    (
      await db.query(
        "select sum(size_bytes)::int n from enterprise_workspace_files where state<>'deleted'",
      )
    ).rows[0].n,
    12,
  );
  await db.query(
    "update enterprise_workspace_contracts set state='active' where organization_id=$1",
    [org],
  );
  await access(db, file, "deleted");
  assert.deepEqual(await listOutputs(db), []);
});

test("a delayed write receipt cannot resolve a newer admitted attempt", async (t) => {
  const { db } = await fixture(t),
    file = await reserve(db);
  await claimWrite(db, file);
  assert.equal(await finishWrite(db, file, writeAttempt, "rejected"), true);
  const next = "99000000-0000-4000-8000-000000000002";
  assert.equal((await claimWrite(db, file, next)).claimed, true);
  await assert.rejects(finishWrite(db, file), { code: "40001" });
  await access(db, file, "retire");
  await assert.rejects(access(db, file, "deleted"), { code: "40001" });
  await finishWrite(db, file, next);
  await access(db, file, "deleted");
});
