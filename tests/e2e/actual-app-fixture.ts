import type { Message } from "../../src/lib/chat-store";
import type { Page } from "@playwright/test";
import { chatUsageWindows } from "../../src/lib/plan-usage-policy.mjs";
import { installAuthenticatedFixture } from "./authenticated-fixture";
import { resolveFixtureFunctionName } from "./server-function-fixture";
import { loopbackPreviewHeaders } from "../helpers/loopback-preview-headers.mjs";
import type { PlanUsageDto } from "../../src/utils/usage.functions";
export { functionNames } from "./server-function-fixture";

const applicationUrl = new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4189");
if (!["http:", "https:"].includes(applicationUrl.protocol))
  throw new Error("PLAYWRIGHT_BASE_URL must use HTTP or HTTPS");
export const origin = applicationUrl.origin;
export const owner = "22222222-2222-4222-8222-222222222222";
export const chatA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const chatB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export function planUsageFixture(tier: "free" | "plus" | "pro"): PlanUsageDto {
  return {
    tier,
    windows: chatUsageWindows(tier).map((window) => ({
      ...window,
      regularUsed: 0,
      thinkingUsed: 0,
      costPercentUsed: 0,
    })),
    images: 0,
    uploads: 0,
  };
}

export async function fixture(
  page: Page,
  theme: "light" | "dark",
  signedIn = true,
  saved = false,
  tier: "free" | "plus" | "pro" = "free",
  options: {
    preserveStorageOnReload?: boolean;
    savedMessages?: Message[];
    accountHistory?: boolean;
    branched?: boolean;
  } = {},
) {
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort("blockedbyclient");
    if (url.protocol === "http:" && route.request().resourceType() === "document") {
      // Let the browser follow redirects so its URL and SSR markup agree.
      // Retry one connection reset on this read-only document fetch. HTTP
      // failures still reach the browser and fail the original assertions.
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 1 });
      const location = response.headers().location;
      if (response.status() >= 300 && response.status() < 400 && location) {
        // WebKit and Firefox reject synthetic redirects from route.fulfill.
        // Let the browser follow the original same-origin response.
        if (new URL(location, url).origin !== origin) return route.abort("blockedbyclient");
        return route.continue();
      }
      return route.fulfill({
        response,
        headers: loopbackPreviewHeaders(url.href, response.headers()),
      });
    }
    return route.continue();
  });
  await page.context().routeWebSocket("**/*", (socket) => socket.close());
  if (signedIn) await installAuthenticatedFixture(page, { tier, ...options });
  const timestamp = Date.now();
  const conversations = [chatA, chatB].map((id, index) => ({
    id,
    title: index ? "Second review chat" : "Composer review chat",
    mode: "instant",
    createdAt: timestamp,
    updatedAt: timestamp,
    ...(index && options.branched
      ? {
          branchRootId: chatA,
          branchOrigin: {
            conversationId: chatA,
            messageId: "prompt-a",
            title: "Composer review chat",
          },
        }
      : {}),
    messages: index
      ? options.branched
        ? [
            { id: "prompt-b", role: "user", content: "Draft a release checklist." },
            {
              id: "answer-b",
              role: "assistant",
              content: "Test on a phone, then verify rollback and publish the update.",
            },
          ]
        : []
      : (options.savedMessages ?? [
          { id: "prompt-a", role: "user", content: "Draft a release checklist." },
          {
            id: "answer-a",
            role: "assistant",
            content:
              "A practical release checklist:\n\n1. Review the draft.\n2. Verify the interaction.\n3. Record the result.",
          },
        ]),
  }));
  await page.addInitScript(
    ({ theme, owner, saved, chatA, chatB, conversations }) => {
      localStorage.setItem("kova-theme-mode", theme);
      if (saved) {
        localStorage.setItem(
          `nova-gpt-conversations-v3:user:${owner}`,
          JSON.stringify(conversations),
        );
        localStorage.setItem(`nova-gpt-pending-active:v2:user:${owner}`, chatA);
        localStorage.setItem(`kova-draft-v2:user:${owner}:${chatB}`, "Second chat draft");
      }
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () =>
            Promise.reject(new DOMException("Clipboard unavailable", "NotAllowedError")),
        },
      });
    },
    { theme, owner, saved, chatA, chatB, conversations },
  );
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  // Normal account reviews have matching account copies of the seeded chats.
  // Leave the default legacy-device fixture unchanged for migration/recovery tests.
  await page.route("**/api/chat/history**", (route) => {
    const cursor = Number(new URL(route.request().url()).searchParams.get("cursor") ?? 0);
    const account = saved && options.accountHistory === true;
    const records =
      account && cursor < conversations.length
        ? [
            {
              id: conversations[cursor].id,
              payload: conversations[cursor],
              revision: 1,
              sync_version: cursor + 1,
              archived: false,
              deleted_at: null,
              mutation_id:
                cursor === 0
                  ? "55555555-5555-4555-8555-555555555555"
                  : "66666666-6666-4666-8666-666666666666",
            },
          ]
        : [];
    const nextCursor = account ? cursor + records.length : 0;
    return route.fulfill({
      json: {
        ownerId: owner,
        epoch: "44444444-4444-4444-8444-444444444444",
        records,
        nextCursor,
        currentVersion: account ? conversations.length : 0,
        hasMore: account && nextCursor < conversations.length,
      },
    });
  });
  await page.route("**/_serverFn/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const name = resolveFixtureFunctionName(id) ?? "";
    const result = name.startsWith("getMyPlanTier_")
      ? { ownerId: owner, tier }
      : name.startsWith("listProjects_")
        ? [
            {
              id: "33333333-3333-4333-8333-333333333333",
              name: "Review project",
              role: "owner",
              archived_at: null,
              deletion_requested_at: null,
            },
          ]
        : name.startsWith("getMyPlanUsage_")
          ? planUsageFixture(tier)
          : name.startsWith("getMyDailyUsage_")
            ? {
                chats: 0,
                images: 0,
                uploads: 0,
                resetsAt: new Date(
                  (Math.floor(Date.now() / 86_400_000) + 1) * 86_400_000,
                ).toISOString(),
              }
            : name.startsWith("getSubscriptionSummary_")
              ? { effectiveTier: tier, tier }
              : name.startsWith("getChatCustomRules_")
                ? { instructions: "", enabled: false }
                : [];
    return route.fulfill({ json: { result, context: {} } });
  });
  await page.route("**/api/library/items**", (route) =>
    route.fulfill({ json: { items: [], cursor: null, hasMore: false } }),
  );
}
