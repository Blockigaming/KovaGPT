import { conversationMessageText } from "./conversation-limits.mjs";
import { normalizeVoiceAcknowledgment } from "./voice/acknowledgment-transcript.mjs";
import { normalizeResponseFollowups, STORED_FOLLOWUP_LIMIT } from "./response-followups.mjs";
import {
  normalizeTaskCreatedReceipt,
  normalizeTaskCreationFailureReceipt,
} from "./task-created-receipt.mjs";
import { normalizeMemorySources } from "./memory-sources.mjs";
import { normalizeSourceRetrievedAt } from "./response-source-time.mjs";
import { consumerModel } from "./consumer-model-selection.mjs";

export const CHAT_HISTORY_LIMITS = Object.freeze({
  snapshotBytes: 4 * 1024 * 1024,
  messages: 1000,
  chats: 1000,
  accountBytes: 50 * 1024 * 1024,
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const MODES = new Set([
  "instant",
  "medium",
  "thinking",
  "high",
  "extra_high",
  "pro",
  "max",
  "ultra",
  "kova_5_5",
  "kova_5_4",
  "kova_o3",
]);
const object = (v) => v && typeof v === "object" && !Array.isArray(v);
const text = (v, max) => typeof v === "string" && v.length <= max;
const time = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 8_640_000_000_000_000;
const TERMINAL_ACTIVITY_STATUSES = new Set(["done", "failed", "canceled", "skipped", "partial"]);
const activityNumber = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const COMPOSER_TOOL_IDS = new Set([
  "web_search",
  "image",
  "study",
  "data_analysis",
  "file_analysis",
]);
const RETIRED_COMPOSER_TOOL_IDS = new Set(["deep_research"]);
export function chatHistoryUuid(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw new Error("chat_history_invalid");
  return value.toLowerCase();
}
export function chatHistoryId(value) {
  if (
    !text(value, 200) ||
    !/^[A-Za-z0-9._:-]+$/u.test(value) ||
    ["__proto__", "prototype", "constructor"].includes(value)
  )
    throw new Error("chat_history_invalid");
  return value;
}
export function canonicalChatHistory(value) {
  return JSON.stringify(value, (_, v) =>
    object(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
}

function workflowSkill(value) {
  if (
    !object(value) ||
    Object.keys(value).some((key) => !["installationId", "versionId", "name"].includes(key)) ||
    !text(value.name, 120) ||
    !value.name.trim()
  )
    throw new Error("chat_history_invalid");
  return {
    installationId: chatHistoryUuid(value.installationId),
    versionId: chatHistoryUuid(value.versionId),
    name: value.name.trim(),
  };
}
function attachment(value) {
  if (!object(value)) throw new Error("chat_history_invalid");
  if (
    value.kind === "image" &&
    text(value.dataUrl, CHAT_HISTORY_LIMITS.snapshotBytes) &&
    /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]*={0,2}$/u.test(value.dataUrl)
  )
    return { kind: "image", dataUrl: value.dataUrl };
  if (["text_file", "library_file"].includes(value.kind) && text(value.name, 500)) {
    const result = { kind: value.kind, name: value.name };
    if (value.kind === "text_file") {
      if (!text(value.content, 262144)) throw new Error("chat_history_invalid");
      result.content = value.content;
      if (value.pasted === true) result.pasted = true;
    } else {
      result.libraryItemId = chatHistoryUuid(value.libraryItemId);
      if (value.libraryContentGeneration !== undefined)
        result.libraryContentGeneration = chatHistoryUuid(value.libraryContentGeneration);
    }
    if (value.fileType != null) {
      if (!text(value.fileType, 100)) throw new Error("chat_history_invalid");
      result.fileType = value.fileType;
    }
    if (value.size != null) {
      if (!Number.isSafeInteger(value.size) || value.size < 0)
        throw new Error("chat_history_invalid");
      result.size = value.size;
    }
    if (value.sourceProject != null) {
      if (!text(value.sourceProject, 500)) throw new Error("chat_history_invalid");
      result.sourceProject = value.sourceProject;
    }
    return result;
  }
  throw new Error("chat_history_invalid");
}

function responseSource(value, index) {
  if (!object(value) || !text(value.url, 2048)) throw new Error("chat_history_invalid");
  let url;
  try {
    url = new URL(value.url);
  } catch {
    throw new Error("chat_history_invalid");
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname)
    throw new Error("chat_history_invalid");
  url.username = "";
  url.password = "";
  url.hash = "";
  if (url.toString().length > 2048) throw new Error("chat_history_invalid");
  const clean = (candidate, max) =>
    text(candidate, max) ? candidate.replace(/\p{Cc}/gu, " ").trim() : "";
  const title = clean(value.title, 180) || url.hostname;
  const domain = url.hostname.replace(/^www\./u, "").slice(0, 120);
  const id = clean(value.id, 80);
  const snippet = clean(value.snippet, 500);
  const publishedAt = clean(value.publishedAt, 80);
  const retrievedAt = normalizeSourceRetrievedAt(value.retrievedAt);
  return {
    id: id || `src-${index + 1}`,
    title,
    url: url.toString(),
    domain,
    ...(snippet ? { snippet } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(retrievedAt ? { retrievedAt } : {}),
  };
}

/** Canonical durable fields only. Temporary chats never enter the cloud outbox. */
export function normalizeChatHistory(value, ownerId) {
  if (
    !object(value) ||
    value.temporary === true ||
    !text(value.title, 500) ||
    !MODES.has(value.mode) ||
    !time(value.createdAt) ||
    !time(value.updatedAt) ||
    !Array.isArray(value.messages) ||
    value.messages.length > CHAT_HISTORY_LIMITS.messages
  )
    throw new Error("chat_history_invalid");
  const seen = new Set();
  if (value.hostedModel !== undefined && !consumerModel(value.hostedModel))
    throw new Error("chat_history_invalid");
  const result = {
    id: chatHistoryId(value.id),
    title: value.title,
    mode: value.mode === "pro" ? "max" : value.mode,
    ...(value.hostedModel !== undefined ? { hostedModel: value.hostedModel } : {}),
    ...(value.recommendedModelSelection === true ? { recommendedModelSelection: true } : {}),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    messages: value.messages.map((message) => {
      if (
        !object(message) ||
        (!text(message.content, 300000) &&
          (!text(message.content, CHAT_HISTORY_LIMITS.snapshotBytes) ||
            !text(conversationMessageText(message), 300000))) ||
        !["user", "assistant"].includes(message.role)
      )
        throw new Error("chat_history_invalid");
      const id = chatHistoryId(message.id);
      if (seen.has(id)) throw new Error("chat_history_invalid");
      seen.add(id);
      const item = { id, role: message.role, content: message.content };
      if (message.createdAt !== undefined) {
        if (!time(message.createdAt)) throw new Error("chat_history_invalid");
        item.createdAt = message.createdAt;
      }
      if (message.workedMs !== undefined) {
        if (message.role !== "assistant" || !time(message.workedMs))
          throw new Error("chat_history_invalid");
        item.workedMs = message.workedMs;
      }
      if (message.voiceModelReceipt !== undefined) {
        if (
          message.role !== "assistant" ||
          typeof message.voiceModelReceipt !== "string" ||
          !/^[A-Za-z0-9_-]{1,1800}\.[A-Za-z0-9_-]{43}$/u.test(message.voiceModelReceipt)
        )
          throw new Error("chat_history_invalid");
        item.voiceModelReceipt = message.voiceModelReceipt;
      }
      const spoken =
        message.role === "assistant"
          ? normalizeVoiceAcknowledgment(message.voiceAcknowledgment)
          : undefined;
      if (spoken) item.voiceAcknowledgment = spoken;
      const followups =
        message.role === "assistant"
          ? normalizeResponseFollowups(message.followups, STORED_FOLLOWUP_LIMIT)
          : [];
      if (followups.length) item.followups = followups;
      if (message.attachments !== undefined) {
        if (!Array.isArray(message.attachments) || message.attachments.length > 20)
          throw new Error("chat_history_invalid");
        item.attachments = message.attachments.map(attachment);
      }
      const sources = normalizeMemorySources(message.memorySources, ownerId);
      if (sources && message.role === "assistant") item.memorySources = sources;
      if (message.sources !== undefined) {
        if (
          message.role !== "assistant" ||
          !Array.isArray(message.sources) ||
          message.sources.length > 12
        )
          throw new Error("chat_history_invalid");
        item.sources = message.sources.map(responseSource);
      }
      if (message.generationStatus !== undefined) {
        if (
          message.role !== "assistant" ||
          !["stopped", "failed"].includes(message.generationStatus)
        )
          throw new Error("chat_history_invalid");
        item.generationStatus = message.generationStatus;
      }
      if (message.requestedTool !== undefined) {
        if (
          message.role !== "assistant" ||
          (!COMPOSER_TOOL_IDS.has(message.requestedTool) &&
            !RETIRED_COMPOSER_TOOL_IDS.has(message.requestedTool))
        )
          throw new Error("chat_history_invalid");
        if (COMPOSER_TOOL_IDS.has(message.requestedTool))
          item.requestedTool = message.requestedTool;
      }
      // Running request state is never durable completion evidence. Terminal activity and
      if (Array.isArray(message.activities))
        item.activities = message.activities
          .filter(
            (v) =>
              object(v) &&
              TERMINAL_ACTIVITY_STATUSES.has(v.status) &&
              text(v.tool, 100) &&
              text(v.label, 200),
          )
          .slice(0, 30)
          .map(({ tool, label, status, taskReceipt, taskFailure, ...extra }) => {
            const receipt =
              tool === "scheduled_task" && status === "done"
                ? normalizeTaskCreatedReceipt(taskReceipt)
                : null;
            const failure =
              tool === "scheduled_task" && status === "failed"
                ? normalizeTaskCreationFailureReceipt(taskFailure)
                : null;
            return {
              tool,
              label,
              status,
              ...(text(extra.activityId, 160) ? { activityId: extra.activityId } : {}),
              ...(text(extra.detail, 200) ? { detail: extra.detail } : {}),
              ...(activityNumber(extra.count, 1e9) ? { count: extra.count } : {}),
              ...(activityNumber(extra.total, 1e9) ? { total: extra.total } : {}),
              ...(text(extra.parentId, 160) ? { parentId: extra.parentId } : {}),
              ...(activityNumber(extra.durationMs, 864e5) ? { durationMs: extra.durationMs } : {}),
              ...(activityNumber(extra.at, 1e7) ? { at: extra.at } : {}),
              ...(receipt ? { taskReceipt: receipt } : {}),
              ...(failure ? { taskFailure: failure } : {}),
            };
          });
      if (Array.isArray(message.pendingConfirms))
        item.pendingConfirms = message.pendingConfirms
          .filter(
            (v) =>
              object(v) &&
              UUID.test(v.actionId ?? "") &&
              text(v.tool, 100) &&
              text(v.summary, 1000) &&
              ["pending", "confirmed", "cancelled", "failed", "uncertain"].includes(v.status),
          )
          .slice(0, 20)
          .map((v) => ({
            actionId: v.actionId,
            tool: v.tool,
            summary: v.summary,
            status: v.status,
            argsPreview: object(v.argsPreview) ? v.argsPreview : {},
            ...(text(v.resultText, 12000) ? { resultText: v.resultText } : {}),
          }));
      return item;
    }),
  };
  if (value.kova !== undefined) {
    if (
      !object(value.kova) ||
      Object.keys(value.kova).some((k) => !["id", "versionId"].includes(k))
    )
      throw new Error("chat_history_invalid");
    result.kova = {
      id: chatHistoryUuid(value.kova.id),
      ...(value.kova.versionId !== undefined
        ? { versionId: chatHistoryUuid(value.kova.versionId) }
        : {}),
    };
  }
  if (value.skill !== undefined) result.skill = workflowSkill(value.skill);
  if (value.pinned === true) result.pinned = true;
  if (time(value.pinnedAt)) result.pinnedAt = value.pinnedAt;
  if (value.memoryStartIndex !== undefined) {
    if (
      !Number.isSafeInteger(value.memoryStartIndex) ||
      value.memoryStartIndex < 0 ||
      value.memoryStartIndex > value.messages.length
    )
      throw new Error("chat_history_invalid");
    result.memoryStartIndex = value.memoryStartIndex;
  }
  if (value.branchRootId !== undefined) result.branchRootId = chatHistoryId(value.branchRootId);
  if (value.branchOrigin !== undefined) {
    if (!object(value.branchOrigin) || !text(value.branchOrigin.title, 500))
      throw new Error("chat_history_invalid");
    result.branchOrigin = {
      conversationId: chatHistoryId(value.branchOrigin.conversationId),
      messageId: chatHistoryId(value.branchOrigin.messageId),
      title: value.branchOrigin.title,
    };
  }
  if (
    new TextEncoder().encode(JSON.stringify(result)).byteLength > CHAT_HISTORY_LIMITS.snapshotBytes
  )
    throw new Error("chat_history_too_large");
  return result;
}
