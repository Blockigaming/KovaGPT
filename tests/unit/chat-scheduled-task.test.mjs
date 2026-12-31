import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as policy from "../../src/lib/scheduled-task-policy.mjs";
import * as receipts from "../../src/lib/task-created-receipt.mjs";
import { messageActivitiesFromDelta } from "../../src/lib/message-activity-list.mjs";

const request = new Request("https://kovagpt.com/api/chat", { method: "POST" });
const userId = "22222222-2222-4222-8222-222222222222";
const args = {
  title: "Read a chapter",
  prompt: "Remind me to read a chapter.",
  localTime: "2027-03-12T19:30",
  timezone: "America/New_York",
  repeat: "daily",
};
function load(persistScheduledTask, persistChatScheduleEdit) {
  const exports = {};
  const modules = {
    "node:crypto": crypto,
    zod: { z },
    "@/lib/scheduled-task-policy.mjs": policy,
    "@/lib/task-created-receipt.mjs": receipts,
    "@/lib/scheduled-tasks.functions": { persistScheduledTask, persistChatScheduleEdit },
  };
  const source = readFileSync("src/lib/chat-scheduled-task.server.ts", "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, { exports, require: (specifier) => modules[specifier], Error });
  return exports;
}

test("chat task uses shared persistence, retries with the same identity, and emits a verified receipt", async () => {
  const writes = [];
  const { createChatScheduledTask, requestsScheduledTask } = load(
    async (owner, input, original) => {
      assert.equal(owner, userId);
      assert.equal(original, request);
      writes.push(input);
      return {
        id: input.id,
        title: input.payload.title,
        next_run_at: "2027-03-13T00:30:00Z",
        timezone: input.payload.timezone,
        repeat: input.payload.repeat,
      };
    },
  );
  assert.equal(requestsScheduledTask("Could you remind me to read tomorrow at 7:30 PM?"), true);
  assert.equal(requestsScheduledTask("How do I schedule a reminder?"), false);
  assert.equal(requestsScheduledTask("Schedule a meeting with Bob"), false);
  const turn = { request, userId, turnId: "test-turn", args };
  const first = await createChatScheduledTask(turn);
  const replay = await createChatScheduledTask(turn);
  assert.equal(first.status, "created");
  assert.equal(replay.receipt.taskId, first.receipt.taskId);
  assert.equal(writes[0].id, writes[1].id);
  assert.equal(writes[0].mutationId, writes[1].mutationId);
  assert.equal(writes[0].payload.timezone, "America/New_York");
  const [activity] = messageActivitiesFromDelta([], {
    tool: "scheduled_task",
    label: "Scheduled task created",
    status: "done",
    taskReceipt: first.receipt,
  });
  assert.equal(receipts.taskCreationNotice(activity).taskId, first.receipt.taskId);
});

test("invalid schedules never write, and scheduler outages never emit a success receipt", async () => {
  let writes = 0;
  const { createChatScheduledTask } = load(async () => {
    writes++;
    throw new Error("Background execution is not ready. Your task was not started.");
  });
  const turn = { request, userId, turnId: "test-turn", args };
  assert.equal(
    (await createChatScheduledTask({ ...turn, args: { ...args, localTime: "tomorrow" } })).status,
    "not-created",
  );
  assert.equal(writes, 0);
  assert.equal((await createChatScheduledTask(turn)).status, "not-created");
  assert.equal(writes, 1);
});

test("a time clarification keeps the original user request without injecting assistant instructions", () => {
  const { scheduledTaskRequestText } = load(() => assert.fail("classification must not write"));
  const initial = { role: "user", content: "Remind me to read a chapter every day" };
  const question = { role: "assistant", content: "What time should I remind you?" };
  const answer = { role: "user", content: "10:30 am" };
  const combined = scheduledTaskRequestText([initial, question, answer], answer.content);
  assert.match(combined, /read a chapter every day/);
  assert.match(combined, /10:30 am/);
  assert.doesNotMatch(combined, /What time/);
  assert.equal(scheduledTaskRequestText([question, answer], answer.content), null);
});

test("chat preserves requested intervals and explains rejected plan frequencies without a receipt", async () => {
  const { requestsScheduledTask, chatScheduledTaskTool, createChatScheduledTask } = load(
    async () => {
      throw new Error(policy.TASK_FREQUENCY_ERROR);
    },
  );
  const repeatChoices = chatScheduledTaskTool.function.parameters.properties.repeat.anyOf[0].enum;
  for (const [phrase, repeat] of [
    ["every hour", "hourly"],
    ["every 30m", "every_30_minutes"],
    ["every 15 minutes", "every_15_minutes"],
  ]) {
    assert.ok(requestsScheduledTask("Check my notes " + phrase));
    assert.ok(repeatChoices.includes(repeat));
    assert.equal(policy.parseTaskPayload({ ...args, repeat }).repeat, repeat);
    const response = await createChatScheduledTask({
      request,
      userId,
      turnId: "interval",
      args: { ...args, repeat },
    });
    assert.equal(response.status, "not-created");
    assert.equal(response.reason, policy.TASK_FREQUENCY_ERROR);
    assert.equal(response.receipt, undefined);
  }
});

test("chat accepts custom minutes and preserves the local start without rounding", async () => {
  const writes = [];
  const { requestsScheduledTask, createChatScheduledTask } = load(async (_, input) => {
    writes.push(input.payload);
    return { ...input.payload, id: input.id, next_run_at: "2027-03-12T14:17:00Z" };
  });
  assert.ok(requestsScheduledTask("Check my notes every 37 minutes starting at 9:17"));
  const custom = { ...args, localTime: "2027-03-12T09:17", repeat: "minutes_37" };
  assert.equal(
    (await createChatScheduledTask({ request, userId, turnId: "custom", args: custom })).status,
    "created",
  );
  assert.equal(writes[0].localTime, custom.localTime);
  assert.equal(writes[0].timezone, custom.timezone);
  assert.equal(writes[0].repeat, custom.repeat);
  for (const repeat of ["minutes_14", "minutes_", "minutes_030", "minutes_30.5", "minutes_30x"])
    assert.throws(() => policy.parseTaskPayload({ ...custom, repeat }));
  for (const repeat of [...policy.TASK_REPEATS, custom.repeat]) {
    for (let n = 0; n < 60; n++) {
      const localTime = "2027-03-12T09:" + String(n).padStart(2, "0");
      assert.equal(policy.parseTaskPayload({ ...custom, repeat, localTime }).localTime, localTime);
    }
  }
});

function editFixture(rows, reject) {
  const writes = [];
  const admin = {
    from(table) {
      assert.equal(table, "scheduled_tasks");
      const filters = {};
      let limit = Infinity,
        single = false;
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        limit(value) {
          limit = value;
          return this;
        },
        maybeSingle() {
          single = true;
          return this;
        },
        abortSignal() {
          assert.equal(filters.user_id, userId);
          if (!single) assert.equal(limit, 2);
          const matches = rows
            .filter((row) => Object.entries(filters).every(([k, v]) => row[k] === v))
            .slice(0, limit);
          return { data: structuredClone(single ? matches[0] : matches) };
        },
      };
    },
    rpc(name, input) {
      assert.equal(input.p_user_id, userId);
      if (name === "scheduled_task_account_available")
        return { abortSignal: () => ({ data: true }) };
      writes.push(input);
      return {
        abortSignal() {
          if (reject) return { error: reject };
          const row = rows.find((r) => r.id === input.p_task_id);
          const patch = input.p_payload;
          row.schedule_local = patch.localTime ?? row.schedule_local;
          row.repeat = patch.repeat ?? row.repeat;
          row.timezone = patch.timezone ?? row.timezone;
          row.status = "paused";
          row.revision++;
          return { data: { taskId: row.id } };
        },
      };
    },
  };
  const modules = {
    zod: { z },
    "@/lib/scheduled-task-policy.mjs": policy,
    "@/lib/runtime-env.server": { runtimeEnv: () => "test-v1" },
    "@/lib/api-auth.server": {
      requireVerifiedUser: async () => ({ userId, supabaseAdmin: admin }),
    },
    "@/lib/auth-security.mjs": { isCrossSiteMutation: () => false },
    "@/lib/distributed-rate-limit.server": {
      consumeApplicationRateLimit: async () => ({ allowed: true }),
    },
    "@tanstack/react-start": {
      createServerOnlyFn: (fn) => fn,
      createServerFn: () => ({
        middleware() {
          return this;
        },
        validator() {
          return this;
        },
        handler() {
          return this;
        },
      }),
    },
  };
  const exports = {};
  const source = readFileSync("src/lib/scheduled-tasks.functions.ts", "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, {
    exports,
    require: (name) => modules[name] ?? {},
    Error,
    Response,
    AbortSignal,
  });
  const chat = load(() => assert.fail("an edit must not create"), exports.persistChatScheduleEdit);
  return {
    writes,
    chat,
    edit: (text) => chat.editChatScheduledTask({ text, userId, request, turnId: "turn-edit" }),
  };
}

const savedTask = () => ({
  id: crypto.randomUUID(),
  user_id: userId,
  title: "Morning report",
  status: "scheduled",
  trigger_mode: "time",
  revision: 7,
  schedule_local: "2027-03-12T09:17:00",
  timezone: "America/New_York",
  repeat: "minutes_37",
  prompt: "private instructions",
});

test("edit-like requests and follow-ups cannot select creation", () => {
  const { isChatTaskEdit, scheduledTaskRequestText } = load();
  for (const text of [
    "Change my existing report to every 30 minutes starting at 9:17",
    "Edit my scheduled task to run at 9:17",
    "Move my daily report to 9:17",
    "Schedule my existing report for 9:17 instead",
    'Schedule "Morning report" for 9:17',
    "Remind me every 30 minutes at 9:17 instead of 9:00",
  ]) {
    assert.ok(isChatTaskEdit(scheduledTaskRequestText([], text)));
  }
  const answer = "Remind me every 30 minutes at 9:17";
  assert.equal(isChatTaskEdit(answer), false);
  assert.ok(
    isChatTaskEdit(
      scheduledTaskRequestText(
        [
          { role: "user", content: "Change my reminder" },
          { role: "assistant", content: "Which task?" },
          { role: "user", content: answer },
        ],
        answer,
      ),
    ),
  );
});

test("edit resolves the signed-in owner's exact title and only changes requested fields", async () => {
  const row = savedTask();
  const { edit, writes } = editFixture([{ ...savedTask(), user_id: crypto.randomUUID() }, row]);
  const response = await edit('Change "Morning report" to every 30 minutes starting at 9:17');
  assert.equal(response.status, "edited");
  assert.equal(response.paused, true);
  assert.equal(response.receipt, undefined);
  assert.equal(JSON.stringify(response).includes(row.prompt), false);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].p_action, "edit");
  assert.equal(writes[0].p_expected_revision, 7);
  assert.equal(writes[0].p_task_id, row.id);
  assert.deepEqual(
    { ...writes[0].p_payload },
    { repeat: "minutes_30", localTime: "2027-03-12T09:17" },
  );
  assert.equal(response.timezone, row.timezone);
});

test("time and cadence edits preserve the other settings, including all start minutes", async () => {
  const { chat } = editFixture([]);
  for (let m = 0; m < 60; m++) {
    const clock = "09:" + String(m).padStart(2, "0");
    assert.equal(chat.parseChatTaskEdit('Move "Morning report" to ' + clock).clock, clock);
  }
  for (const [text, expected] of [
    ["Move “Morning report” to 11:23 PM", { localTime: "2027-03-12T23:23" }],
    ['Edit "Morning report" to every 67 minutes', { repeat: "minutes_67" }],
    [
      'Change "Morning report" to daily at 00:01 in Asia/Kathmandu',
      { localTime: "2027-03-12T00:01", timezone: "Asia/Kathmandu", repeat: "daily" },
    ],
  ]) {
    const { edit, writes } = editFixture([savedTask()]);
    assert.equal((await edit(text)).status, "edited");
    assert.deepEqual({ ...writes[0].p_payload }, expected);
  }
});

test("ambiguous, missing, ineligible or unsafe targets never write", async () => {
  for (const rows of [
    [],
    [savedTask(), savedTask()],
    [{ ...savedTask(), user_id: crypto.randomUUID() }],
    [{ ...savedTask(), status: "running" }],
    [{ ...savedTask(), trigger_mode: "event" }],
  ]) {
    const { edit, writes } = editFixture(rows);
    assert.equal((await edit('Edit "Morning report" to hourly')).status, "clarify");
    assert.equal(writes.length, 0);
  }
  const { edit, writes } = editFixture([savedTask()]);
  for (const text of [
    "Change it to 9:17",
    'Edit "Morning report" to 25:17',
    'Edit "Morning report" to 09:17 and delete it',
    'Move "Morning report" and "Other" to 09:17',
    'Move "Morning report" to 2027-02-30 09:17',
  ]) {
    assert.notEqual((await edit(text)).status, "edited");
  }
  assert.equal(writes.length, 0);
});

test("revision and plan failures never become successful edits or create receipts", async () => {
  for (const error of [{ code: "40001" }, { message: "task_frequency_not_allowed" }]) {
    const { edit, writes } = editFixture([savedTask()], error);
    const text = 'Edit "Morning report" to every 17 minutes';
    const result = await edit(text);
    assert.equal(result.status, "unconfirmed");
    assert.equal(result.receipt, undefined);
    if (error.message) assert.equal(result.reason, policy.TASK_FREQUENCY_ERROR);
    await edit(text);
    assert.equal(writes.length, 2);
    assert.equal(writes[0].p_mutation_id, writes[1].p_mutation_id);
    assert.ok(writes.every((w) => w.p_action === "edit"));
  }
});

test("an unchanged schedule cannot pause an active task", async () => {
  const { edit, writes } = editFixture([savedTask()]);
  const result = await edit('Edit "Morning report" to every 37 minutes starting at 09:17');
  assert.equal(result.status, "clarify");
  assert.equal(writes.length, 0);
});

test("chat route only offers the selected scheduling capability and shares one edit attempt", () => {
  const route = readFileSync("src/routes/api/chat.ts", "utf8");
  assert.match(
    route,
    /scheduleRequest\s*\? \[editingSchedule \? chatEditTaskTool : chatScheduledTaskTool\]/,
  );
  assert.match(route, /editAttempt \?\?= editChatScheduledTask\(\{[^}]+text: scheduleRequest,/);
  assert.match(
    route,
    /tc.function.name === chatScheduledTaskTool.function.name &&\s*auth &&\s*scheduleRequest &&\s*!editingSchedule/,
  );
});
