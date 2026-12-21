import type { Page, Route } from "@playwright/test";
import { ACCOUNT_EMAIL_EVENTS } from "../../src/lib/account-email-preferences.mjs";
import { TRUSTED_CONTACT_POLICY_VERSION } from "../../src/lib/trusted-contact-policy.mjs";
import { owner } from "../e2e/actual-app-fixture";
import { resolveFixtureFunctionName } from "../e2e/server-function-fixture";

// The review account's fake server, beyond what the shared fixture answers:
// what a quiet, signed-in account with no extras set up gets back, so each
// control the every-control check uses can work as it does for a person.
// Fixture runs only; nothing here reaches the deployed site.
// What a fresh page should find again: nothing saved from an earlier control.
const resets = new WeakMap<Page, () => void>();
export function resetReviewServer(page: Page) {
  resets.get(page)?.();
}

// A quarter second of silence as MP3, for Read aloud to play.
const silence = Buffer.concat(
  Array.from({ length: 10 }, () =>
    Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(413)]),
  ),
);

export async function answerAsReviewServer(page: Page) {
  const now = () => new Date().toISOString();
  let savedReply: string | null = null;
  let family: {
    group: { id: string; name: string; owner_id: string; created_at: string };
    invites: Record<string, unknown>[];
  } | null = null;
  // Server functions send their input in an encoded form; the few fields
  // answered back, like a branch's chat or a saved name, are read by name.
  const field = (route: Route, name: string) =>
    new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`).exec(route.request().postData() ?? "")?.[1] ?? null;
  let branches = 0;
  const branch = (route: Route) => {
    branches += 1;
    const chatId = field(route, "chatId") ?? "11111111-1111-4111-8111-111111111111";
    return {
      id: `88888888-8888-4888-8888-${String(branches).padStart(12, "0")}`,
      chatId,
      conversationId: field(route, "conversationId") ?? chatId,
      parentBranchId: field(route, "parentBranchId"),
      branchFromParentMessageId: null,
      branchFromMessageId: field(route, "branchFromMessageId"),
      branchFromMessageIndex: null,
      messageIds: [],
      label: field(route, "label"),
      active: true,
      createdAt: now(),
      updatedAt: now(),
    };
  };
  const serverFunctions: Record<string, (route: Route) => unknown> = {
    // Usage notes the app sends as people use it.
    submitOperationalEvents: () => ({ accepted: 1 }),
    // No name or photo saved for the account.
    readAccountProfile: () => null,
    // A saved name comes back as saved; a photo isn't kept in the review.
    saveAccountProfile: (route) => ({ name: field(route, "name"), photo: null }),
    // The first-run questions were answered long ago.
    getOnboarding: () => ({
      primary_use: "",
      response_style: "balanced",
      completed: true,
      completed_at: "2026-10-16T10:00:00Z",
    }),
    // Storage the review account's two Library files use.
    getMyStorage: () => ({ bytesUsed: 2_458, libraryCount: 2, tier: "plus", limitBytes: null }),
    // No team, and no invitations.
    getTeamWorkspace: () => ({ teams: [], invitations: [] }),
    // GitHub isn't connected, so chats can't read from it.
    getGitHubChatReadAccess: () => ({ readable: false }),
    // No family group until one is made; then the account owns it, and
    // invitations come and go.
    getMyFamily: () =>
      family
        ? {
            group: family.group,
            role: "owner",
            members: [
              {
                id: "family-owner",
                user_id: owner,
                role: "owner",
                created_at: family.group.created_at,
              },
            ],
            invites: family.invites,
          }
        : { group: null, role: null, members: [], invites: [] },
    createFamilyGroup: () => {
      family = {
        group: {
          id: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b",
          name: "My Family",
          owner_id: owner,
          created_at: now(),
        },
        invites: [],
      };
      return { id: family.group.id };
    },
    createFamilyInvite: () => {
      const token = "f".repeat(48);
      family?.invites.unshift({
        id: `family-invite-${(family?.invites.length ?? 0) + 1}`,
        token,
        invited_email: null,
        accepted_at: null,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        created_at: now(),
      });
      return { token };
    },
    revokeFamilyInvite: () => {
      family?.invites.shift();
      return { ok: true };
    },
    removeFamilyMember: () => ({ ok: true }),
    leaveFamily: () => {
      family = null;
      return { ok: true };
    },
    // Branching a chat records where it branched from.
    createChatBranch: (route) => branch(route),
    activateChatBranch: (route) => branch(route),
    // Saving a reply to Library, and removing it again.
    findResponseBookmark: () => savedReply,
    saveToLibrary: () => {
      savedReply = "77777777-7777-4777-8777-777777777777";
      return { id: savedReply };
    },
    deleteLibraryItem: () => {
      savedReply = null;
      return { ok: true };
    },
  };
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const name = (resolveFixtureFunctionName(id) ?? "").split("_")[0];
    const answer = serverFunctions[name];
    if (!answer) return route.fallback();
    return route.fulfill({ json: { result: await answer(route), context: {} } });
  });

  let exportJob: Record<string, unknown> | null = null;
  resets.set(page, () => {
    savedReply = null;
    family = null;
    exportJob = null;
  });
  const addresses: Record<string, (route: Route) => unknown | Promise<unknown>> = {
    // Nothing waits to sync between devices.
    "GET /api/work/sync": () => ({
      savedRecords: [],
      recentItems: [],
      nextCursor: 0,
      currentVersion: 0,
      hasMore: false,
    }),
    // No saved memory yet; turning it off or deleting it succeeds.
    "GET /api/memory": (route) =>
      new URL(route.request().url()).searchParams.get("accountSummary") === "1"
        ? { text: "", version: null, sourceId: null }
        : { memories: [] },
    "POST /api/memory": () => ({ ok: true }),
    "DELETE /api/memory": () => ({ ok: true }),
    // Push notifications aren't set up on the review server.
    "GET /api/push": () => ({
      ready: false,
      publicKey: null,
      preferenceRevision: 0,
      quietHours: null,
      devices: [],
    }),
    // Every account email at its default.
    "GET /api/account/email-preferences": () => ({
      preferences: Object.fromEntries(
        ACCOUNT_EMAIL_EVENTS.map((event) => [event.key, event.defaultEnabled]),
      ),
    }),
    "PATCH /api/account/email-preferences": (route) => ({
      preferences: {
        ...Object.fromEntries(
          ACCOUNT_EMAIL_EVENTS.map((event) => [event.key, event.defaultEnabled]),
        ),
        ...(route.request().postDataJSON() as { preferences?: object } | null)?.preferences,
      },
    }),
    // Voice can turn speech into text, as on a plan without spoken replies.
    "GET /api/voice": () => ({
      configured: true,
      stt: true,
      tts: false,
      sts: false,
      conversation: false,
      voices: [],
      defaultVoiceId: null,
    }),
    // A reply, streamed as the model's answer is.
    "POST /api/chat": () => ({
      fulfill: {
        contentType: "text/event-stream",
        body: 'data: {"choices":[{"delta":{"content":"Here is a short review reply."}}]}\n\ndata: [DONE]\n\n',
      },
    }),
    // A title for a new chat, from its first messages.
    "POST /api/title": () => ({ title: "Review chat" }),
    // Read aloud plays the reply.
    "POST /api/speech": () => ({ fulfill: { contentType: "audio/mpeg", body: silence } }),
    // The account isn't scheduled for deletion.
    "GET /api/account": () => ({ state: "active", scheduledAt: null, recoverUntil: null }),
    // No connected accounts, and none set up on the review server.
    "GET /api/integrations/accounts": () => ({ configuredProviders: [], accounts: [] }),
    // No trusted contacts, with the feature off as it is in the site's
    // settings.
    "GET /api/trusted-contacts": (route) => ({
      enabled: false,
      policyVersion: TRUSTED_CONTACT_POLICY_VERSION,
      active: [],
      history: [],
      blocked: [],
      blockPage: Number(new URL(route.request().url()).searchParams.get("blockPage") ?? 0),
      moreBlocked: false,
      notificationDelivery: "in_app_only",
    }),
    // No shared links yet; sharing makes one.
    "GET /api/chat-share": () => ({ links: [] }),
    "POST /api/chat-share": () => ({
      id: "review-share",
      path: `/share/${"a".repeat(64)}`,
    }),
    // The cloud browser asks before visiting any site.
    "GET /api/work/browser": () => ({
      rules: { sites: [] },
      readiness: {
        available: true,
        origins: [],
        siteRulesEnforced: true,
        publicWeb: true,
        chatAvailable: true,
      },
    }),
    // An export starts and waits in line, as a new one does.
    "GET /api/account/export": () => ({ job: exportJob }),
    "POST /api/account/export": () => {
      exportJob = {
        id: "3c1f6a52-8f3e-4c2b-9d7e-2a4b5c6d7e8f",
        status: "queued",
        requestedAt: now(),
        completedAt: null,
        expiresAt: null,
        sizeBytes: null,
        failureCode: null,
        downloadable: false,
        cleanupPending: false,
      };
      return { fulfill: { status: 202, json: { job: exportJob } } };
    },
    // Canceling a queued export marks it canceled.
    "DELETE /api/account/export": () => {
      exportJob = exportJob && { ...exportJob, status: "canceled" };
      return { job: exportJob };
    },
  };
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const url = new URL(route.request().url());
      const answer = addresses[`${route.request().method()} ${url.pathname}`];
      // The shared fixture lists exports only for a request with no query.
      if (!answer || (url.pathname === "/api/account/export" && url.search))
        return route.fallback();
      const value = await answer(route);
      // An answer that needs more than JSON, like a stream or a status,
      // gives the whole response under "fulfill".
      return value && typeof value === "object" && "fulfill" in value
        ? route.fulfill((value as { fulfill: Parameters<Route["fulfill"]>[0] }).fulfill)
        : route.fulfill({ json: value });
    },
  );
}
