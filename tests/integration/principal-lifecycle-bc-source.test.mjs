import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");
const agentSource = read("src/components/AgentWorkspace.tsx");
const commandSource = read("src/components/CommandPalette.tsx");
const settingsSource = read("src/components/SettingsDialog.tsx");
const storageSource = read("src/lib/principal-browser-storage.mjs");
const deletionHandlers = settingsSource.slice(
  settingsSource.indexOf("  const handleCheckDeletion ="),
  settingsSource.indexOf("  const handleClearSavedMemory ="),
);

test("mounted AgentWorkspace invalidates stale generations after principal cleanup", () => {
  assert.match(agentSource, /const storageGenerationRef = useRef\(0\)/);
  assert.match(agentSource, /PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT/);
  assert.match(agentSource, /isPrincipalBrowserStorageClearedEvent\(event, userKey\)/);
  assert.match(
    agentSource,
    /storageGenerationRef\.current = generation;[\s\S]{0,120}setRunState\(\{ principal, generation, items: \[\] \}\)/,
  );
  assert.match(
    agentSource,
    /const generation = runState\.generation;\s*if \(generation !== storageGenerationRef\.current\) return;[\s\S]{0,160}saveAgentRuns\(userKey, next\)/,
  );
  assert.match(
    settingsSource,
    /currentAuthUserKeyRef\.current === resetUserKey[\s\S]{0,160}onChange\(DEFAULT_SETTINGS\);[\s\S]{0,80}onClearAll\(\)/,
  );
});

test("cleanup copy names ownerless purging and account scheduling cannot trigger local cleanup", () => {
  assert.match(
    settingsSource,
    /Older saved data that isn't tied to any\s+account is removed too,[\s\S]{0,40}no one else who signs in here can see it/,
  );
  assert.match(
    settingsSource,
    /Other\s+accounts' data on this browser,[\s\S]{0,40}display settings for this\s+device,[\s\S]{0,40}cloud data stay as they are/,
  );
  assert.match(deletionHandlers, /requestAccountDeletion\(deletionUserKey, "GET"\)/);
  assert.match(deletionHandlers, /requestAccountDeletion\(deletionUserKey, "PATCH"\)/);
  assert.match(deletionHandlers, /requestAccountDeletion\(deletionUserKey, "DELETE"\)/);
  assert.match(
    deletionHandlers,
    /if \(deleteConfirmation !== "DELETE" \|\| deleteAccountBusy \|\| !isLoaded \|\| !userKey\) return/,
  );
  const finalBoundary = deletionHandlers.indexOf("// Only a verified final 204");
  assert.ok(finalBoundary > 0, "the final-deletion cleanup boundary remains explicit");
  const beforeFinal = deletionHandlers.slice(0, finalBoundary);
  const pending = beforeFinal.slice(beforeFinal.indexOf("if (response.status !== 204)"));
  assert.match(pending, /response\.status === 202 && result\?\.state === "scheduled"/);
  assert.match(pending, /Account deletion is scheduled after 30 days/);
  assert.match(pending, /return;\s*\}\s*$/);
  assert.doesNotMatch(
    beforeFinal,
    /\b(?:clearLocalBrowserData|onClearAll|onOpenChange|signOut)\s*\(/,
    "status checks, recovery, failures and scheduling cannot clear local data or sign out",
  );
  const final = deletionHandlers.slice(finalBoundary);
  assert.match(final, /await clearLocalBrowserData\(deletionUserKey\)/);
  assert.match(
    final,
    /if \(currentAuthUserKeyRef\.current === deletionUserKey\) \{\s*onClearAll\(\)/,
  );
  assert.match(
    final,
    /if \(currentAuthUserKeyRef\.current === deletionUserKey\) await clerk\?\.signOut\(\)/,
  );
  assert.doesNotMatch(settingsSource, /<AccountDeletionGraceView[\s\S]*?status="unavailable"/);
  assert.doesNotMatch(
    settingsSource,
    /clearLocalBrowserData\(\);\s*onClearAll\(\);[\s\S]{0,120}toast\.success/,
  );
});

test("command history and pins are principal scoped and unresolved auth never persists them", () => {
  assert.match(
    commandSource,
    /isLoaded\s*\? principalScopedStorageKey\("kova-command-history-v1", userKey\)\s*:\s*null/,
  );
  assert.match(
    commandSource,
    /isLoaded\s*\? principalScopedStorageKey\("kova-command-pins-v1", userKey\)\s*:\s*null/,
  );
  assert.match(
    commandSource,
    /if \(!open \|\| !isLoaded \|\| !principal \|\| !historyStorageKey \|\| !pinsStorageKey\)/,
  );
  assert.match(commandSource, /isPrincipalBrowserStorageClearedEvent\(event, userKey\)/);
  assert.match(commandSource, /commandState\.principal === principal/);
  assert.match(commandSource, /generation !== storageGenerationRef\.current/);
  assert.match(
    commandSource,
    /setCommandState\(\{ principal, generation, recent: \[\], pinned: \[\] \}\)/,
  );
  assert.doesNotMatch(
    commandSource,
    /localStorage\.(?:getItem|setItem|removeItem)\("kova-command-(?:history|pins)-v1"/,
  );
  assert.match(storageSource, /"kova-command-history-v1"/);
  assert.match(storageSource, /"kova-command-pins-v1"/);
});

test("live handoff producers and consumers use the tested principal envelope helpers", () => {
  const sources = {
    agent: agentSource,
    apps: read("src/routes/apps.tsx"),
    contextPacks: read("src/routes/context-packs.tsx"),
    home: read("src/routes/index.tsx"),
    prompts: read("src/routes/prompt-studio.tsx"),
    scheduled: read("src/routes/scheduled-tasks.tsx"),
  };

  const producerKeys = new Map([
    ["kova-active-context-pack", [sources.contextPacks]],
    ["kova-app-chat-context", [sources.apps, sources.contextPacks]],
    ["kova-prompt-launch", [sources.prompts]],
    ["kova-work-context", [sources.agent]],
    ["kova-automation-draft", [sources.agent]],
  ]);
  for (const [key, producers] of producerKeys) {
    for (const source of producers) {
      assert.match(source, new RegExp(`writePrincipalHandoff\\([\\s\\S]{0,160}"${key}"`), key);
    }
  }

  assert.match(
    sources.home,
    /const storage = safeBrowserStorage\("sessionStorage"\);[\s\S]{0,260}consumePrincipalHandoff<T>\(storage, baseKey, userKey\)/,
  );
  for (const key of ["kova-active-context-pack", "kova-app-chat-context", "kova-prompt-launch"]) {
    assert.match(sources.home, new RegExp(`consume<[\\s\\S]{0,320}>\\("${key}",`), key);
  }
  assert.match(sources.home, /for \(const key of \["kova-work-context", "kova-work-draft"\]\)/);
  for (const [key, source] of [
    ["kova-automation-draft", sources.scheduled],
    ["kova-context-candidates", sources.contextPacks],
  ]) {
    assert.match(source, /consumePrincipalHandoff/);
    assert.match(source, new RegExp(`"${key}"`), key);
  }

  const allLiveSources = Object.values(sources).join("\n");
  assert.doesNotMatch(
    allLiveSources,
    /(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\(\s*["']kova-(?:active-context-pack|app-chat-context|prompt-launch|research-launch|work-context|automation-draft|work-draft|research-draft|context-candidates)/,
  );
  assert.match(sources.home, /if \(!principalReady\) return;/);
  assert.match(
    sources.home,
    /candidates\.sort\(\(left, right\) => right\.createdAt - left\.createdAt\)/,
  );
  assert.match(
    sources.home,
    /createConsumerModelChoice\(\s*DEFAULT_CONSUMER_MODEL,\s*tier,\s*principalReady,\s*storagePrincipal,\s*null,?\s*\)/,
  );
  assert.match(
    sources.home,
    /\}, \[principalReady, userKey, storagePrincipal, tier, setInput, setAttachments, setSelectedTool\]\);/,
  );
});

test("handoff helpers remove before parsing and retain no ownerless fallback", () => {
  const removeIndex = storageSource.indexOf("storage.removeItem(key)");
  const parseIndex = storageSource.indexOf("parsePrincipalHandoffEnvelope(raw, userKey, options)");
  assert.ok(removeIndex >= 0 && parseIndex > removeIndex);
  assert.match(storageSource, /return parsed\.ok \? \{ \.\.\.parsed, key \} : parsed/);
  assert.doesNotMatch(storageSource, /getItem\(["']kova-(?:active-context-pack|prompt-launch)/);
});

test("live private feature stores are principal tagged and reset stale mounted state", () => {
  const sources = {
    apps: read("src/routes/apps.tsx"),
    chat: read("src/components/ChatMessage.tsx"),
    library: read("src/routes/library.tsx"),
    personality: read("src/components/PersonalitySliders.tsx"),
    prompts: read("src/routes/prompt-studio.tsx"),
    scheduled: read("src/routes/scheduled-tasks.tsx"),
    shortcuts: read("src/lib/shortcuts.ts"),
    summary: read("src/routes/summary.tsx"),
    timers: read("src/lib/timers.ts"),
    write: read("src/routes/write.tsx"),
  };

  for (const [name, source] of Object.entries(sources)) {
    assert.match(source, /principalScopedStorageKey|browserStoragePrincipal/, name);
    assert.doesNotMatch(
      source,
      /localStorage\.(?:getItem|setItem|removeItem)\(\s*["'](?:kova\.write|kova-prompt-studio-draft-v1|kova-app-activity-v1|kova-library-favorites|kovagpt:savedMessageIds|kova\.personality|kova-shortcuts-v1|kova-feedback:|kova-timers-v1|kova-summary-dismissed-v1|kova-weather-opt-in)/,
      name,
    );
  }

  for (const source of [sources.prompts, sources.scheduled]) {
    assert.match(source, /generationRef = useRef\(0\)/);
    assert.match(source, /dataPrincipal/);
    assert.match(source, /isPrincipalBrowserStorageClearedEvent\(event, userKey\)/);
    assert.match(source, /generationRef\.current !== generation/);
  }
});

test("same-principal cleanup blocks late writes and account-switch UI flashes", () => {
  const apps = read("src/routes/apps.tsx");
  const chat = read("src/components/ChatMessage.tsx");
  const home = read("src/routes/index.tsx");
  const summary = read("src/routes/summary.tsx");
  const write = read("src/routes/write.tsx");

  assert.match(chat, /lifecycleGenerationRef\.current \+= 1/);
  assert.match(chat, /requestGeneration === lifecycleGenerationRef\.current/);
  for (const saved of [true, false]) {
    assert.match(
      chat,
      new RegExp(`if \\(!isCurrent\\(\\)\\) return;\\s*updateBookmark\\(${saved}\\)`),
    );
  }

  assert.match(write, /if \(!documentReady \|\| !dirty \|\| !draftKey \|\| !titleKey\) return/);
  assert.match(write, /requestPrincipal !== principalRef\.current/);
  assert.match(write, /setDirty\(false\);[\s\S]{0,100}setDocumentPrincipal\(principal\)/);

  assert.match(apps, /const visibleGoogleStatus = activityReady \? googleStatus : null/);
  assert.match(apps, /setLifecycleVersion\(\(value\) => value \+ 1\)/);
  assert.match(summary, /function useWeather\(enabled: boolean, scope: string \| null\)/);
  assert.match(summary, /if \(!current\) return;[\s\S]{0,100}setState\(/);

  assert.match(home, /setCommandQuery\(""\)/);
  assert.match(
    home,
    /setConversationState\(\{ principal: storagePrincipal, items: \[\] \}\);[\s\S]{0,100}setSettingsPrincipal\(storagePrincipal\)/,
  );
  assert.match(settingsSource, /deleteAccountReturnRef\.current\?\.ownerId === userKey/);
  assert.match(settingsSource, /previous\.ownerId !== currentAuthUserKeyRef\.current/);
  for (const name of ["handleCheckDeletion", "handleRecoverAccount", "handleDeleteAccount"]) {
    const start = deletionHandlers.indexOf(`const ${name} =`);
    assert.ok(start >= 0, `${name} remains explicit`);
    const next = deletionHandlers.indexOf("  const handle", start + 1);
    const handler = deletionHandlers.slice(start, next < 0 ? undefined : next);
    assert.match(handler, /const deletionUserKey = userKey/);
    assert.match(handler, /const operation = \+\+deletionOperationRef\.current/);
    assert.match(
      handler,
      /currentAuthUserKeyRef\.current === deletionUserKey &&\s*deletionOperationRef\.current === operation/,
    );
    assert.match(handler, /if \(currentDeletion\(\)\) setDeleteAccountBusy\(false\)/);
  }
});
