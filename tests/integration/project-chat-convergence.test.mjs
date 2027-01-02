import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const projectChat = await readFile("src/routes/projects.$projectId.chat.$chatId.tsx", "utf8");
const chatInput = await readFile("src/components/ChatInput.tsx", "utf8");
const projectFunctions = await readFile("src/lib/projects.functions.ts", "utf8");

test("project chat uses the shared chat surface without unsupported controls", () => {
  assert.match(projectChat, /import \{ ChatInput,/);
  assert.match(projectChat, /import \{ ChatMessage \}/);
  assert.match(projectChat, /<ChatInput/);
  assert.match(projectChat, /<ChatMessage/);
  assert.match(projectChat, /<Dialog/);
  assert.match(projectChat, /<AlertDialog/);
  assert.match(projectChat, /onCloseAutoFocus/);
  assert.match(projectChat, /flex min-h-0 w-full flex-1 flex-col overflow-hidden/);
  assert.match(projectChat, /showAddMenu=\{false\}/);
  assert.match(projectChat, /disabled=\{!canEdit\}/);
  assert.doesNotMatch(projectChat, /@\/components\/ui\/textarea/);
  assert.doesNotMatch(projectChat, /\b(?:prompt|confirm)\s*\(/);
  assert.doesNotMatch(projectChat, /h-\[100dvh\]/);
  assert.doesNotMatch(projectChat, /bg-primary\s+text-primary-foreground/);
  assert.doesNotMatch(projectChat, /\b(?:voice|microphone)\b/i);
});

test("project chat preserves the same bounded response sources live and after save", () => {
  assert.match(projectChat, /delta\?\.kind === "web_sources"/u);
  assert.match(projectChat, /normalizeResponseSources\(delta\.sources\)/u);
  assert.match(projectChat, /assistantSources \? \{ sources: assistantSources \} : \{\}/u);
  assert.match(projectChat, /sources: message\.sources/u);
  assert.match(
    projectFunctions,
    /sources: z\.array\(ResponseSourceSchema\)\.max\(12\)\.optional\(\)/u,
  );
  assert.match(projectFunctions, /message\.role !== "assistant"/u);
  assert.match(projectFunctions, /snapshot: projectChatSnapshot\(row\.snapshot\)/u);
});

test("project chat can stop generation and saves only non-empty assistant output", () => {
  assert.match(projectChat, /new AbortController\(\)/);
  assert.match(projectChat, /signal: controller\.signal/);
  assert.match(projectChat, /abortControllerRef\.current\?\.abort\(\)/);
  assert.match(projectChat, /assistant\.trim\(\)\s*\?/);
  assert.match(
    projectChat,
    /await fnSave\(\{ data: \{ id: requestChatId, messages: finalMessages \} \}\)/,
  );
  assert.match(
    projectChat,
    /if \(isCurrent\(\)\) toast\.error\("The chat could not be saved\. Your draft is preserved\."\)/,
  );
  assert.match(projectChat, /setRenameOpen\(false\)/);
  assert.match(projectChat, /setRenaming\(false\)/);
  assert.doesNotMatch(projectChat, /PROJECT_CHAT_DELETE_UNAVAILABLE/);
  assert.match(projectChat, /confirmPermanentChat/);
  assert.match(projectChat, /useServerFn\(deleteProjectChat\)/);
  assert.match(projectChat, /setDeleting\(true\)/);
  assert.match(projectChat, /project\.role === "owner" \|\| project\.role === "editor"/);
  assert.match(projectChat, /projectId,/);
});

test("shared composer defaults preserve existing callers while supporting project permissions", () => {
  assert.match(chatInput, /disabled = false/);
  assert.match(chatInput, /showAddMenu = true/);
  assert.match(chatInput, /disabled\?: boolean/);
  assert.match(chatInput, /showAddMenu\?: boolean/);
  assert.match(
    chatInput,
    /if\s*\(\s*disabled\s*\|\|\s*conversationAtLimit\s*\|\|\s*submittingRef\.current\s*\|\|\s*\(isStreaming && !canQueue\)\s*\|\|\s*pasteOffer\s*\)\s*return/,
  );
  assert.match(chatInput, /disabled=\{disabled\}/);
  assert.match(
    chatInput,
    /showAddMenu && \(\s*<Popover[\s\S]*?renderComposerActions\(isMobileLayout\)/,
  );
  assert.match(
    chatInput,
    /if \(!disabled && showAddMenu && e\.dataTransfer\.types\.includes\("Files"\)\)/,
  );
});
