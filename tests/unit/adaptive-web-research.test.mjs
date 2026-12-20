import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isExplicitWebSearchRequest,
  searchProviderTimeoutMs,
  shouldAutoResearch,
  webResearchPlan,
  webSearchOptOut,
} from "../../src/lib/ai/search-policy.mjs";

test("automatic research recognizes public entities and changing information", () => {
  for (const query of [
    "GTA 6",
    "gta 6",
    "iPhone 18",
    "Grand Theft Auto VI",
    "What is the latest Apple news?",
    "latest apple news",
    "Who is the president of France?",
    "When will the next Switch launch?",
    "Compare the MacBook Pro and Surface Laptop",
  ])
    assert.equal(shouldAutoResearch(query, true), true, query);
});

test("automatic research excludes private, creative, mathematical, and opted-out turns", () => {
  for (const query of [
    "What is 5x4?",
    "Calculate 25 × 4",
    "Hello",
    "Write a story about today's news",
    "Translate the latest update",
    "My account update",
    "My password is secret",
    "Without browsing, tell me about GTA 6",
    "Don't search the web. GTA 6",
    "Latest news: https://example.com?token=abc",
    "Latest news for name@example.com",
    "Look up my account",
    "Research my private notes",
    "Don’t browse for GTA 6",
  ])
    assert.equal(shouldAutoResearch(query, true), false, query);
  assert.equal(shouldAutoResearch("GTA 6", false), false);
  assert.equal(isExplicitWebSearchRequest("Do not search the web"), false);
  assert.equal(webSearchOptOut("No web search, please."), true);
  assert.equal(isExplicitWebSearchRequest("Look up my account"), false);
  assert.equal(isExplicitWebSearchRequest("Research my private notes"), false);
  assert.equal(isExplicitWebSearchRequest("Look up GTA 6"), true);
  assert.equal(webSearchOptOut("Do not use rumors about GTA 6"), false);
  assert.equal(isExplicitWebSearchRequest("Search the web for GTA 6"), true);
});

test("the six server-authorized efforts scale real query paths and bounded source counts", () => {
  const modes = ["instant", "thinking", "high", "extra_high", "max", "ultra"];
  const plans = modes.map((mode) => webResearchPlan(mode, "GTA 6"));
  const queryCounts = plans.map((plan) => plan.queries.length);
  const sourceLimits = plans.map((plan) => plan.limit);
  assert.deepEqual(queryCounts, [1, 1, 2, 2, 3, 4]);
  assert.deepEqual(sourceLimits, [4, 6, 8, 10, 12, 16]);
  for (const plan of plans) {
    assert.equal(plan.queries[0], "GTA 6");
    assert.equal(new Set(plan.queries).size, plan.queries.length);
    assert.ok(plan.perQueryLimit <= 8);
    assert.ok(plan.timeoutMs <= 20_000);
  }
  assert.equal(webResearchPlan("constructor", "GTA 6").limit, 4);
  assert.equal(webResearchPlan("ultra", "").queries.length, 0);
  assert.ok(webResearchPlan("ultra", "x".repeat(400)).queries.every((q) => q.length <= 300));
});

test("fresh news has a bounded longer deadline with provider completion headroom", () => {
  const modes = ["instant", "thinking", "high", "extra_high", "max", "ultra"];
  const deadlines = modes.map((mode) => webResearchPlan(mode, "latest apple news").timeoutMs);
  assert.deepEqual(deadlines, [16_000, 18_000, 19_000, 19_000, 19_000, 19_000]);
  assert.ok(deadlines.every((deadline) => deadline < 20_000));
  assert.equal(searchProviderTimeoutMs(undefined, 18_000), 17_250);
  assert.equal(searchProviderTimeoutMs("15000", 18_000), 15_000);
  assert.equal(searchProviderTimeoutMs("60000", 18_000), 17_250);
  assert.equal(searchProviderTimeoutMs(undefined), 15_000);
  assert.equal(searchProviderTimeoutMs("invalid"), 15_000);
});

test("chat preserves authorized research depth and context boundaries", () => {
  const chat = readFileSync(new URL("../../src/routes/api/chat.ts", import.meta.url), "utf8");
  assert.match(chat, /const researchPlan = webResearchPlan\(m\.id, lastText\)/);
  assert.match(chat, /researchMode: m\.id/);
  assert.match(
    chat,
    /!lockdownBlocksNetwork\s*&&\s*\(!customKova \|\| customKova\.allows\("web"\)\)/,
  );
  assert.match(
    chat,
    /!connectionIntent\.connectorIds\.length\s*&&\s*!clientTool\s*&&\s*!currentAttachments\.length/,
  );
  assert.match(chat, /!searchOptOut/);
  assert.match(chat, /Live web research was attempted but returned no usable sources/);
});

test("selected tools are pills and notification toasts retain edge placement", () => {
  const composer = readFileSync(
    new URL("../../src/styles/spec400-chat.css", import.meta.url),
    "utf8",
  );
  const mobile = readFileSync(
    new URL("../../src/styles/mobile-web-fixes.css", import.meta.url),
    "utf8",
  );
  assert.match(composer, /\.spec400-selected-tool\s*\{[^}]*border-radius:\s*9999px;/u);
  assert.doesNotMatch(
    mobile,
    /\[data-sonner-toaster\]\[data-y-position="top"\]\s*\{[^}]*top:\s*50%/u,
  );
});
