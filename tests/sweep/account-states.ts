import type { Page } from "@playwright/test";
import { chatUsageWindows } from "../../src/lib/plan-usage-policy.mjs";
import { owner } from "../e2e/actual-app-fixture";
import { reviewProject } from "../e2e/core-app-fixture";
import { resolveFixtureFunctionName } from "../e2e/server-function-fixture";

// Synthetic account states for the verification sweep. Nothing here reaches a
// real service; every value is invented test data.
export type AccountState = "default" | "busy" | "limit" | "billing";

const longWord = "Supercalifragilisticexpialidocious-quarterly-planning-review-notes";
const titles = [
  "Plan the spring science fair",
  longWord,
  "Ideas 💡 for the robot arm, servo wiring and a much longer follow-up question about torque",
  "مرحبا بالعالم — right-to-left title",
  "日本語のタイトルと長い説明文",
  "Q4",
];

export async function applyAccountState(page: Page, state: AccountState, tier: string) {
  if (state === "default") return;
  const busy = state === "busy";
  await page.addInitScript(
    ({ owner, titles, busy }) => {
      if (!busy) return;
      const now = Date.now();
      const conversations = Array.from({ length: 80 }, (_, index) => ({
        id: `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, "0")}`,
        title: `${titles[index % titles.length]} ${index + 1}`,
        mode: "instant",
        createdAt: now - index * 3_600_000,
        updatedAt: now - index * 3_600_000,
        pinned: index < 3,
        messages: [
          { id: `u${index}`, role: "user", content: titles[index % titles.length] },
          { id: `a${index}`, role: "assistant", content: "Synthetic answer.\n\n".repeat(3) },
        ],
      }));
      localStorage.setItem(
        `nova-gpt-conversations-v3:user:${owner}`,
        JSON.stringify(conversations),
      );
    },
    { owner, titles, busy },
  );
  const projects = busy
    ? Array.from({ length: 40 }, (_, index) => ({
        ...reviewProject,
        id: `33333333-3333-4333-8333-${String(index).padStart(12, "0")}`,
        name: `${titles[index % titles.length]} project`,
        description: index % 2 ? `${longWord} ${longWord}` : "Short description.",
        member_count: index % 7,
        chat_count: index * 3,
        file_count: index * 11,
        pinned_at: index < 2 ? reviewProject.updated_at : null,
      }))
    : [reviewProject];
  const plan = tier as "free" | "plus" | "pro";
  const used = state === "limit" ? 1 : busy ? 0.92 : 0.4;
  const usage = {
    tier: plan,
    windows: chatUsageWindows(plan).map((window) => ({
      ...window,
      regularUsed: Math.round(window.regularLimit * used),
      thinkingUsed: Math.round(window.thinkingLimit * used),
      costPercentUsed: Math.round(used * 100),
    })),
    images: state === "limit" ? 99 : 12,
    uploads: state === "limit" ? 99 : 30,
  };
  await page.route("**/_serverFn/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const name = (resolveFixtureFunctionName(id) ?? "").split("_")[0];
    const reads: Record<string, unknown> = {
      listProjects: projects,
      getMyPlanUsage: usage,
      getMyDailyUsage: {
        chats: state === "limit" ? 999 : 42,
        images: usage.images,
        uploads: usage.uploads,
        resetsAt: "2026-10-17T00:00:00Z",
      },
      getSubscriptionSummary: {
        effectiveTier: plan,
        tier: plan,
        hasBillingAccount: state === "billing" || busy,
        billingPortalAvailable: state === "billing" || busy,
        activeSubscriptionCount: state === "billing" || busy ? 1 : 0,
      },
    };
    if (name in reads) return route.fulfill({ json: { result: reads[name], context: {} } });
    return route.fallback();
  });
  if (busy)
    await page.route("**/api/library/items**", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const data = route.request().postDataJSON();
      if (data?.operation !== "list") return route.fallback();
      return route.fulfill({
        json: {
          items: Array.from({ length: 60 }, (_, index) => ({
            id: `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`,
            user_id: owner,
            title: `${titles[index % titles.length]} file`,
            item_type: index % 3 ? "document" : "image",
            source: "manual",
            content_excerpt: "Synthetic excerpt.",
            content_revision: 1,
            file_name: `${longWord}-${index}.pdf`,
            file_type: "application/pdf",
            file_url: null,
            file_size: 1234 * (index + 1),
            folder_id: null,
            metadata: {},
            created_at: "2026-10-16T10:00:00Z",
          })),
          cursor: null,
          hasMore: false,
        },
      });
    });
}

// Synthetic organization for the Organization page, so the sweep sees the real
// members and settings view instead of the "could not be loaded" message.
// Only reads are answered; anything else falls through as before.
export async function applyOrganizationData(page: Page, state: string) {
  const busy = state === "busy";
  const organization = {
    id: "66666666-6666-4666-8666-666666666666",
    name: busy ? `${longWord} organization` : "Fessenden robotics club",
    revision: 3,
    role: "owner" as const,
  };
  const members = Array.from({ length: busy ? 40 : 3 }, (_, index) => ({
    user_id: index === 0 ? owner : `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`,
    role: index === 0 ? "owner" : index === 1 ? "admin" : "member",
    joined_at: "2026-10-01T10:00:00Z",
  }));
  const invitation = {
    id: "88888888-8888-4888-8888-888888888888",
    organization_id: organization.id,
    name: organization.name,
    revision: 1,
    role: "member" as const,
    expires_at: "2026-12-31T00:00:00Z",
  };
  await page.route("**/api/organizations**", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET" || url.pathname !== "/api/organizations")
      return route.fallback();
    if (!url.searchParams.get("organizationId"))
      return route.fulfill({
        json: {
          available: true,
          canClose: true,
          retentionEnforced: false,
          organizations: [organization],
          invitations: busy ? [invitation] : [],
        },
      });
    return route.fulfill({
      json: {
        available: true,
        canClose: true,
        retentionEnforced: false,
        organizations: [organization],
        organization: { ...organization, retentionDaysDraft: 365, policyVersion: "2026-10" },
        members,
        pendingInvitations: busy ? [invitation] : [],
        domains: [
          {
            id: "99999999-9999-4999-8999-999999999999",
            domain: "example.org",
            state: "pending",
            challenge_token: "synthetic-challenge",
            verification_expires_at: "2026-12-31T00:00:00Z",
          },
        ],
        sso: null,
      },
    });
  });
}
