import { createHash } from "node:crypto";
import { z } from "zod";
import {
  parseTaskPayload,
  TASK_REPEATS,
  TASK_FREQUENCY_ERROR,
} from "@/lib/scheduled-task-policy.mjs";
import { persistScheduledTask, persistChatScheduleEdit } from "@/lib/scheduled-tasks.functions";
import { taskCreatedReceiptFromResult } from "@/lib/task-created-receipt.mjs";

const politePrefix = /^(?:(?:please|hey kova[,!]?|can you|could you|would you|i want you to)\s+)*/i;
const scheduleCommand =
  /^(?:remind me\b|(?:set(?: up)?|create|add|make)\s+(?:(?:a|an|my|new)\s+)*(?:scheduled task|recurring (?:task|reminder)|reminder|automation)\b|schedule\s+(?!(?:a|my|the)\s+(?:call|meeting|appointment)\b))/i;
const recurringCommand =
  /^(?:every\s+[^\n]{1,80}?(?:,\s*|\s+)(?:remind me|send me|give me|check|tell me)\b|(?:check|tell me|give me|send me|notify me|summarize|research)\b[^\n]{0,1000}\bevery\s+(?:hour|[1-9]\d{0,8}\s*(?:m|mins?|minutes?|hours?)|day|morning|evening|night|week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b)/i;

export function requestsScheduledTask(text: string) {
  const command = text.trim().replace(politePrefix, "");
  return (
    scheduleCommand.test(command) ||
    recurringCommand.test(command) ||
    (isChatTaskEdit(command) &&
      /\b(?:task|reminder|schedule|automation|report|every|daily|weekly|hourly|monthly)\b|\d{1,2}:\d{2}/i.test(
        command,
      ))
  );
}

export function scheduledTaskRequestText(
  messages: readonly { role: string; content?: string | null }[],
  lastText: string,
) {
  const [initial, question, answer] = messages.slice(-3);
  if (requestsScheduledTask(lastText)) {
    if (
      initial?.role === "user" &&
      initial.content &&
      requestsScheduledTask(initial.content) &&
      isChatTaskEdit(initial.content) &&
      question?.role === "assistant" &&
      /\b(?:which task|exact title|what time|which reminder|which schedule)\b/i.test(
        question.content ?? "",
      ) &&
      !isChatTaskEdit(lastText)
    )
      return "Edit scheduled task";
    return lastText;
  }
  if (
    initial?.role !== "user" ||
    !initial.content ||
    !requestsScheduledTask(initial.content) ||
    question?.role !== "assistant" ||
    !/\b(?:what time|what date|which day|which time zone|when should|when would)\b[^?]{0,140}\?/i.test(
      question.content ?? "",
    ) ||
    answer?.role !== "user" ||
    !lastText ||
    lastText.length > 140 ||
    !/\b(?:[0-9]{1,4}|\d{1,2}(?:am|pm)|tomorrow|today|morning|evening|noon|midnight|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i.test(
      lastText,
    )
  )
    return null;
  if (isChatTaskEdit(initial.content) || isChatTaskEdit(lastText)) return "Edit scheduled task";
  return `Original request: ${initial.content}\nSchedule clarification: ${lastText}`;
}

export const chatScheduledTaskTool = {
  type: "function" as const,
  function: {
    name: "create_scheduled_task",
    description:
      "Create one private, time-based task for the current user. Its output will appear in Scheduled Tasks. Use only for requests to run later. Ask a question if the task, date or time is missing. Do not use for calendar events, external delivery, or connected-account actions.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        title: { type: "string", maxLength: 200 },
        prompt: { type: "string", maxLength: 4000 },
        localTime: {
          type: "string",
          description: "First future run in local time, YYYY-MM-DDTHH:mm, without an offset.",
        },
        timezone: {
          type: "string",
          description: "IANA time zone requested by the user or supplied by the app.",
        },
        repeat: {
          anyOf: [
            { type: "string", enum: [...TASK_REPEATS] },
            { type: "string", pattern: "^minutes_[1-9][0-9]{0,8}$" },
          ],
        },
      },
      required: ["title", "prompt", "localTime", "timezone", "repeat"],
    },
  },
};

export const chatScheduleInstructions =
  "The latest user text requests a future task. Use create_scheduled_task for one clearly authorized, private task or reminder when the instructions, local date and time, time zone, and cadence are known. Ask a brief question for missing details. Do not assume a time of day. A named weekday recurring schedule is weekly. Use hourly on any plan, every_30_minutes on Plus or Pro, and every_15_minutes on Pro. For other whole-minute intervals use minutes_N, e.g. minutes_37. Minimums are Free 60, Plus 30, Pro 15 minutes. Keep the exact first local minute, never round to a clock boundary. A faster schedule uses more account allowance. Never change the requested interval without asking. Scheduled output appears inside KovaGPT. If the user needs external delivery or an unavailable cadence, explain the available options. Never say a task was created unless the tool returns status created.";

const scheduleArgs = z
  .object({
    title: z.string(),
    prompt: z.string(),
    localTime: z.string(),
    timezone: z.string(),
    repeat: z.union([z.enum([...TASK_REPEATS]), z.string().regex(/^minutes_[1-9][0-9]{0,8}$/)]),
  })
  .strict();

function taskIdForTurn(userId: string, turnId: string) {
  const hex = createHash("sha256")
    .update(JSON.stringify(["chat-scheduled-task", userId, turnId]))
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function createChatScheduledTask(input: {
  request: Request;
  userId: string;
  turnId: string;
  args: unknown;
}) {
  const parsed = scheduleArgs.safeParse(input.args);
  if (!parsed.success)
    return {
      status: "not-created" as const,
      reason: "The task needs a title, instructions, and a valid date and time.",
    };
  let payload;
  try {
    payload = parseTaskPayload(parsed.data);
  } catch {
    return {
      status: "not-created" as const,
      reason: "Check the requested date, time, and time zone.",
    };
  }
  try {
    input.request.signal.throwIfAborted();
    const id = taskIdForTurn(input.userId, input.turnId);
    const task = await persistScheduledTask(
      input.userId,
      { id, mutationId: id, payload },
      input.request,
    );
    const receipt = taskCreatedReceiptFromResult(task);
    if (receipt)
      return {
        status: "created" as const,
        receipt,
        title: task.title,
        nextRun: task.next_run_at,
        timezone: task.timezone,
        repeat: task.repeat,
      };
  } catch (error) {
    if (error instanceof Error && error.message === TASK_FREQUENCY_ERROR)
      return { status: "not-created" as const, reason: TASK_FREQUENCY_ERROR };
    if (
      error instanceof Error &&
      error.message === "Background execution is not ready. Your task was not started."
    )
      return {
        status: "not-created" as const,
        reason: "The background scheduler is unavailable. Try again when execution is available.",
      };
  }
  return {
    status: "unconfirmed" as const,
    reason: "Open Scheduled Tasks to check the result before trying again.",
  };
}

// Select the capability before the model plans a call. Editing must never give
// the model a creation tool, even when the user's target cannot be resolved.
export function isChatTaskEdit(text: string) {
  const command = text.trim().replace(politePrefix, "");
  return (
    /^schedule\s+(?:(?:my|the|that|this|it)\b|["“])/i.test(command) ||
    /^(?:edit|change|update|move|reschedule|adjust|modify|shift|rename|switch|postpone|delay|push back)\b/i.test(
      command,
    ) ||
    /\b(?:instead|existing|reschedule|same task|same reminder|previously scheduled|already scheduled|rather than|change my|update my|edit my)\b/i.test(
      command,
    )
  );
}

export const chatEditInstructions =
  'This is an edit, never a new task. Call edit_scheduled_task only for a direct instruction to change one saved schedule. The server uses the original user text. If unclear, ask for the exact title and change in one message, for example Edit "Morning report" to every 30 minutes starting at 09:17. Use a 24-hour clock or AM/PM. Never infer a target from prior messages. Only report success for status edited. Explain that the task is paused and must be reviewed and resumed in Scheduled Tasks. For clarification or failure relay the reason.';

export const chatEditTaskTool = {
  type: "function" as const,
  function: {
    name: "edit_scheduled_task",
    description:
      "Apply the user's explicit timing change to one uniquely titled private scheduled task. Never create, resume or delete.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
      required: [] as string[],
    },
  },
};

const clarifyEdit = {
  status: "clarify" as const,
  reason:
    'Which task and new schedule should I use? Send the exact title and change together, for example Edit "Morning report" to every 30 minutes starting at 09:17. If titles repeat, use Scheduled Tasks to select the right one.',
};

// Only the current user message can supply the target and patch. Never accept
// generated IDs, revisions, prompts, account IDs or default schedule fields.
export function parseChatTaskEdit(text: string) {
  const command = text
    .trim()
    .replace(politePrefix, "")
    .replace(/[.!?]$/, "");
  const match =
    /^(?:edit|change|update|move|reschedule|adjust|modify|shift|switch)\s+(?:(?:my|the|existing|scheduled|task|reminder)\s+)*["“]([^"“”\n]{1,200})["”]\s+(?:to\s+|for\s+)?(?:run\s+)?(.+)$/i.exec(
      command,
    );
  if (!match || !match[1].trim()) return null;
  const title = match[1].trim();
  let rest = match[2].replace(/\s+instead$/i, "").trim();
  const zone = /\s+in\s+(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/i.exec(rest);
  if (zone) rest = rest.slice(0, zone.index);
  const cadence =
    /^(?:(every\s+([1-9]\d{0,8})\s*(?:minutes?|mins?|m)|hourly|every hour|daily|every day|weekly|every week|monthly|every month))(?=\s|$)/i.exec(
      rest,
    );
  const patch: Record<string, string> = {};
  if (zone) patch.timezone = zone[1];
  if (cadence) {
    const label = cadence[1].toLowerCase();
    patch.repeat = cadence[2]
      ? "minutes_" + cadence[2]
      : label.includes("hour")
        ? "hourly"
        : label.includes("week")
          ? "weekly"
          : label.includes("month")
            ? "monthly"
            : "daily";
    rest = rest.slice(cadence[0].length).trim();
  }
  let clock: string | undefined;
  if (rest) {
    const time =
      /^(?:(?:starting |start )?at\s+|starting\s+)?(?:(\d{4}-\d\d-\d\d)[T ](?:at )?)?(\d{1,2}):([0-5]\d)\s*(am|pm)?$/i.exec(
        rest,
      );
    if (!time) return null;
    const hour = Number(time[2]);
    if (time[4] ? hour < 1 || hour > 12 : hour > 23) return null;
    const h = time[4] ? (hour % 12) + (time[4].toLowerCase() === "pm" ? 12 : 0) : hour;
    clock = String(h).padStart(2, "0") + ":" + time[3];
    if (time[1]) patch.localTime = time[1] + "T" + clock;
  }
  if (!clock && !patch.repeat && !patch.timezone) return null;
  return { title, patch, clock };
}

export async function editChatScheduledTask(input: {
  request: Request;
  userId: string;
  turnId: string;
  text: string;
}) {
  const edit = parseChatTaskEdit(input.text);
  if (!edit) return clarifyEdit;
  try {
    input.request.signal.throwIfAborted();
    const saved = await persistChatScheduleEdit(
      input.userId,
      {
        ...edit,
        mutationId: taskIdForTurn(input.userId, input.turnId),
      },
      input.request,
    );
    if (!saved) return clarifyEdit;
    return {
      status: "edited" as const,
      paused: true,
      repeat: saved.repeat,
      timezone: saved.timezone,
      localTime: saved.schedule_local,
    };
  } catch (error) {
    return {
      status: "unconfirmed" as const,
      reason:
        error instanceof Error && error.message === TASK_FREQUENCY_ERROR
          ? TASK_FREQUENCY_ERROR
          : "I couldn't confirm the edit. Check the task and its current settings in Scheduled Tasks before trying again.",
    };
  }
}
