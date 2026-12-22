import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as memory from "../../src/lib/account-memory-summary.mjs";

const compiled = ts.transpileModule(
  readFileSync("src/lib/account-memory-summary.server.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Execute the real persistence module against a shared, explicitly filtered
 * table. Pausing queries exposes races without mocking the functions under test. */
function fixture() {
  const rows = [];
  const epochs = new Map([
    ["owner", 1],
    ["other", 1],
  ]);
  let sequence = 0;
  let beforeQuery = async () => {};
  const insert = (value) => {
    const row = {
      id: `memory-${++sequence}`,
      user_id: "owner",
      chat_id: memory.ACCOUNT_MEMORY_CHAT_ID,
      title: memory.ACCOUNT_MEMORY_TITLE,
      summary: "",
      automatic: false,
      updated_at: new Date(1700000000000 + sequence).toISOString(),
      ...value,
    };
    rows.push(row);
    return row;
  };
  const client = {
    from(table) {
      assert.equal(table, "chat_memories");
      let action = "read",
        values,
        columns,
        maximum,
        single = false,
        signal,
        execution;
      const filters = [];
      const query = {
        select(value) {
          columns = value.split(",");
          return query;
        },
        eq(column, value) {
          filters.push((row) => row[column] === value);
          return query;
        },
        neq(column, value) {
          filters.push((row) => row[column] !== value);
          return query;
        },
        order() {
          return query;
        },
        limit(value) {
          maximum = value;
          return query;
        },
        abortSignal(value) {
          signal = value;
          return query;
        },
        insert(value) {
          action = "insert";
          values = value;
          return query;
        },
        update(value) {
          action = "update";
          values = value;
          return query;
        },
        single() {
          single = true;
          return execute();
        },
        maybeSingle() {
          single = true;
          return execute();
        },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        },
      };
      const execute = () =>
        (execution ??= (async () => {
          signal?.throwIfAborted();
          await beforeQuery({ action, values });
          signal?.throwIfAborted();
          let selected;
          if (action === "insert") {
            if (
              rows.some((row) => row.user_id === values.user_id && row.chat_id === values.chat_id)
            )
              return { data: null, error: { code: "23505" } };
            selected = [insert(values)];
          } else {
            selected = rows.filter((row) => filters.every((filter) => filter(row)));
            if (action === "update") selected.forEach((row) => Object.assign(row, values));
          }
          if (maximum !== undefined) selected = selected.slice(0, maximum);
          const data = selected.map((row) =>
            Object.fromEntries(columns.map((column) => [column, row[column]])),
          );
          return { data: single ? (data[0] ?? null) : data, error: null };
        })());
      return query;
    },
  };
  const modules = {
    "@/lib/account-memory-summary.mjs": memory,
    "@/lib/supabase-loose": { loose: (value) => value },
    "@/lib/chat-summary.server": {
      beginChatMemoryWrite: async (_admin, owner) => epochs.get(owner),
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    AbortSignal,
    Date,
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `Unexpected import ${name}`);
      return modules[name];
    },
  });
  const auth = (userId = "owner", revalidateSession = async () => true) => ({
    userId,
    supabaseUser: client,
    supabaseAdmin: client,
    revalidateSession,
  });
  return {
    ...exports,
    auth,
    rows,
    epochs,
    insert,
    beforeQuery(callback) {
      beforeQuery = callback;
    },
  };
}

test("real summary reads and writes remain owner-scoped, including legacy recovery", async () => {
  const state = fixture();
  const other = state.insert({ user_id: "other", summary: "Other account's private memory" });
  state.insert({ chat_id: "legacy-chat", summary: "I prefer concise answers." });
  const loaded = await state.readAccountMemorySummary(state.auth());
  assert.equal(loaded.text, "I prefer concise answers.");
  assert.equal(loaded.version, null);
  const saved = await state.replaceAccountMemorySummary(
    state.auth(),
    1,
    null,
    "My project is a weather app.",
    new AbortController().signal,
  );
  assert.equal(saved.text, "My project is a weather app.");
  assert.equal(other.summary, "Other account's private memory");
  assert.equal((await state.readAccountMemorySummary(state.auth("other"))).text, other.summary);
  const cleared = await state.replaceAccountMemorySummary(
    state.auth(),
    1,
    saved.version,
    "",
    new AbortController().signal,
  );
  assert.equal(cleared.text, "");
  assert.equal(
    (await state.readAccountMemorySummary(state.auth())).text,
    "",
    "an intentionally empty canonical summary must not resurrect legacy notes",
  );
});

test("simultaneous first saves cannot replace one another", async () => {
  const state = fixture();
  const bothInserts = deferred();
  let arrivals = 0;
  state.beforeQuery(async ({ action }) => {
    if (action !== "insert") return;
    if (++arrivals === 2) bothInserts.resolve();
    await bothInserts.promise;
  });
  const results = await Promise.allSettled(
    ["First draft", "Second draft"].map((text) =>
      state.replaceAccountMemorySummary(state.auth(), 1, null, text, new AbortController().signal),
    ),
  );
  const saved = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(saved.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof state.AccountMemoryConflict);
  assert.equal(state.rows.length, 1);
  assert.equal(state.rows[0].summary, saved[0].value.text);
});

test("concurrent edits from one version commit exactly one replacement", async () => {
  const state = fixture();
  state.insert({ summary: "Original" });
  const base = await state.readAccountMemorySummary(state.auth());
  const bothUpdates = deferred();
  let arrivals = 0;
  state.beforeQuery(async ({ action }) => {
    if (action !== "update") return;
    if (++arrivals === 2) bothUpdates.resolve();
    await bothUpdates.promise;
  });
  const results = await Promise.allSettled(
    ["Device A edit", "Device B edit"].map((text) =>
      state.replaceAccountMemorySummary(
        state.auth(),
        1,
        base.version,
        text,
        new AbortController().signal,
      ),
    ),
  );
  const saved = results.find((result) => result.status === "fulfilled");
  const rejected = results.find((result) => result.status === "rejected");
  assert.ok(saved);
  assert.ok(rejected?.reason instanceof state.AccountMemoryConflict);
  assert.equal(state.rows[0].summary, saved.value.text);
  assert.notEqual(saved.value.version, base.version);
});

test("deletion between admission and update prevents a delayed save from recreating memory", async () => {
  const state = fixture();
  state.insert({ summary: "Original" });
  const base = await state.readAccountMemorySummary(state.auth());
  state.beforeQuery(async ({ action }) => {
    if (action !== "update") return;
    state.rows.splice(0);
    state.epochs.set("owner", 2);
  });
  await assert.rejects(
    state.replaceAccountMemorySummary(
      state.auth(),
      1,
      base.version,
      "Late edit",
      new AbortController().signal,
    ),
    state.AccountMemoryConflict,
  );
  assert.equal(state.rows.length, 0);
});

test("privacy epoch and session changes cannot put personal text in a newly seeded row", async () => {
  const state = fixture();
  state.beforeQuery(async ({ action }) => {
    if (action === "insert") state.epochs.set("owner", 2);
  });
  await assert.rejects(
    state.replaceAccountMemorySummary(
      state.auth(),
      1,
      null,
      "Private fact",
      new AbortController().signal,
    ),
    state.AccountMemoryConflict,
  );
  assert.ok(state.rows.every((row) => row.summary === ""));

  const sessionState = fixture();
  await assert.rejects(
    sessionState.replaceAccountMemorySummary(
      sessionState.auth("owner", async () => false),
      1,
      null,
      "Private fact",
      new AbortController().signal,
    ),
    sessionState.AccountMemoryConflict,
  );
  assert.ok(sessionState.rows.every((row) => row.summary === ""));
});
