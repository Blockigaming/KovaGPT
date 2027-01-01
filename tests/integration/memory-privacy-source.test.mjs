import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8");
const memoryPayload = read("src/lib/chat-summary-snapshot.mjs");

test("automatic memory defaults retain browser opt-outs and per-request privacy checks on every plan", () => {
  const settings = read("src/components/SettingsDialog.tsx");
  const page = read("src/routes/index.tsx");
  const chatApi = read("src/routes/api/chat.ts");
  const parser = read("src/lib/endpoint-reliability.mjs");

  const settingsModel = read("src/lib/settings-types.ts");
  assert.match(settingsModel, /rememberAcross: true/);
  assert.match(settingsModel, /automaticMemory: true/);
  assert.match(settings, /from "@\/lib\/settings-types"/);
  assert.match(page, /setSettingsPrincipal\(storagePrincipal\)/);
  assert.match(page, /if \(!settingsReady\) return;[\s\S]{0,120}blockMemoryWrites/);
  assert.match(page, /!settings\.rememberAcross[\s\S]{0,220}!active \|\| active\.temporary/);
  assert.match(memoryPayload, /memoryEnabled: true,[\s\S]{0,40}temporary: false/);
  assert.match(page, /scheduleMemoryWrites\(active, userKey, controller\.signal,/);
  assert.match(memoryPayload, /enqueueMemoryWrite\(\{/);
  assert.match(
    chatApi,
    /auth &&[\s\S]*?personalContext\?\.rememberAcross === true[\s\S]*?usesExistingContext/,
  );
  assert.doesNotMatch(chatApi, /rememberAcross !== false/);
  assert.match(parser, /body\.memoryEnabled !== true/);
  assert.match(parser, /body\.temporary !== false/);
});

test("Temporary Chat enforces clean or personalized context without new memory", () => {
  const page = read("src/routes/index.tsx");
  const chatApi = read("src/routes/api/chat.ts");
  const dialog = read("src/components/TemporaryChatStartDialog.tsx");
  const chatStore = read("src/lib/chat-store.ts");
  const requestStart = page.indexOf('authFetch("/api/chat"');
  const requestEnd = page.indexOf("signal: controller.signal", requestStart);
  assert.ok(requestStart >= 0 && requestEnd > requestStart);
  const chatRequest = page.slice(requestStart, requestEnd);
  const toolGateStart = chatApi.indexOf("const googleContext");
  const toolGateEnd = chatApi.indexOf("let enableTools", toolGateStart);
  assert.ok(toolGateStart >= 0 && toolGateEnd > toolGateStart);
  const toolGate = chatApi.slice(toolGateStart, toolGateEnd);

  assert.match(
    page,
    /No history or memory\. Profile, instructions, personality and connected apps stay off\./,
  );
  assert.match(page, /temporaryContext: tempChat \? tempChatContext : undefined/);
  assert.match(
    chatRequest,
    /chatRequestUser\(\s*settings,\s*tempChat && tempChatContext === "clean"/,
  );
  const profileBuilder = read("src/lib/chat-summary-snapshot.mjs").split(
    "export async function chatRequestUser",
  )[1];
  assert.match(
    profileBuilder,
    /^.*?\{\s*if \(cleanTemporaryChat\)\s*return \{\s*\.\.\.\(voice \? \{ voice: true \} : \{\}\),\s*user: webSearch === undefined \? undefined : \{ webSearch \},\s*\};/,
  );
  assert.match(chatApi, /temporaryContext === "personalized"/);
  assert.match(chatApi, /const personalContext = usesExistingContext \? user : undefined/);
  assert.match(chatApi, /usesExistingContext && personality/);
  assert.match(
    chatApi,
    /if \(auth && personalContext\?\.rememberAcross === true && usesExistingContext\) \{[\s\S]*?readAccountMemorySummary\(auth, signal\)/,
  );
  assert.match(chatApi, /formatAccountMemoryBlock\(summary\.text, true, usesExistingContext\)/);
  assert.match(toolGate, /auth &&\s*usesExistingContext/);
  assert.match(toolGate, /getGoogleToolContext\(auth\.userId,\s*\{/);
  assert.match(chatApi, /buildUserContextBlock\(personalContext \?\? \{\}\)/);
  assert.match(page, /if \(!active \|\| active\.temporary\) return/);
  assert.match(chatStore, /memoryStartIndex: active\.messages\.length/);
  assert.match(memoryPayload, /const memoryTitle = deriveTitle\([\s\S]*?memoryMessages\.find/);
  assert.match(memoryPayload, /title: memoryTitle\.slice\(0, 120\)/);
  assert.doesNotMatch(page, /title: active\.title\.slice\(0, 120\)/);
  assert.match(
    page,
    /persistTemporaryConversation\(userKey, active, conversations\);\s+if \(generation !== storageGenerationRef.current\) return;\s+if \(!nextConversations\)/,
  );
  assert.match(
    chatStore,
    /return \(await saveConversations\(userKey, nextConversations\)\) \? nextConversations : null/,
  );
  assert.match(page, /This chat could not be saved/);
  const conversionStart = page.indexOf("const saveTemporaryChat");
  const conversionBoundary = page.indexOf(
    "const nextConversations = await persistTemporaryConversation",
    conversionStart,
  );
  const retryCancellation = page.indexOf(
    "window.clearTimeout(retryTimerRef.current)",
    conversionStart,
  );
  assert.ok(
    conversionStart > -1 &&
      retryCancellation > conversionStart &&
      retryCancellation < conversionBoundary,
  );
  const retryInvalidation = page.indexOf("retryActionEpochRef.current.set(", conversionStart);
  const conversionStateUpdate = page.indexOf(
    "setConversations(nextConversations)",
    conversionStart,
  );
  assert.ok(
    retryInvalidation > retryCancellation && retryInvalidation < conversionStateUpdate,
    "temporary-chat conversion must invalidate its stale retry action before state changes",
  );
  const retryActionStart = page.indexOf('label: "Retry"');
  const retryActionEnd = page.indexOf("updateAssistant(", retryActionStart);
  assert.ok(retryActionStart > -1 && retryActionEnd > retryActionStart);
  const retryAction = page.slice(retryActionStart, retryActionEnd);
  assert.match(
    retryAction,
    /retryActionEpochRef\.current\.get\(nextConvId\)[\s\S]*?!== retryActionEpoch/,
  );
  assert.match(
    retryAction,
    /retryActionEpochRef\.current\.set\(nextConvId, retryActionEpoch \+ 1\)/,
  );
  assert.match(page, /isStreaming=\{isStreaming\}/);
  assert.match(page, /disabled=\{!principalReady\}/);
  assert.match(page, /setTempChat\(false\)[\s\S]*?setTempChatContext\("clean"\)/);
  assert.match(
    page,
    /memoryStartIndex:[\s\S]*?Math\.min\(Math\.max\(0, c\.memoryStartIndex\), priorMessages\.length\)/,
  );
  assert.match(
    chatStore,
    /memoryStartIndex:[\s\S]*?Math\.min\(Math\.max\(0, source\.memoryStartIndex\), index \+ 1\)/,
  );
  assert.match(chatStore, /Number\.isInteger\(candidate\.memoryStartIndex\)/);
  assert.match(chatStore, /branchRootId: active\.id/);
  assert.match(chatStore, /branchOrigin: undefined/);
  assert.match(
    chatStore,
    /const removedCount = Math\.max\(0, messages\.length - MAX_MESSAGES_PER_CONVERSATION\)/,
  );
  assert.match(chatStore, /memoryStartIndex:[\s\S]*?conversation\.memoryStartIndex - removedCount/);
  assert.match(chatStore, /export function saveConversations\([\s\S]*?\): boolean/);
  assert.match(dialog, /Save to history/);
  assert.match(page, /onSave=\{saveTemporaryChat\}/);
  assert.match(dialog, /Temporary mode and context stay fixed after your first message/);
  assert.match(dialog, /Nothing from this temporary chat will be added to memory/);
});

test("saved-memory deletion is authenticated, serialized after writes, and truthful on failure", () => {
  const settings = read("src/components/SettingsDialog.tsx");
  const coordinator = read("src/lib/memory-write-coordinator.mjs");
  const memoryApi = read("src/routes/api/memory.ts");

  assert.match(settings, /authFetch\("\/api\/memory", \{ method: "DELETE" \}\)/);
  assert.match(settings, /deleteSavedMemoryAfterDraining\(\{/);
  assert.match(settings, /onChange\(\{ \.\.\.settings, rememberAcross: false \}\)/);
  assert.match(settings, /Memory remains off in this browser/);
  assert.match(settings, /Browser-saved chats are not deleted/);
  assert.match(coordinator, /await pendingWrites/);
  assert.match(coordinator, /await run\(\)/);
  assert.match(coordinator, /globalThis\.navigator\?\.locks/);
  assert.match(coordinator, /isMemoryWriteBlocked\(normalized\)/);
  assert.match(settings, /blockMemoryWrites\(userKey\)/);
  assert.match(memoryApi, /const caller = await identifyMemoryCaller\(request\)/);
  assert.match(
    memoryApi,
    /deleteChatMemory\(caller\.auth\.supabaseAdmin, caller\.auth\.userId, chatId\)/,
  );
});

test("family-plan entitlement uses the bounded authoritative effective-tier resolver", () => {
  const auth = read("src/lib/api-auth.server.ts");
  const chatApi = read("src/routes/api/chat.ts");

  const resolver = read("src/lib/billing-entitlement.server.ts");
  assert.match(auth, /resolveEffectiveBillingTier\(caller\.supabaseAdmin, userId\)/);
  assert.match(resolver, /return resolveTier\(supabaseAdmin, userId, "effective_user_plan_tier"\)/);
  assert.match(resolver, /\.rpc\(routine, \{ _user_id: userId \}\)/);
  assert.match(resolver, /\.abortSignal\(AbortSignal\.timeout\(10_000\)\)/);
  assert.match(resolver, /readonly status = 503/);
  assert.match(resolver, /throw new BillingEntitlementUnavailableError\(\)/);
  assert.match(
    resolver,
    /result\.error !== null[\s\S]*result\.data !== "free"[\s\S]*result\.data !== "plus"[\s\S]*result\.data !== "pro"/,
  );
  assert.doesNotMatch(resolver, /return "free"/);
  assert.match(
    chatApi,
    /callerTier = isOwner[\s\S]{0,80}\? "pro"[\s\S]{0,160}preflight\.run\("plan_entitlement"[\s\S]{0,100}getCallerTier\(auth\)/,
  );
});
