import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { responsesStreamToChatStream } from "../../src/lib/ai/responses-compat.server.mjs";
import { webResearchPlan } from "../../src/lib/ai/search-policy.mjs";

const chatRoute = readFileSync("src/routes/api/chat.ts", "utf8");
const homeChat = readFileSync("src/routes/index.tsx", "utf8");
const projectChat = readFileSync("src/routes/projects.$projectId.chat.$chatId.tsx", "utf8");
const responsesCompat = readFileSync("src/lib/ai/responses-compat.server.mjs", "utf8");
const accounting = readFileSync("src/lib/ai/accounting.server.ts", "utf8");
const providerBounds = readFileSync("src/lib/provider-response.server.mjs", "utf8");

test("chat route bounds mandatory authorization and usage stages", () => {
  assert.match(chatRoute, /createChatPreflightRunner\(\{/u);
  for (const stage of [
    "request_body",
    "session",
    "guest_rate_limit",
    "ban_check",
    "plan_entitlement",
    "chat_feature",
    "chat_quota",
    "upload_feature",
    "upload_quota",
    "usage_authorization",
  ]) {
    assert.match(chatRoute, new RegExp(`preflight\\.run\\("${stage}"`, "u"));
  }
  assert.match(chatRoute, /finally \{\s*preflight\.close\(\)/u);
  assert.match(chatRoute, /e instanceof ChatPreflightError/u);
  assert.match(chatRoute, /\.\.\.e\.toEnvelope\(\)/u);
  assert.match(chatRoute, /e\.retryable \? \{ "Retry-After": "5" \} : \{\}/u);
});

test("optional chat enrichment stages fail open behind explicit short bounds", () => {
  for (const stage of [
    "owner_lookup",
    "lockdown",
    "library_attachment",
    "memory_context",
    "project_membership",
    "project_context",
    "project_memory",
    "project_retrieval",
    "chat_workspace",
    "connector_tools",
  ]) {
    const stageMatch = new RegExp(`preflight\\.run\\(\\s*"${stage}"`, "u").exec(chatRoute);
    assert.ok(stageMatch, `${stage} must be bounded`);
    const stageAt = stageMatch.index;
    const nextStageAt = chatRoute.indexOf("preflight.run(", stageAt + stageMatch[0].length);
    const stageCall = chatRoute.slice(stageAt, nextStageAt === -1 ? chatRoute.length : nextStageAt);
    assert.match(stageCall, /\{ required: false(?:, timeoutMs: [\d_]+)? \}/u);
  }
  assert.match(chatRoute, /\[chat\] preflight stage/u);
});

test("explicit search requires a completed bounded search instead of an ordinary reply", () => {
  assert.match(
    chatRoute,
    /preflight\.run\("web_search", search, \{\s*required: true,\s*timeoutMs: 20_000,\s*\}\)/u,
  );
  assert.match(
    chatRoute,
    /if \(explicitWebSearch && result\?\.status !== "ok"\)\s*return Response\.json\(/u,
  );
  assert.match(chatRoute, /code: "web_search_unavailable",\s*\},\s*\{ status: 503,/u);
});

test("automatic research uses the authorized effort and bounded deadlines", () => {
  assert.match(chatRoute, /const researchPlan = webResearchPlan\(m\.id, lastText\);/u);
  assert.match(chatRoute, /researchMode: m\.id,/u);
  assert.match(chatRoute, /timeoutMs: explicitWebSearch \? 20_000 : researchPlan\.timeoutMs,/u);
  assert.match(
    chatRoute,
    /preflight\.run\("web_search", search, \{\s*required: false,\s*timeoutMs: researchPlan\.timeoutMs,\s*\}\)/u,
  );
  assert.match(chatRoute, /Live web research was attempted but returned no usable sources/u);
  const modes = ["instant", "thinking", "high", "extra_high", "max", "ultra"];
  const deadlines = modes.map((mode) => webResearchPlan(mode, "GTA 6").timeoutMs);
  assert.deepEqual(deadlines, [8_000, 10_000, 12_000, 14_000, 17_000, 18_000]);
  assert.ok(deadlines.every((deadline) => deadline < 20_000));
  assert.equal(webResearchPlan("unknown", "GTA 6").timeoutMs, 8_000);
});

test("inline chat attachments consume upload quota but not durable storage quota", () => {
  const uploadQuota = readFileSync("src/lib/upload-quota.server.mjs", "utf8");
  assert.match(
    chatRoute,
    /preflight\.run\("upload_quota", \(signal\) =>\s*reserveUploads\(\s*auth,\s*uploadedAttachments,\s*DAILY_UPLOAD_LIMIT_BY_TIER\[callerTier\],\s*signal,/u,
  );
  assert.match(chatRoute, /if \(!uploadAllowed\) return dailyFeatureLimit\("uploads"\);/u);
  assert.match(
    readFileSync("src/lib/api-auth.server.ts", "utf8"),
    /export function dailyFeatureLimit\([\s\S]{0,900}status: 429/u,
  );
  assert.match(
    uploadQuota,
    /rpc\("try_reserve_daily_uploads", \{\s*_user_id: caller\.userId,\s*_fingerprints: fingerprints,\s*_limit: limit,/u,
  );
  assert.match(uploadQuota, /query\.abortSignal\(signal\)/u);
  assert.match(uploadQuota, /if \(error \|\| typeof data !== "boolean"\) throw/u);
  assert.doesNotMatch(chatRoute, /enforceStorage/u);
  assert.doesNotMatch(chatRoute, /STORAGE_LIMITS_BYTES/u);
  assert.doesNotMatch(uploadQuota, /enforceStorage|STORAGE_LIMITS_BYTES/u);
});

test("main chat preserves the plan-limit dialog for authoritative 429 responses", () => {
  assert.match(
    homeChat,
    /const quotaRejected =\s*err\.status === 429 && err\.category === "quota_exceeded"/u,
  );
  const quotaRecovery = homeChat.slice(
    homeChat.indexOf("if (quotaRejected && isCurrentRetryScope())"),
    homeChat.indexOf("const isNetwork ="),
  );
  assert.match(quotaRecovery, /setLimitDialog\(\{ open: true, kind, message: raw \}\)/u);
});

test("manual stop preserves a truthful retryable assistant turn", () => {
  const message = readFileSync("src/components/ChatMessage.tsx", "utf8");
  const store = readFileSync("src/lib/chat-store.ts", "utf8");
  assert.match(homeChat, /abort\(new DOMException\(USER_STOP_REASON, "AbortError"\)\)/u);
  assert.match(
    homeChat,
    /const stop = useCallback\(\(\) => \{[\s\S]{0,400}target\?\.flushPendingContent\(\);[\s\S]{0,200}retryGenerationRef\.current \+= 1;[\s\S]{0,200}target\?\.controller\.abort/u,
  );
  const stop = homeChat.slice(
    homeChat.indexOf("const stop = useCallback"),
    homeChat.indexOf("stopComposerVoiceRequestRef.current = stop"),
  );
  assert.match(
    stop,
    /setIsStreaming\(false\);\s*if \(!composerDraftRef\.current\.text && !composerDraftRef\.current\.attachments\.length\)\s*setSelectedTool\(null\);/u,
  );
  assert.match(homeChat, /conversation\.id !== target\.conversationId/u);
  assert.match(
    homeChat,
    /markAssistantStopped\(conversation\.messages, target\.assistantMessageId\)/u,
  );
  assert.match(homeChat, /!assembledReply\.trim\(\) && !stoppedByUser/u);
  assert.match(store, /generationStatus\?: "stopped" \| "failed"/u);
  assert.match(store, /pendingImage: _pendingImage/u);
  assert.match(message, />Response stopped</u);
  assert.match(message, /aria-label="Retry stopped response"/u);
  assert.match(
    message,
    /onRetry && message\.generationStatus !== "stopped"\s*\? \[\s*\{\s*label: retryActionLabel,[\s\S]{0,180}onRetry\(\)/u,
  );
  assert.match(
    message,
    /<DropdownMenuItem onSelect=\{\(\) => onRetry\?\.\(\)\} disabled=\{!onRetry\}>[\s\S]{0,100}Try again/u,
  );
  assert.match(message, /message\.generationStatus \? "Retry response" : "Regenerate response"/u);
  assert.match(homeChat, /generationStatus: "failed"/u);
});

test("all chat clients share strict terminal SSE consumption", () => {
  for (const source of [homeChat, projectChat]) {
    assert.match(source, /consumeChatSse\(/u);
    assert.match(source, /chatResponseError\(/u);
    assert.doesNotMatch(source, /buffer = line \+ "\\n" \+ buffer/u);
    assert.doesNotMatch(source, /JSON\.parse\(data\)/u);
  }
});

test("Responses translation rejects malformed provider JSON", { timeout: 1000 }, async () => {
  assert.match(responsesCompat, /invalid_provider_sse_json/u);
  assert.doesNotMatch(responsesCompat, /catch \{\s*continue;\s*\}/u);
  let cancellationReason;
  const upstream = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: {invalid}\n\n"));
      },
      cancel(reason) {
        cancellationReason = reason;
        return new Promise(() => {});
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
  await assert.rejects(responsesStreamToChatStream(upstream).text(), {
    code: "invalid_provider_sse_json",
  });
  assert.equal(cancellationReason, "provider_sse_rejected");
});

test("usage authorization receives cancellation and provider errors retain typed metadata", () => {
  assert.match(accounting, /periodQuery\.abortSignal\(signal\)/u);
  assert.match(accounting, /acquisitionQuery\.abortSignal\(input\.signal\)/u);
  assert.match(chatRoute, /readChatRequest\(request, CHAT_BODY_LIMIT_BYTES, signal\)/u);
  assert.match(chatRoute, /enforceQuota\([\s\S]{0,160}signal/u);
  assert.match(accounting, /input\.signal/u);
  assert.match(chatRoute, /providerError\.toSafeResponse\(\)/u);
  assert.match(chatRoute, /kind: "error"/u);
  assert.match(chatRoute, /retryable: providerError\.retryable/u);
  assert.match(providerBounds, /isTransportInterruption\(error\)/u);
});
