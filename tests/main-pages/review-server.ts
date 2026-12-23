import type { Page, Route } from "@playwright/test";
import { fromJSON } from "seroval";
import {
  DEFAULT_ACCOUNT_EMAIL_PREFERENCES,
  parseAccountEmailPreferencePatch,
} from "../../src/lib/account-email-preferences.mjs";
import { normalizeQuietHours } from "../../src/lib/pwa/push-policy.mjs";
import { TRUSTED_CONTACT_POLICY_VERSION } from "../../src/lib/trusted-contact-policy.mjs";
import { chatA, chatB, owner } from "../e2e/actual-app-fixture";
import { reviewProject } from "../e2e/core-app-fixture";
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
  // The test browser blocks service workers, and Playwright's block makes
  // registering one resolve with nothing, so the app waits its own 15
  // seconds for a worker that never starts before Notifications shows its
  // settings. Refuse the registration instead, as a browser without worker
  // support does; the app then shows the same settings straight away.
  await page.addInitScript(() => {
    if (!("serviceWorker" in navigator)) return;
    const refuse = () =>
      Promise.reject(new DOMException("Service workers are off in this browser.", "SecurityError"));
    // A setter that keeps it, so the block's own later assignment can't
    // replace it, and doesn't throw in strict code either.
    Object.defineProperty(navigator.serviceWorker, "register", {
      configurable: true,
      get: () => refuse,
      set: () => undefined,
    });
  });
  let savedReply: string | null = null;
  let family: {
    group: { id: string; name: string; owner_id: string; created_at: string };
    invites: Record<string, unknown>[];
  } | null = null;
  // Server functions send their input encoded by seroval; the few fields
  // answered back, like a branch's chat or a saved name, are read by name.
  const input = (route: Route): Record<string, unknown> => {
    try {
      const request = route.request();
      const payload =
        request.method() === "GET"
          ? new URL(request.url()).searchParams.get("payload")
          : request.postData();
      const sent = fromJSON(JSON.parse(payload ?? "")) as {
        data?: Record<string, unknown>;
      } | null;
      return sent?.data && typeof sent.data === "object" ? sent.data : {};
    } catch {
      return {};
    }
  };
  const field = (route: Route, name: string) => {
    const value = input(route)[name];
    return typeof value === "string" ? value : null;
  };
  // The connector the account sends in for the directory, once saved.
  let submission: Record<string, unknown> | null = null;
  // Project comments posted during the review, newest last, as the server
  // keeps them; and the project's shared notes.
  let comments: Record<string, unknown>[] = [];
  let note = { project_id: reviewProject.id, content: "", revision: 0 };
  const rules = new Map<
    string,
    { id: string; chatId: string; instructions: string; enabled: boolean; updatedAt: string }
  >();
  // The empty second chat has a saved rule to edit or clear. Restore it
  // whenever a new control starts from the original account state.
  const resetRules = () => {
    rules.clear();
    rules.set(chatB, {
      id: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
      chatId: chatB,
      instructions: "Keep summaries brief.",
      enabled: true,
      updatedAt: now(),
    });
  };
  resetRules();
  let imported: { title: string; messages: unknown[] } | null = null;
  let tasks = 0;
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
    // Making a project brings the account to it; the review account's one
    // project stands in for the new one.
    createProject: () => ({ id: reviewProject.id }),
    // Renaming, sharing and deleting a project succeed.
    updateProject: () => ({ ok: true }),
    deleteProject: () => ({ ok: true }),
    inviteMember: () => ({ id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b", auto_accepted: false }),
    // The project's chat, and a new one in its place.
    importChatToProject: (route) => {
      const sent = input(route);
      if (
        sent.project_id !== reviewProject.id ||
        typeof sent.title !== "string" ||
        !sent.title.trim() ||
        !Array.isArray(sent.messages)
      )
        throw new Error("Expected a titled chat and messages for the review project");
      imported = { title: sent.title, messages: sent.messages };
      return { id: chatA };
    },
    getProjectChat: () => ({
      id: chatA,
      project_id: reviewProject.id,
      title: imported?.title ?? "Composer review chat",
      updated_at: reviewProject.updated_at,
      created_by: owner,
      snapshot: {
        messages: imported?.messages ?? [
          { role: "user", content: "Draft a release checklist." },
          { role: "assistant", content: "Review the draft, check it, and record the result." },
        ],
      },
    }),
    createProjectChat: () => ({ id: chatA }),
    // A task added to the project comes back as saved.
    createTask: (route) => {
      tasks += 1;
      return {
        id: `9a8b7c6d-5e4f-4a3b-8c2d-${String(tasks).padStart(12, "0")}`,
        project_id: reviewProject.id,
        title: field(route, "title") ?? "Review task",
        status: "todo",
        due_date: null,
        position: tasks,
        completed_at: null,
        created_by: owner,
        created_at: now(),
        updated_at: now(),
      };
    },
    // A Library item's new title is kept.
    renameLibrarySavedItem: (route) => ({
      id: field(route, "id"),
      title: field(route, "title")?.trim(),
      updated_at: now(),
      content_generation: field(route, "generation"),
    }),
    // The connectors the account has sent in for the directory, and no
    // review queue.
    listConnectorSubmissions: () => ({
      own: submission ? [submission] : [],
      queue: [],
      reviewer: false,
    }),
    // A public repository with a readable manifest, as the check finds it.
    checkConnectorSource: () => ({ label: "Manifest verified", reference: "a".repeat(40) }),
    // A draft is saved, and sending it in marks it for review.
    saveConnectorSubmission: (route) => {
      const sent = input(route);
      submission = {
        id: sent.id,
        status: "draft",
        revision: Math.max(0, Number(sent.revision ?? -1) + 1),
        details: sent.details,
        review_note: null,
        updated_at: now(),
      };
      return submission;
    },
    submitConnectorForReview: () => {
      submission = submission && { ...submission, status: "submitted", updated_at: now() };
      return submission;
    },
    // A chat's own rules are kept as written.
    getChatCustomRules: (route) => {
      const chatId = field(route, "chatId");
      if (!chatId) throw new Error("Missing chat id when loading rules");
      return rules.get(chatId) ?? null;
    },
    resetChatCustomRules: (route) => {
      const chatId = field(route, "chatId");
      if (!chatId) throw new Error("Missing chat id when clearing rules");
      if (!rules.delete(chatId)) throw new Error("There were no saved rules for this chat.");
      return { ok: true };
    },
    saveChatCustomRules: (route) => {
      const sent = input(route);
      if (typeof sent.chatId !== "string" || !sent.chatId)
        throw new Error("Missing chat id when saving rules");
      const saved = {
        id: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
        chatId: sent.chatId,
        instructions: typeof sent.instructions === "string" ? sent.instructions : "",
        enabled: sent.enabled !== false,
        updatedAt: now(),
      };
      rules.set(saved.chatId, saved);
      return saved;
    },
    // No files pinned to the chat.
    resolvePinnedContext: (route) => ({
      items: [],
      usedChars: 0,
      totalBudget: Number(input(route).totalChars ?? 0) || 0,
      truncatedCount: 0,
      skippedCount: 0,
      truncated: false,
    }),
    // A project chat's messages are saved, and the chat can be deleted.
    saveProjectChat: () => ({ ok: true }),
    deleteProjectChat: () => ({ ok: true }),
  };
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const name = (resolveFixtureFunctionName(id) ?? "").split("_")[0];
    const answer = serverFunctions[name];
    if (!answer) return route.fallback();
    return route.fulfill({ json: { result: await answer(route), context: {} } });
  });

  let exportJob: Record<string, unknown> | null = null;
  // Push notifications: quiet hours and their revision, as the database
  // keeps them for the account.
  let push = {
    preferenceRevision: 0,
    quietHours: null as { start: string; end: string; timeZone: string } | null,
  };
  // The account's email choices, as last saved.
  let emails: Record<string, boolean> = { ...DEFAULT_ACCOUNT_EMAIL_PREFERENCES };
  resets.set(page, () => {
    savedReply = null;
    resetRules();
    imported = null;
    family = null;
    exportJob = null;
    comments = [];
    note = { project_id: reviewProject.id, content: "", revision: 0 };
    submission = null;
    push = { preferenceRevision: 0, quietHours: null };
    emails = { ...DEFAULT_ACCOUNT_EMAIL_PREFERENCES };
  });
  // Shared project notes and comments, as the database's collaboration
  // function answers them; anything else it is asked goes on as before.
  await page.route("**/rest/v1/rpc/collaboration_rpc", (route) => {
    const { p_operation: operation, p_data: data } = (route.request().postDataJSON() ?? {}) as {
      p_operation?: string;
      p_data?: Record<string, unknown>;
    };
    const answers: Record<string, () => unknown> = {
      note_get: () => note,
      note_save: () => {
        note = { ...note, content: String(data?.content ?? ""), revision: note.revision + 1 };
        return note;
      },
      project_comments: () => comments,
      project_comment: () => {
        comments = [
          ...comments.filter((comment) => comment.id !== data?.commentId),
          {
            id: data?.commentId,
            project_id: reviewProject.id,
            author_id: owner,
            body: data?.body,
            anchor: data?.anchor ?? null,
            mentions: data?.mentions ?? [],
            created_at: now(),
            updated_at: now(),
          },
        ];
        return comments;
      },
      project_comment_delete: () => {
        comments = comments.filter((comment) => comment.id !== data?.commentId);
        return comments;
      },
      presence: () => ({ peers: 0 }),
      leave: () => null,
    };
    const answer = operation ? answers[operation] : undefined;
    return answer ? route.fulfill({ json: answer() }) : route.fallback();
  });
  // Google's own sign-in page, reached from Connect; the review goes no
  // further than showing it.
  await page.route("https://accounts.google.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Sign in with Google</title><h1>Sign in with Google</h1>",
    }),
  );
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
    // Push notifications aren't set up on the review server, so no browser
    // is subscribed; quiet hours can still be saved.
    "GET /api/push": () => ({
      ready: false,
      publicKey: null,
      androidReady: false,
      appleReady: false,
      preferenceRevision: push.preferenceRevision,
      quietHours: push.quietHours,
      devices: [],
    }),
    // Each change the app's settings send, answered as /api/push does.
    "POST /api/push": (route) => {
      const sent = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
      const failed = (status: number, error: string) => ({ fulfill: { status, json: { error } } });
      if (typeof sent.expectedUserId !== "string") return failed(400, "push_invalid_request");
      if (sent.expectedUserId !== owner) return failed(409, "account_changed");
      if (sent.action === "preferences") {
        if (!Number.isSafeInteger(sent.expectedRevision) || Number(sent.expectedRevision) < 0)
          return failed(400, "push_invalid_request");
        // Saved over a newer change, or with hours the server refuses.
        if (sent.expectedRevision !== push.preferenceRevision)
          return failed(503, "push_change_unavailable");
        let quietHours;
        try {
          quietHours = normalizeQuietHours(sent.quietHours);
        } catch {
          return failed(503, "push_change_unavailable");
        }
        push = { preferenceRevision: push.preferenceRevision + 1, quietHours };
        return { ok: true };
      }
      // No browser can subscribe while push isn't set up, and there is no
      // subscribed device to turn off; the server refuses both.
      if (
        ["subscribe", "subscribe_android", "subscribe_apple", "revoke"].includes(
          String(sent.action),
        )
      )
        return failed(503, "push_change_unavailable");
      return failed(400, "push_invalid_request");
    },
    // A device's own sign-out from push, which finds nothing to turn off.
    "POST /api/push/revoke-device": () => ({ ok: true }),
    // Every account email at its default until one is changed. The app
    // takes only an answer marked version 1, as the server sends it.
    "GET /api/account/email-preferences": () => ({ version: 1, preferences: emails }),
    "PATCH /api/account/email-preferences": (route) => {
      const patch = parseAccountEmailPreferencePatch(
        (route.request().postDataJSON() as { preferences?: unknown } | null)?.preferences,
      );
      if (!patch) return { fulfill: { status: 400, json: { error: "Invalid preferences." } } };
      emails = { ...emails, ...patch };
      return { version: 1, preferences: emails };
    },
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
    // Connecting a Google account starts at Google's sign-in page.
    "GET /api/google/auth": (route) => ({
      url: `https://accounts.google.com/o/oauth2/v2/auth?client_id=review&scope=openid&state=${
        new URL(route.request().url()).searchParams.get("connector") ?? "gmail"
      }`,
    }),
    // Bank connections aren't set up on the review server.
    "GET /api/finances/manage": () => ({ configured: false, connections: [] }),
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
