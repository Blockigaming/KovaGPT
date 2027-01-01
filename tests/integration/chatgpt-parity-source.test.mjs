import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const [
  route,
  styles,
  appShell,
  sidebar,
  chatInput,
  chatMessage,
  responsiveSelector,
  mobileTopBar,
  searchServer,
  modes,
  workRoute,
  onboarding,
  shellSpec,
  headerActions,
  starters,
  modelStatus,
  tokens,
  sidebarStyles,
] = await Promise.all([
  readFile("src/routes/index.tsx", "utf8"),
  readFile("src/styles.css", "utf8"),
  readFile("src/components/AppShell.tsx", "utf8"),
  readFile("src/components/Sidebar.tsx", "utf8"),
  readFile("src/components/ChatInput.tsx", "utf8"),
  readFile("src/components/ChatMessage.tsx", "utf8"),
  readFile("src/components/ResponsiveModelSelector.tsx", "utf8"),
  readFile("src/components/MobileTopBar.tsx", "utf8"),
  readFile("src/lib/ai/search.server.ts", "utf8"),
  readFile("src/lib/modes.ts", "utf8"),
  readFile("src/routes/work.tsx", "utf8"),
  readFile("src/components/OnboardingDialog.tsx", "utf8"),
  readFile("tests/e2e/chatgpt-shell-parity.spec.ts", "utf8"),
  readFile("src/components/ConversationHeaderActions.tsx", "utf8"),
  readFile("src/components/HomeChatStarters.tsx", "utf8"),
  readFile("src/components/ComposerModelStatus.tsx", "utf8"),
  readFile("src/styles/visual-tokens.css", "utf8"),
  readFile("src/styles/sidebar-core.css", "utf8"),
]);

const homeView = await readFile("src/components/HomeChatStarters.tsx", "utf8");
const sidebarCatalog = await readFile("src/lib/sidebar-layout.mjs", "utf8");
const composer = route.match(/const composer = \(\s*(<ChatInput[\s\S]*?\/>)\s*\);/)?.[1];
test("chat remains primary and Work is accessible only through direct route, not sidebar", () => {
  assert.doesNotMatch(appShell, /WorkspaceModeSwitch/);
  assert.doesNotMatch(mobileTopBar, /WorkspaceModeSwitch/);
  assert.match(workRoute, /component: WorkPage/);
  assert.match(workRoute, /isLoaded && isSignedIn/);
  assert.doesNotMatch(sidebarCatalog, /to: "\/work"/);
  assert.doesNotMatch(sidebar, /navLink\("\/work"/);
  assert.match(sidebar, /aria-label="New chat"/);
});

test("customizable core destinations precede the scrollable More disclosure", () => {
  const disclosure = sidebar.match(/<details[^>]*>[\s\S]*?<\/details>/)?.[0];
  assert.ok(disclosure);
  assert.match(disclosure, /<summary[^>]*>[\s\S]*?<span>(?:More|\{t\("More"\)\})<\/span>/);
  assert.doesNotMatch(disclosure, /navLink\("\/discovery", "Discover", Compass\)/);
  assert.match(disclosure, /Customize sidebar/);
  assert.doesNotMatch(disclosure, /\/work|SHORTCUT_ICONS\.work/);
  for (const path of ["/library", "/projects", "/apps", "/scheduled-tasks"])
    assert.ok(sidebarCatalog.includes('to: "' + path + '"'));
  assert.ok(
    sidebar.indexOf("navLink(item.to, item.label, SHORTCUT_ICONS[id])") <
      sidebar.indexOf(disclosure),
  );
});

test("secondary navigation remains discoverable without active unavailable destinations", () => {
  assert.match(sidebar, /data-ui-reference="gemini-sidebar-disclosure"/);
  assert.match(sidebar, /open=\{isOn\("\/maps"\) \|\| undefined\}/);
  assert.match(sidebar, /Expand sidebar/);
  assert.match(sidebar, /mapsReleaseApproved && railShortcuts.includes\("maps"\)/);
  assert.doesNotMatch(sidebar, /navLink\("\/(?:health|finances)"/);
});

test("Chat uses the current greeting and reports model availability truthfully", () => {
  assert.match(homeView, /const greeting = useHomeGreeting/);
  assert.match(chatInput, /KovaGPT can make mistakes\. Check important information\./);
  assert.doesNotMatch(route, /KovaGPT can make mistakes\. Check important info\./);
  assert.doesNotMatch(route, /ConversationOutline/);
  assert.ok(composer, "Chat uses the shared composer");
  assert.match(composer, /canChangeAgent=\{!active\?\.kova\}/);
  assert.doesNotMatch(route, /<ResponsiveModelSelector/);
  assert.doesNotMatch(mobileTopBar, /<ResponsiveModelSelector/);
  assert.match(
    chatInput,
    /<ComposerModelStatus visible=\{showModelStatus && isLoaded && Boolean\(user\)\}/,
  );
  assert.match(modelStatus, /aria-label="Model availability"/);
  assert.match(modelStatus, /Model selection isn’t available in this session/);
  assert.match(modelStatus, /The current serving model isn’t\s*confirmed/);
  assert.match(chatInput, /ResponsiveModelSelector as ModelSelector/);
  assert.match(chatInput, /<ModelSelector/);
  assert.match(responsiveSelector, /placement\?: "composer" \| "topbar"/);
  assert.equal((responsiveSelector.match(/data-testid="model-selector-trigger"/g) ?? []).length, 1);
  // Sheets follow the layout width; a touch-capable desktop keeps the popover.
  assert.match(responsiveSelector, /const useSheet = !isDesktop;/);
  assert.match(responsiveSelector, /<MobileBottomSheet/);
  assert.match(responsiveSelector, /role="dialog"\s+aria-label="Choose response effort"/);
  assert.doesNotMatch(responsiveSelector, /return\s*\(\s*<ModelSelector/);
});

test("empty chat removes prompt examples and scopes recent work to signed-in history", async () => {
  assert.doesNotMatch(route, /kova-greeting-mark/);
  assert.doesNotMatch(route, /Think through a question, shape an idea/);
  assert.doesNotMatch(homeView, /<HomeChatStarters|EMPTY_STATE_STARTERS/);
  for (const label of ["Write something", "Summarize a file", "Compare options"])
    assert.equal(starters.includes(label), false);
  assert.doesNotMatch(starters, /onSubmit|\.submit\(/);
  assert.match(route, /conversations=\{isLoaded && isSignedIn \? historyConversations : \[\]\}/);
  assert.match(homeView, /<ContinueWorking/);
  assert.match(await readFile("src/components/HomeChatFrame.tsx", "utf8"), /Continue working/);
  assert.doesNotMatch(route, /Sign in to save chats and attach files/);
  assert.match(
    await readFile("src/components/DesktopChatToolbar.tsx", "utf8"),
    /<SignInButton mode="modal">/,
  );
});

test("signed-in onboarding hands real choices to the authenticated composer", () => {
  assert.match(onboarding, /if \(!primaryUse \|\| !user\?\.id\) return/);
  assert.match(onboarding, /const initiatingOwnerId = user\.id/);
  assert.match(
    onboarding,
    /await persistOnboarding\(\);[\s\S]{0,180}operationRef\.current !== operation/,
  );
  assert.match(onboarding, /saveDraft\(initiatingOwnerId, null, starter\)/);
  assert.ok(
    onboarding.indexOf("await persistOnboarding();") <
      onboarding.indexOf("saveDraft(initiatingOwnerId, null, starter)"),
  );
  assert.doesNotMatch(onboarding, /localStorage\.setItem\("kova-draft:__new__"/);
  assert.match(onboarding, /onStarterSelected\?\.\(starter\)/);
  assert.match(onboarding, /const responseLength = RESPONSE_LENGTH_BY_STYLE\[style\]/);
  assert.match(onboarding, /onResponseLengthChange\?\.\(responseLength\)/);
  assert.match(onboarding, /role="progressbar"/);
  assert.match(onboarding, /aria-pressed=\{primaryUse === u\.id\}/);
  assert.match(onboarding, /aria-pressed=\{style === s\.id\}/);
  assert.match(onboarding, /We couldn't save your choices/);
  assert.match(onboarding, /setPrimaryUse\(null\);[\s\S]{0,160}\}, \[user\?\.id\]\);/);
  assert.match(route, /<OnboardingDialog[\s\S]{0,320}onStarterSelected=\{\(starter\)/);
  assert.match(appShell, /<OnboardingDialog[\s\S]{0,240}onCompletion=/);
  assert.match(appShell, /saveStoredSettings\(userKey, next\)/);
  assert.match(appShell, /stageOnboardingHandoff\(completion\)/);
  assert.match(route, /consumeOnboardingHandoff\(userKey\)/);
  assert.match(
    onboarding,
    /const skip = async \(\) => \{[\s\S]{0,500}operationRef\.current = operation/,
  );
  assert.match(
    onboarding,
    /const skip = async \(\) => \{[\s\S]{0,900}finally \{[\s\S]{0,180}ownerIdRef\.current === initiatingOwnerId[\s\S]{0,100}operationRef\.current === operation/,
  );
});

test("active chat shares scoped header actions and keeps secondary controls reachable", () => {
  assert.doesNotMatch(shellSpec, /removeLocatorHandler\(onboarding\)/);
  assert.doesNotMatch(shellSpec, /onboarding\.waitFor\(\{ state: "visible", timeout: 10_000 \}\)/);
  assert.match(route, /active && chatStarted \? \(\s*<Suspense[\s\S]*?<ConversationHeaderActions/);
  assert.match(route, /key=\{`\$\{storagePrincipal\}:\$\{active\.id\}:\$\{compact\}`\}/);
  assert.match(route, /conversation=\{active\}/);
  assert.match(headerActions, /aria-label="Share chat"/);
  assert.match(headerActions, /if \(restrictedTemporary \|\| !signedIn\)/);
  assert.match(headerActions, /aria-label="Activity"/);
  assert.doesNotMatch(headerActions, /aria-label="More chat actions"/);
  assert.match(headerActions, /<PopoverContent\s+align="end"/);
  assert.match(
    route,
    /onOpenLibrary=\{\(trigger\) => activityComposerRef\.current\?\.openLibrary\(trigger\)\}/,
  );
  assert.match(chatInput, /useImperativeHandle\(activityComposerRef/);
  assert.match(chatInput, /onOpenChatContext\(contextTriggerRef\.current\)/);
  assert.match(route, /const openChatWorkspace = [\s\S]{0,420}setWorkspaceOpen\(true\)/);
  assert.doesNotMatch(headerActions, /Chat instructions and context/);
  assert.match(headerActions, /hideSourcesHeading/);
  assert.match(
    route,
    /const conversations = principalReady \? conversationState\.items : EMPTY_CONVERSATIONS/,
  );
  assert.ok(
    headerActions.indexOf('aria-label="Share chat"') <
      headerActions.indexOf('aria-label="Activity"'),
  );
});

test("compact composer groups actions and preserves message editing and markdown", async () => {
  assert.match(
    chatInput,
    /placeholder=\{placeholder \?\? (?:"Work with KovaGPT"|t\("Work with KovaGPT"\))\}/,
  );
  assert.match(
    chatInput,
    /spellCheck\s+autoComplete="off"\s+autoCorrect="on"\s+autoCapitalize="sentences"/,
  );
  assert.match(chatInput, /role="group" aria-label="Message tools"/);
  for (const label of ["Attach"]) assert.ok(chatInput.includes(`aria-label="${label}"`));
  assert.match(chatInput, /renderComposerActions\(isMobileLayout\)/);
  assert.match(chatInput, /section === "files"/);
  assert.doesNotMatch(chatInput, /ComposerPluginList/);
  assert.match(chatInput, /<span>Work in a project<\/span>/);
  assert.match(chatInput, /setProjectPickerOpen\(true\)/);
  assert.match(chatInput, /chooseTool\(COMPOSER_TOOLS\.find/);
  assert.match(chatInput, /OpenDesktopAppButton/);
  assert.doesNotMatch(chatInput, /deep_research/);
  assert.match(chatInput, /onToolSelect\?\.\(next\)/);
  assert.ok(composer, "Chat uses the shared composer");
  assert.match(composer, /selectedTool=\{selectedTool\}/);
  assert.match(composer, /onToolSelect=\{setSelectedTool\}/);
  assert.match(composer, /surface=\{showEmptyChat \? "empty" : "conversation"\}/);
  assert.match(route, /\{composer\}\s*<\/HomeWelcome>/);
  assert.match(
    await readFile("src/components/HomeChatFrame.tsx", "utf8"),
    /home \? "kova-empty-composer" : "spec400-composer-dock[^"]*"\}\>\s*\{children\}/,
  );
  assert.match(
    chatInput,
    /disabled=\{!canSubmit\}\s+onClick=\{\(event\) => \{\s*if \(event\.detail > 0 && sendHoldConsumed\.current\) return;\s*triggerSubmit\(\);/,
  );
  assert.match(chatInput, /aria-label="Send message"/);
  assert.match(chatMessage, /return text\.replace\(\/\\r\\n\?\/g, "\\n"\);/);
  assert.doesNotMatch(chatMessage, /LongResponseCard|shouldWrapAsDocument/);
  assert.match(chatMessage, /"Retry response" : "Regenerate response"/);
  assert.match(
    chatMessage,
    /<DropdownMenuItem onSelect=\{\(\) => onRetry\?\.\(\)\} disabled=\{!onRetry\}>[\s\S]*?Try again[\s\S]*?<\/DropdownMenuItem>/,
  );
  assert.match(chatMessage, /aria-label="Retry stopped response"/);
  assert.match(chatMessage, /label: retryActionLabel,[\s\S]*?onRetry\(\)/);
  assert.match(route, /setInput\(m\.content\);/);
  // The extracted edit helper also retains the unsent draft and its attachments.
  assert.match(
    route,
    /setEditingMessage\(\(previous\) =>\s*beginChatEdit\(\s*previous,\s*storagePrincipal,\s*active\.id,\s*m\.id,\s*input,\s*attachments\),/,
  );
});

test("sending snapshots history and serializes automatic retries", () => {
  const snapshot = route.indexOf("const priorMessages =");
  const optimisticUpdate = route.indexOf("setConversations((prev) => {", snapshot);
  assert.ok(snapshot >= 0 && optimisticUpdate > snapshot);
  assert.match(route, /\|\| inFlightRef\.current\) return;/);
  assert.match(
    route,
    /const historyPayload = await createChatHistoryPayload\(\s*chatRequestMessages\(priorMessages, userMsg\)/,
  );
  assert.doesNotMatch(route, /\[\.\.\.priorMessages, userMsg\]\.map/);
  assert.match(route, /inFlightRef\.current = true;/);
  assert.match(route, /inFlightRef\.current = false;/);
  assert.match(route, /retryTimerRef\.current = window\.setTimeout/);
  assert.match(route, /clearRetryTimer\(retryTimerRef\)/);
  assert.match(
    route,
    /function clearRetryTimer\([^)]*\) \{\s*if \(timer\.current === null\) return;\s*window\.clearTimeout\(timer\.current\);\s*timer\.current = null;\s*\}/,
  );
  assert.match(route, /activeIdRef\.current !== nextConvId/);
  assert.match(route, /const retryHistory = active\.messages\.slice\(0, -2\);/);
  assert.match(route, /active\.id,\s+retryHistory,/);
  assert.doesNotMatch(route, /const attemptLabel|_Reconnecting…/);
});

test("web-backed answers keep exact clickable citations", () => {
  assert.doesNotMatch(chatMessage, /replace\(\/\\\[\\d\+\\\]\/g/);
  assert.match(searchServer, /Cite factual claims with Markdown links/);
  assert.match(searchServer, /Do not invent or alter URLs/);
  assert.match(modes, /cite exact supplied URLs by source name/);
});

test("the neutral shell has one theme layer and accessible collapsed navigation", () => {
  for (const owner of [
    "visual-tokens",
    "sidebar-core",
    "spec400-chat",
    "control-geometry",
    "assistant-overlays",
    "reference-surfaces",
  ])
    assert.equal(styles.split(`@import "./styles/${owner}.css";`).length - 1, 1, owner);
  assert.doesNotMatch(
    styles,
    /@import\s+["']\.\/styles\/(?:assistant|assistant-modern|chatgpt-parity|chatgpt-final-parity)\.css["']/,
  );
  assert.equal((styles.match(/^:root\s*\{/gm) ?? []).length, 0);
  assert.equal((styles.match(/^\.dark\s*\{/gm) ?? []).length, 0);
  assert.equal((tokens.match(/^:root\s*\{/gm) ?? []).length, 1);
  assert.equal((tokens.match(/^\.dark\s*\{/gm) ?? []).length, 1);
  const lightTheme = tokens.match(/^:root\s*\{([\s\S]*?)^\}/m)?.[1];
  const darkTheme = tokens.match(/^\.dark\s*\{([\s\S]*?)^\}/m)?.[1];
  assert.ok(lightTheme && darkTheme, "Both canonical theme scopes must exist");
  for (const theme of [lightTheme, darkTheme])
    assert.match(theme, /--surface-workspace: var\(--background\);/);
  const mobileBar = sidebarStyles.match(
    /\.kova-topbar:not\(\.kova-desktop-topbar\)\s*\{([^}]*)\}/,
  )?.[1];
  assert.ok(mobileBar, "The current mobile topbar must retain its scoped surface owner");
  assert.match(mobileBar, /background: var\(--background\);/);
  assert.doesNotMatch(mobileBar, /backdrop-filter|box-shadow/);
  assert.doesNotMatch(styles, /main button\.rounded-full/);
  assert.doesNotMatch(styles, /\[role=["']dialog["']\] button\.rounded-full/);
  assert.doesNotMatch(sidebar, /ActiveBar|bg-\[var\(--kova-blue\)\]/);
  const primaryNavigation = sidebar.match(/<aside\b[^>]*>/)?.[0];
  assert.ok(primaryNavigation, "The primary navigation landmark must remain present");
  assert.match(primaryNavigation, /id="kova-primary-navigation"/);
  assert.match(primaryNavigation, /aria-label="Primary navigation"/);
  assert.match(
    primaryNavigation,
    /aria-hidden=\{collapsed \|\| navigationCovered \? true : undefined\}/,
  );
  assert.match(primaryNavigation, /inert=\{collapsed \|\| navigationCovered \? true : undefined\}/);
  assert.match(appShell, /addEventListener\("kova-open-settings", handleOpenSettings\)/);

  for (const source of [route, styles, appShell, sidebar, chatInput, chatMessage]) {
    assert.doesNotMatch(source, /^(?:<{7}|={7}|>{7})(?: .*)?$/m);
  }
});
