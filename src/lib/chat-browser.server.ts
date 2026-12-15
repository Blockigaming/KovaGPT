import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Frame, Page } from "playwright";
import { RealtimeClient, type SupabaseClient } from "@supabase/supabase-js";
import { BrowserRuntime } from "@/browser-runtime/runtime";
import type { AuthedCaller } from "@/lib/api-auth.server";
import { readBrowserCapacity } from "@/lib/browserbase-capacity.server.mjs";
import { readCloudBrowserRules } from "@/lib/cloud-browser-preferences.server.mjs";
import { assertCloudBrowserDestination } from "@/lib/cloud-browser-rules.mjs";
import { CLOUD_BROWSER_DAILY_LIMIT_MESSAGE } from "@/lib/chat-browser-policy.mjs";
import { ChatPreflightError } from "@/lib/chat-preflight.server.mjs";
import {
  ChatBrowserRelay,
  maxBrowserFrameBytes,
  type BrowserResumeEvidence,
} from "@/lib/chat-browser-relay.server";
import {
  canResumeBrowserPage,
  consumeBrowserLinkGrant,
  consumeBrowserDisclosureGrant,
  issueBrowserLinkGrant,
  openBrowserDisclosure,
  readableBrowserLink,
  visibleBrowserPageLinks,
  visibleBrowserPageDisclosures,
  visibleBrowserPageText,
  type BrowserLinkGrant,
} from "@/lib/chat-browser-resume";
import { deviceLoginMarker, offeredDeviceLogin } from "@/lib/chat-browser-passkey";
import { browserIdentityLink, createBrowserIdentityScope } from "@/lib/chat-browser-identity";
import { createChatBrowserPopupScope } from "@/lib/chat-browser-popup";
import {
  createChatBrowserNetwork,
  isTurnstileFrame,
  observeChatBrowserPopup,
  privateBrowserInput,
  restrictChatBrowserTransports,
  sealChatBrowserNetwork,
  setChatBrowserScripts,
  type BrowserNetworkState,
} from "@/lib/chat-browser-network";
import {
  manageCloudBrowserTabs,
  resolveCloudBrowserPath,
  setCloudPageLifecycle,
  transitionCloudBrowserPages,
  type CloudBrowserControl,
  type CloudBrowserResumeAction,
  type CloudBrowserFrame,
} from "@/lib/cloud-browser-control";

type BrowserTier = "free" | "plus" | "pro";
type BrowserClaim =
  { status: "waiting" | "daily_limit" } | { status: "admitted"; deadline: string | null };
type Preview = { preview_jpeg: string | null; preview_expires_at: string | null };
type BrowserDatabase = {
  public: {
    Tables: {
      browserbase_queue: {
        Row: Preview & {
          owner_id: string;
          request_id: string;
          claimed: boolean;
          expires_at: string;
          quota_reserved_ms: number | null;
        };
        Insert: never;
        Update: Partial<Preview>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      claim_browserbase_slot_with_quota: {
        Args: { p_owner: string; p_request: string; p_tier: BrowserTier; p_capacity: number };
        Returns: BrowserClaim;
      };
      release_browserbase_slot_with_quota: {
        Args: { p_owner: string; p_request: string; p_opened: boolean };
        Returns: undefined;
      };
    };
  };
};
const database = (caller: AuthedCaller) =>
  caller.supabaseAdmin as unknown as SupabaseClient<BrowserDatabase>;
type ActiveChatBrowser = {
  requestId: string;
  sessionId: string;
  page: Page;
  origin: string;
  identity: ReturnType<typeof createBrowserIdentityScope>;
  takeover: boolean;
  privateAuth?: boolean;
  popupScope?: ReturnType<typeof createChatBrowserPopupScope>;
  popup?: { page: Page; opener: Page; openerTabId: string; tabId?: string };
  popupCallback?: BrowserNetworkState["popupCallback"];
  pendingEmbedding?: { frame: Frame; ownerUrl: string; id: string };
  embeddedIdentity?: BrowserNetworkState["embeddedIdentity"];
  privateInputFrame?: Frame;
  privateInputPending?: boolean;
  sharedLinks?: BrowserLinkGrant;
  readNavigation?: string;
  busy: boolean;
  sleeping?: boolean;
  frame?: CloudBrowserFrame;
  controls: AbortController;
  supabaseAdmin: AuthedCaller["supabaseAdmin"];
};

const active = new Map<string, ActiveChatBrowser>();
let browserRelay: ChatBrowserRelay | undefined;
let browserRuntime: BrowserRuntime | undefined;

function getBrowserRelay() {
  if (browserRelay) return browserRelay;
  const url = process.env.SUPABASE_URL;
  const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !publicKey || !serviceKey) return undefined;
  const client = new RealtimeClient(`${url.replace(/\/$/u, "")}/realtime/v1`, {
    params: { apikey: publicKey },
    timeout: 2000,
  });
  browserRelay = new ChatBrowserRelay(client, serviceKey, (ownerId, requestId) => {
    const session = active.get(ownerId);
    if (session?.requestId !== requestId) return undefined;
    return async (action) => {
      try {
        if (
          action.kind === "resume" ||
          action.kind === "read-link" ||
          action.kind === "read-control"
        ) {
          return { evidence: await readLocalBrowserEvidence(ownerId, session, action) };
        }
        return { frame: await controlLocalChatBrowser(ownerId, session, action) };
      } catch (error) {
        if (error instanceof ChatPreflightError) {
          return { error: { code: error.code, message: error.message, status: error.status } };
        }
        return {
          error: {
            code: "cloud_browser_control_unavailable",
            message: "Cloud Browser could not complete that action.",
            status: 503,
          },
        };
      }
    };
  });
  return browserRelay;
}

function getBrowserRuntime() {
  return (browserRuntime ??= new BrowserRuntime({
    artifactRoot: join(tmpdir(), `kova-chat-browser-${randomUUID()}`),
    auditSink: {
      async append() {},
      async list() {
        return [];
      },
    },
  }));
}

export function chatBrowserFailure(code: string, publicMessage: string, status = 503) {
  return new ChatPreflightError({
    stage: "cloud_browser",
    code,
    status,
    retryable: status === 503 || (status === 429 && code !== "cloud_browser_daily_limit"),
    publicMessage,
  });
}

type ChatBrowserInput = {
  caller: AuthedCaller;
  tier: BrowserTier;
  chatId?: string;
  url: URL;
  signal: AbortSignal;
};

export async function readChatBrowserPage(input: ChatBrowserInput) {
  const { browser, title, content } = await openChatBrowser(input, false);
  if (title === undefined || content === undefined) throw new Error("Missing browser evidence");
  return { browser, title, content };
}

export async function openManualChatBrowser(input: ChatBrowserInput) {
  const { browser, frame } = await openChatBrowser(input, true);
  return { browser, frame };
}

async function openChatBrowser(
  { caller, tier, chatId, url, signal }: ChatBrowserInput,
  manual: boolean,
) {
  const userId = caller.userId;
  const apiKey = process.env.BROWSERBASE_API_KEY?.trim();
  const projectId = process.env.BROWSERBASE_PROJECT_ID?.trim();
  const isolatedChromiumPath = process.env.KOVA_CHAT_BROWSER_ISOLATED_CHROMIUM_PATH?.trim();
  const unavailable = () =>
    chatBrowserFailure(
      "cloud_browser_unavailable",
      "Cloud Browser is temporarily unavailable. Try again shortly.",
    );
  if (!isolatedChromiumPath && (!apiKey || !projectId)) throw unavailable();
  const db = database(caller);
  const runtime = getBrowserRuntime();
  const requestId = randomUUID();
  let sessionId: string | undefined;
  let queued = false;
  let opened = false;
  const release = async () => {
    const current = active.get(userId);
    if (current?.sessionId === sessionId && current) {
      current.controls.abort();
      active.delete(userId);
    }
    await db
      .rpc("release_browserbase_slot_with_quota", {
        p_owner: userId,
        p_request: requestId,
        p_opened: opened,
      })
      .abortSignal(AbortSignal.timeout(4000));
  };
  try {
    const rules = await readCloudBrowserRules(caller.supabaseAdmin, userId);
    try {
      assertCloudBrowserDestination(rules, url.href);
    } catch {
      throw chatBrowserFailure(
        "cloud_browser_site_denied",
        "This site is blocked in your Cloud Browser settings.",
        403,
      );
    }
    const capacity = isolatedChromiumPath
      ? 1
      : await readBrowserCapacity({ projectId: projectId!, apiKey: apiKey! });
    signal.throwIfAborted();
    if (capacity === 0) throw unavailable();
    const previous = active.get(userId);
    if (previous?.takeover)
      throw chatBrowserFailure(
        "cloud_browser_under_your_control",
        "Return control in Cloud Browser before starting another browser task.",
        409,
      );
    if (previous) await runtime.closeSession(previous.sessionId, userId).catch(() => undefined);
    const waitUntil = Date.now() + 8000;
    let hardExpiresAt: number | undefined;
    while (true) {
      signal.throwIfAborted();
      queued = true;
      const claim = await db
        .rpc("claim_browserbase_slot_with_quota", {
          p_owner: userId,
          p_request: requestId,
          p_tier: tier,
          p_capacity: capacity,
        })
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(4000)]));
      if (claim.error || !claim.data) throw unavailable();
      if (claim.data.status === "daily_limit") {
        throw chatBrowserFailure(
          "cloud_browser_daily_limit",
          CLOUD_BROWSER_DAILY_LIMIT_MESSAGE,
          429,
        );
      }
      if (claim.data.status === "admitted") {
        if (tier !== "pro") {
          hardExpiresAt = Date.parse(claim.data.deadline ?? "");
          if (!Number.isFinite(hardExpiresAt)) throw unavailable();
        }
        break;
      }
      if (Date.now() >= waitUntil) {
        throw chatBrowserFailure(
          "cloud_browser_busy",
          "Cloud Browser is busy. Try again shortly.",
          429,
        );
      }
      await delay(550, undefined, { signal });
    }
    const descriptor = await runtime.createSession({
      isolatedChromiumPath,
      ownerId: userId,
      workspaceId: chatId ?? requestId,
      chatId,
      readOnly: true,
      ownerControlledScripts: true,
      hardExpiresAt,
      permissions: {
        grants: ["navigate", "dom_snapshot", "screenshot"],
        allowedOrigins: [url.origin],
      },
      onClosed: release,
    });
    sessionId = descriptor.id;
    opened = true;
    signal.throwIfAborted();
    const { context } = runtime.sessions.get(sessionId, userId, false);
    const popupScope = isolatedChromiumPath ? createChatBrowserPopupScope(context) : undefined;
    // Owner sign-in keeps its cookie context while every request still crosses
    // the public-address/DNS-pinned broker. Initial and resumed pages are read-only.
    const identity = createBrowserIdentityScope(url.origin);
    let loading = true;
    // Initial page requests reach these callbacks before the active session exists.
    let interactive: ActiveChatBrowser | undefined = undefined;
    const controls = new AbortController();
    const browserSignal = () => {
      if (loading) return signal;
      if (
        interactive &&
        (interactive.takeover || interactive.readNavigation) &&
        !interactive.sleeping &&
        active.get(userId) === interactive
      )
        return interactive.controls.signal;
      throw new Error("browser_request_denied");
    };
    await context.addInitScript(restrictChatBrowserTransports);
    await context.route(
      "**/*",
      createChatBrowserNetwork({
        state: () => ({
          loading,
          origin: url.origin,
          identity,
          takeover: false,
          busy: false,
          ...interactive,
        }),
        signal: browserSignal,
        holdPopup: popupScope?.holdRequest,
        allowPopups: (page, target) =>
          Boolean(
            popupScope &&
            !interactive?.popup &&
            interactive?.page === page &&
            target.origin === url.origin,
          ),
        reviewIdentityFrame: popupScope
          ? (frame, target) => {
              if (
                !interactive ||
                interactive.popup ||
                interactive.identity.pending ||
                (interactive.embeddedIdentity &&
                  !interactive.embeddedIdentity.frame.isDetached()) ||
                frame.page() !== interactive.page ||
                (!interactive.identity.canStagePopupLink(url.origin, target) &&
                  !isTurnstileFrame(target))
              )
                return;
              const id = randomUUID();
              interactive.identity.stage({ id, sourceOrigin: url.origin, target });
              interactive.pendingEmbedding = { frame, ownerUrl: interactive.page.url(), id };
            }
          : undefined,
        authorizeDestination: async (destination) => {
          const rules = await readCloudBrowserRules(caller.supabaseAdmin, userId);
          assertCloudBrowserDestination(rules, destination);
          if (!loading && interactive) runtime.sessions.get(interactive.sessionId, userId, false);
        },
        didSubmit: () => {
          if (interactive) {
            interactive.privateInputPending = false;
            interactive.privateInputFrame = undefined;
          }
        },
      }),
    );
    await context.routeWebSocket("**/*", (socket) => socket.close());
    const tab = await (popupScope
      ? popupScope.createTab(() => runtime.createTab(descriptor.id, userId))
      : runtime.createTab(sessionId, userId));
    await sealChatBrowserNetwork(
      runtime.sessions.get(sessionId, userId, false).tabs.get(tab.id)!.page,
    );
    await runtime.openUrl(sessionId, userId, tab.id, url.href, 12_000);
    const session = runtime.sessions.get(sessionId, userId);
    const page = session.tabs.get(tab.id)!.page;
    await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => undefined);
    const { expiresAt } = session.descriptor;
    interactive = {
      requestId,
      sessionId,
      page,
      origin: url.origin,
      identity,
      popupScope,
      takeover: false,
      busy: false,
      controls,
      supabaseAdmin: caller.supabaseAdmin,
    };
    active.set(userId, interactive);
    getBrowserRelay();
    const browser = {
      sessionId: requestId,
      observedAt: Date.now(),
      expiresAt: Date.parse(expiresAt),
      tabCount: 1,
      hostname: url.hostname,
      previewPath: `/api/browser/preview/${requestId}`,
    };
    if (manual) {
      loading = false;
      const frame = await controlLocalChatBrowser(userId, interactive, { kind: "takeover" });
      signal.throwIfAborted();
      if (!frame) throw unavailable();
      return { browser, frame };
    }

    const authenticationFields = page.locator(privateBrowserInput).filter({ visible: true });
    const requiresSignIn =
      Boolean(identity.pending) ||
      (await page.locator(deviceLoginMarker).count()) > 0 ||
      (await authenticationFields.count()) > 0 ||
      (await page.locator('form input[type="email"], input[autocomplete="username"]').count()) >
        0 ||
      /(?:^|\/)(?:auth|login|signin|sign-in|sso)(?:\/|$)/i.test(new URL(page.url()).pathname);
    if (requiresSignIn) {
      // The handoff only carries session metadata. Never snapshot the sign-in
      // form or include surrounding text (which can contain account identifiers).
      signal.throwIfAborted();
      runtime.sessions.get(sessionId, userId, false);
      loading = false;
      return {
        browser: { ...browser, requiresSignIn: true },
        title: "Sign-in required",
        content: "The website requests authentication. Use the Cloud Browser handoff.",
      };
    }

    const content = await page.locator("body").evaluate(visibleBrowserPageText, undefined, {
      timeout: 2500,
    });
    if (!content && (await page.locator("script").count()) > 0) {
      signal.throwIfAborted();
      loading = false;
      return {
        browser: { ...browser, requiresSignIn: true },
        title: "Interaction required",
        content:
          "This website needs interactive access. Use Take control to load it and sign in if needed.",
      };
    }
    if (!content)
      throw chatBrowserFailure(
        "cloud_browser_empty_page",
        "Cloud Browser could not read text from that page.",
      );
    const title = (await page.title()).slice(0, 180);
    const jpeg = (await page.screenshot({ type: "jpeg", quality: 60, timeout: 3500 })).toString(
      "base64",
    );
    signal.throwIfAborted();
    const saved = await db
      .from("browserbase_queue")
      .update({ preview_jpeg: jpeg, preview_expires_at: expiresAt })
      .eq("owner_id", userId)
      .eq("request_id", requestId)
      .eq("claimed", true)
      .select("request_id")
      .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(4000)]))
      .maybeSingle();
    if (saved.error || !saved.data) throw unavailable();
    signal.throwIfAborted();
    runtime.sessions.get(sessionId, userId, false);
    loading = false;
    return {
      browser,
      title,
      content,
    };
  } catch (error) {
    if (sessionId) await runtime.closeSession(sessionId, userId).catch(() => undefined);
    else if (queued) await release().catch(() => undefined);
    if (signal.aborted) signal.throwIfAborted();
    if (error instanceof ChatPreflightError) throw error;
    throw unavailable();
  }
}

export async function controlChatBrowser(
  caller: AuthedCaller,
  requestId: string,
  action: CloudBrowserControl,
): Promise<CloudBrowserFrame | null> {
  const current = active.get(caller.userId);
  if (current?.requestId === requestId)
    return controlLocalChatBrowser(caller.userId, current, action);
  const result = await database(caller)
    .from("browserbase_queue")
    .select("request_id")
    .eq("owner_id", caller.userId)
    .eq("request_id", requestId)
    .eq("claimed", true)
    .gt("expires_at", new Date().toISOString())
    .abortSignal(AbortSignal.timeout(900))
    .maybeSingle();
  if (!result.error && !result.data) throw browserExpired();
  const relay = getBrowserRelay();
  const resumed =
    !result.error && relay
      ? await relay.forward(caller.userId, requestId, action).catch(() => null)
      : null;
  if (!resumed)
    throw chatBrowserFailure(
      "cloud_browser_control_unavailable",
      "Cloud Browser could not complete that action.",
    );
  if ("error" in resumed) {
    const { code, message, status } = resumed.error;
    throw chatBrowserFailure(code, message, status);
  }
  if (!("frame" in resumed)) throw browserExpired();
  return resumed.frame;
}

/** Only the authenticated chat generation route can request a resumed snapshot.
 * The browser control endpoint accepts no evidence-returning action. */
export async function readChatBrowserResumePage(
  caller: AuthedCaller,
  chatId: string,
  requestId: string,
  signal: AbortSignal,
  continuation?: { turnId: string; limit: number },
): Promise<BrowserResumeEvidence> {
  return readChatBrowserEvidence(
    caller,
    requestId,
    { kind: "resume", chatId, ...(continuation ? { continuation } : {}) },
    signal,
  );
}

export async function readChatBrowserLinkedPage(
  caller: AuthedCaller,
  chatId: string,
  requestId: string,
  linkId: string,
  turnId: string,
  signal: AbortSignal,
) {
  return readChatBrowserEvidence(
    caller,
    requestId,
    { kind: "read-link", chatId, linkId, turnId },
    signal,
  );
}

export async function readChatBrowserControlPage(
  caller: AuthedCaller,
  chatId: string,
  requestId: string,
  controlId: string,
  turnId: string,
  signal: AbortSignal,
) {
  return readChatBrowserEvidence(
    caller,
    requestId,
    { kind: "read-control", chatId, controlId, turnId },
    signal,
  );
}

async function readChatBrowserEvidence(
  caller: AuthedCaller,
  requestId: string,
  action: CloudBrowserResumeAction,
  signal: AbortSignal,
): Promise<BrowserResumeEvidence> {
  signal.throwIfAborted();
  const claim = await database(caller)
    .from("browserbase_queue")
    .select("request_id")
    .eq("owner_id", caller.userId)
    .eq("request_id", requestId)
    .eq("claimed", true)
    .gt("expires_at", new Date().toISOString())
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(3000)]))
    .maybeSingle();
  if (claim.error || !claim.data) throw browserExpired();
  const current = active.get(caller.userId);
  if (current?.requestId === requestId) {
    const evidence = await readLocalBrowserEvidence(caller.userId, current, action);
    signal.throwIfAborted();
    return evidence;
  }
  const result = await getBrowserRelay()
    ?.forward(caller.userId, requestId, action)
    .catch(() => null);
  signal.throwIfAborted();
  if (!result)
    throw chatBrowserFailure(
      "cloud_browser_resume_unavailable",
      "Reopen your browser and try again.",
    );
  if ("error" in result)
    throw chatBrowserFailure(result.error.code, result.error.message, result.error.status);
  if (!("evidence" in result)) throw browserExpired();
  return result.evidence;
}

async function readLocalBrowserEvidence(
  ownerId: string,
  current: ActiveChatBrowser,
  action: CloudBrowserResumeAction,
): Promise<BrowserResumeEvidence> {
  if (action.kind === "resume")
    return resumeLocalChatBrowser(ownerId, current, action.chatId, action.continuation);
  if (action.kind === "read-control")
    return readLocalBrowserLink(
      ownerId,
      current,
      action.chatId,
      action.controlId,
      action.turnId,
      true,
    );
  return readLocalBrowserLink(ownerId, current, action.chatId, action.linkId, action.turnId);
}

async function readLocalBrowserLink(
  ownerId: string,
  current: ActiveChatBrowser,
  chatId: string,
  linkId: string,
  turnId: string,
  disclosure = false,
): Promise<BrowserResumeEvidence> {
  const runtime = getBrowserRuntime();
  const session = runtime.sessions.get(current.sessionId, ownerId, false);
  const authorization = (disclosure ? consumeBrowserDisclosureGrant : consumeBrowserLinkGrant)(
    current.sharedLinks,
    turnId,
    current.page.url(),
    linkId,
    Date.now(),
  );
  const target = authorization?.target;
  if (
    !authorization ||
    !target ||
    (!disclosure && readableBrowserLink(current.origin, target) !== target) ||
    current.takeover ||
    current.busy ||
    current.sleeping ||
    current.identity.pending ||
    current.privateInputPending ||
    session.descriptor.chatId !== chatId ||
    active.get(ownerId) !== current ||
    !canResumeBrowserPage({
      actualChatId: session.descriptor.chatId,
      chatId,
      origin: current.origin,
      pageUrl: current.page.url(),
      takeover: true,
      busy: false,
      sleeping: false,
      privateInputPending: false,
    })
  )
    throw chatBrowserFailure(
      "cloud_browser_link_unavailable",
      "This shared page action is unavailable. Take control and share again.",
      409,
    );
  // Consume the entire grant before any network request. Never repeat an uncertain navigation.
  current.sharedLinks = undefined;
  current.busy = true;
  try {
    const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
    assertCloudBrowserDestination(rules, target);
    if (
      active.get(ownerId) !== current ||
      current.page.frames().length !== 1 ||
      (await current.page.locator(deviceLoginMarker).count()) ||
      (await current.page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw new Error("browser_request_denied");
    if (authorization.kind === "disclosure") {
      current.controls.abort();
      await setChatBrowserScripts(current.page, false);
      const control = authorization.disclosure;
      const visible = await current.page.locator("body").evaluate(visibleBrowserPageDisclosures);
      if (!visible.some((item) => item.index === control.index && item.label === control.label))
        throw new Error("browser_request_denied");
      if (
        !(await current.page
          .locator("body details")
          .nth(control.index)
          .evaluate(openBrowserDisclosure, control.label))
      )
        throw new Error("browser_request_denied");
    } else {
      // The new reader document has a script-free CSP. A later owner takeover
      // must reload it privately to restore its interactive UI with the same cookies.
      current.privateAuth = false;
      current.controls = new AbortController();
      current.readNavigation = target;
      const response = await current.page.goto(target, {
        waitUntil: "domcontentloaded",
        timeout: 4500,
      });
      current.controls.abort();
      current.readNavigation = undefined;
      if (!response?.ok()) throw new Error("browser_request_denied");
    }
    if (
      current.page.url() !== target ||
      current.page.frames().length !== 1 ||
      (await current.page.locator(deviceLoginMarker).count()) ||
      (await current.page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw new Error("browser_request_denied");
    const content = await current.page
      .locator("body")
      .evaluate(visibleBrowserPageText, undefined, { timeout: 1500 });
    const live = runtime.sessions.get(current.sessionId, ownerId, false);
    if (
      !content ||
      current.page.url() !== target ||
      active.get(ownerId) !== current ||
      live.descriptor.chatId !== chatId
    )
      throw new Error("browser_request_denied");
    const hostname = new URL(current.origin).hostname;
    let links: { id: string; label: string }[] = [];
    let controls: { id: string; label: string }[] = [];
    if (authorization.remaining > 0) {
      const issued = await collectSharedLinks(
        current,
        turnId,
        authorization.remaining,
        authorization.expiresAt,
        authorization.visited,
        target,
      );
      if (active.get(ownerId) !== current) throw new Error("browser_request_denied");
      current.sharedLinks = issued.grant;
      links = issued.links;
      controls = issued.controls;
    }
    return {
      browser: {
        sessionId: current.requestId,
        tabCount: live.tabs.size,
        observedAt: Date.now(),
        expiresAt: Date.parse(live.descriptor.expiresAt),
        hostname,
        previewPath: `/api/browser/preview/${current.requestId}`,
      },
      title: hostname,
      content,
      links,
      controls,
    };
  } catch {
    throw chatBrowserFailure(
      "cloud_browser_link_unavailable",
      "Kova could not inspect the shared page. Take control to continue.",
      409,
    );
  } finally {
    current.controls.abort();
    current.readNavigation = undefined;
    current.frame = undefined;
    current.busy = false;
  }
}

async function collectSharedLinks(
  current: ActiveChatBrowser,
  turnId: string,
  remaining: number,
  expiresAt: number,
  visited: ReadonlySet<string>,
  source: string,
) {
  const candidates = await current.page
    .locator("body")
    .evaluate(visibleBrowserPageLinks, undefined, { timeout: 1500 });
  const disclosures = await current.page
    .locator("body")
    .evaluate(visibleBrowserPageDisclosures, undefined, { timeout: 1500 });
  if (
    current.page.url() !== source ||
    current.page.frames().length !== 1 ||
    (await current.page.locator(deviceLoginMarker).count()) ||
    (await current.page.locator(privateBrowserInput).filter({ visible: true }).count())
  )
    throw new Error("browser_request_denied");
  return issueBrowserLinkGrant({
    turnId,
    origin: current.origin,
    source,
    remaining,
    expiresAt,
    visited,
    candidates,
    disclosures,
    nextId: randomUUID,
    now: Date.now(),
  });
}

async function resumeLocalChatBrowser(
  ownerId: string,
  current: ActiveChatBrowser,
  chatId: string,
  continuation?: { turnId: string; limit: number },
): Promise<BrowserResumeEvidence> {
  const runtime = getBrowserRuntime();
  let session;
  try {
    session = runtime.sessions.get(current.sessionId, ownerId, false);
  } catch {
    throw browserExpired();
  }
  const cannotResume = () =>
    chatBrowserFailure(
      "cloud_browser_resume_not_ready",
      "Finish signing in, return to the original website, and share the page again.",
      409,
    );
  if (
    current.popup ||
    current.identity.pending ||
    !canResumeBrowserPage({
      actualChatId: session.descriptor.chatId,
      chatId,
      origin: current.origin,
      pageUrl: current.page.url(),
      takeover: current.takeover,
      busy: current.busy,
      sleeping: Boolean(current.sleeping),
      privateInputPending: Boolean(current.privateInputPending),
    })
  )
    throw cannotResume();
  current.busy = true;
  try {
    const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
    try {
      assertCloudBrowserDestination(rules, current.page.url());
    } catch {
      throw chatBrowserFailure("cloud_browser_site_denied", "This site is blocked.", 403);
    }
    const page = current.page;
    const targetPage = page.url();
    if (
      page.frames().length !== 1 ||
      (await page.locator(deviceLoginMarker).count()) ||
      (await page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw cannotResume();

    // Stop all site scripts and the private network lane before evidence escapes
    // the browser. Cookie/storage state stays in this same isolated context.
    current.controls.abort();
    for (const tab of session.tabs.values()) {
      await setChatBrowserScripts(tab.page, false);
      await tab.page.locator("input,textarea,[contenteditable]").evaluateAll((nodes) => {
        for (const node of nodes) {
          if ("value" in node) (node as HTMLInputElement).value = "";
          else node.textContent = "";
        }
      });
    }
    current.takeover = false;
    current.controls.abort();
    current.frame = undefined;
    const content = await page.locator("body").evaluate(visibleBrowserPageText, undefined, {
      timeout: 2500,
    });
    if (
      !content ||
      new URL(page.url()).origin !== current.origin ||
      (await page.locator(deviceLoginMarker).count()) ||
      (await page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw cannotResume();
    const live = runtime.sessions.get(current.sessionId, ownerId, false);
    if (live.descriptor.chatId !== chatId || active.get(ownerId) !== current)
      throw browserExpired();
    current.sharedLinks = undefined;
    let links: { id: string; label: string }[] = [];
    let controls: { id: string; label: string }[] = [];
    if (continuation) {
      const issued = await collectSharedLinks(
        current,
        continuation.turnId,
        continuation.limit,
        Math.min(Date.now() + 90_000, Date.parse(live.descriptor.expiresAt)),
        new Set<string>(),
        targetPage,
      );
      if (active.get(ownerId) !== current) throw cannotResume();
      current.sharedLinks = issued.grant;
      links = issued.links;
      controls = issued.controls;
    }
    const hostname = new URL(current.origin).hostname;
    return {
      browser: {
        sessionId: current.requestId,
        tabCount: live.tabs.size,
        observedAt: Date.now(),
        expiresAt: Date.parse(live.descriptor.expiresAt),
        hostname,
        previewPath: `/api/browser/preview/${current.requestId}`,
      },
      title: hostname,
      content,
      ...(continuation ? { links, controls } : {}),
    };
  } finally {
    current.busy = false;
  }
}

function browserExpired() {
  return chatBrowserFailure("cloud_browser_expired", "This browser session has ended.", 404);
}

async function controlLocalChatBrowser(
  ownerId: string,
  current: ActiveChatBrowser,
  action: CloudBrowserControl,
): Promise<CloudBrowserFrame | null> {
  const runtime = getBrowserRuntime();
  const getSession = (touch = false) => {
    try {
      return runtime.sessions.get(current.sessionId, ownerId, touch);
    } catch {
      throw browserExpired();
    }
  };
  if (action.kind === "release") {
    current.sharedLinks = undefined;
    current.controls.abort();
    await runtime.closeSession(current.sessionId, ownerId).catch(() => undefined);
    return null;
  }
  getSession();
  if (current.busy)
    throw chatBrowserFailure("cloud_browser_busy", "A browser action is in progress.", 409);
  if (action.kind !== "takeover" && !current.takeover)
    throw chatBrowserFailure("cloud_browser_not_in_control", "Take over the browser first.", 409);
  current.busy = true;
  let page = current.page;
  async function activateOwnerPage(
    point: { x: number; y: number } | null,
    activate: () => Promise<void>,
  ) {
    if (!current.privateAuth || current.privateInputPending) return activate();
    const source = page.url();
    const sourceOrigin = new URL(source).origin;
    const stage = (href: string | null) => {
      if (
        current.identity.pending ||
        current.privateInputPending ||
        current.controls.signal.aborted ||
        page.url() !== source
      )
        return false;
      const target = href ? URL.parse(href) : null;
      if (!target || !current.identity.canStagePopupLink(sourceOrigin, target)) return false;
      current.identity.stage({ id: randomUUID(), sourceOrigin, target });
      return true;
    };
    const link = await page.evaluate(browserIdentityLink, point);
    const popupScope = current.popupScope;
    if (popupScope && !current.popup && sourceOrigin === current.origin) {
      const opener = page;
      const session = getSession();
      const openerTabId = session.descriptor.activeTabId;
      if (!openerTabId || session.tabs.size >= 15) return activate();
      let fallback = link;
      const launch = () =>
        observeChatBrowserPopup(opener, activate, (href) => {
          fallback ??= href;
        });
      await popupScope.capture(opener, launch, (candidate, target) => {
        if (!stage(target.href)) return false;
        const popup: NonNullable<ActiveChatBrowser["popup"]> = {
          page: candidate,
          opener,
          openerTabId,
        };
        current.popupCallback = undefined;
        current.popup = popup;
        candidate.once("close", () => {
          if (current.popup !== popup) return;
          current.popup = undefined;
          if (current.popupCallback?.popup === candidate)
            current.popupCallback.expiresAt = Math.min(
              current.popupCallback.expiresAt,
              Date.now() + 5000,
            );
          current.identity.clear();
          current.frame = undefined;
          if (popup.tabId) {
            if (!opener.isClosed() && session.tabs.get(openerTabId)?.page === opener) {
              runtime.switchTab(current.sessionId, ownerId, openerTabId);
              current.page = opener;
            }
            void runtime.closeTab(current.sessionId, ownerId, popup.tabId).catch(() => undefined);
          }
        });
        return true;
      });
      if (!current.popup) stage(fallback);
      return;
    }
    if (stage(link)) return;
    await observeChatBrowserPopup(page, activate, stage);
  }
  function controlledIdentityDocuments() {
    const embedded = current.embeddedIdentity;
    return embedded && !embedded.frame.isDetached() && embedded.ownerUrl === page.url()
      ? [page.mainFrame(), embedded.frame]
      : [page.mainFrame()];
  }

  async function enterPrivateSignIn() {
    if (current.privateAuth) return;
    current.privateAuth = true;
    // JavaScript forms and username-first flows require the private owner lane
    // before a password field exists. Reload only before any owner input.
    current.identity.clear();
    await setChatBrowserScripts(page, true);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 4500 });
  }

  try {
    if (current.sleeping && action.kind !== "wake") {
      if (action.kind === "frame" || action.kind === "takeover" || action.kind === "sleep")
        return current.frame ?? null;
      throw chatBrowserFailure(
        "cloud_browser_sleeping",
        "Wake the Cloud Browser before interacting with it.",
        409,
      );
    }
    if (action.kind === "sleep" || (action.kind === "wake" && current.sleeping)) {
      const session = getSession();
      const sleeping = action.kind === "sleep";
      if (!current.frame) throw browserExpired();
      if (!sleeping) {
        const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
        try {
          assertCloudBrowserDestination(rules, current.origin);
          assertCloudBrowserDestination(rules, current.page.url());
        } catch {
          current.controls.abort();
          await runtime.closeSession(current.sessionId, ownerId).catch(() => undefined);
          throw chatBrowserFailure(
            "cloud_browser_site_denied",
            "This site is blocked in your Cloud Browser settings.",
            403,
          );
        }
      }
      // Block egress during the entire transition. The remote session keeps its
      // existing owner, tab state, capacity reservation, and hard expiration.
      current.sleeping = true;
      current.controls.abort();
      try {
        await transitionCloudBrowserPages(
          session.context.pages(),
          sleeping ? "frozen" : "active",
          async (target, state) => {
            const cdp = await session.context.newCDPSession(target);
            await setCloudPageLifecycle(cdp, state);
          },
          // Allow remote attachment on sleep. Wake still needs time to capture
          // its first frame within the relay deadline.
          sleeping ? 5500 : 3500,
        );
        getSession();
      } catch {
        await runtime.closeSession(current.sessionId, ownerId).catch(() => undefined);
        throw chatBrowserFailure(
          "cloud_browser_lifecycle_failed",
          "Cloud Browser could not safely change its sleep state. This session has ended.",
          404,
        );
      }
      if (sleeping) {
        current.frame = {
          ...current.frame,
          id: randomUUID(),
          jpeg: "",
          sleeping: true,
        };
        return current.frame;
      }
      current.controls = new AbortController();
      current.sleeping = false;
      current.frame = undefined;
      getSession(true);
    } else if (action.kind === "takeover") {
      const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
      try {
        assertCloudBrowserDestination(rules, page.url());
      } catch {
        throw chatBrowserFailure(
          "cloud_browser_site_denied",
          "This site is blocked in your Cloud Browser settings.",
          403,
        );
      }
      getSession(true);
      if (current.controls.signal.aborted) current.controls = new AbortController();
      current.sharedLinks = undefined;
      current.takeover = true;
      await setChatBrowserScripts(page, true);
      await enterPrivateSignIn();
    } else if (
      action.kind === "approve-identity-redirect" ||
      action.kind === "dismiss-identity-redirect"
    ) {
      const pending = current.identity.pending;
      if (
        !pending ||
        pending.id !== action.redirectId ||
        pending.sourceOrigin !== new URL(page.url()).origin ||
        current.privateInputPending
      )
        throw chatBrowserFailure(
          "cloud_browser_identity_changed",
          "The sign-in destination changed. Review the current page again.",
          409,
        );
      const embedding =
        current.pendingEmbedding?.id === pending.id ? current.pendingEmbedding : undefined;
      if (action.kind === "dismiss-identity-redirect") {
        current.pendingEmbedding = undefined;
        current.identity.clear();
        if (current.popup && !current.popup.tabId) await current.popup.page.close();
      } else {
        const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
        const popup = current.popup?.tabId === undefined ? current.popup : undefined;
        try {
          assertCloudBrowserDestination(rules, pending.sourceOrigin);
          assertCloudBrowserDestination(rules, pending.target.href);
          if (
            embedding &&
            (embedding.frame.isDetached() ||
              embedding.frame.parentFrame() !== page.mainFrame() ||
              embedding.ownerUrl !== page.url())
          ) {
            current.pendingEmbedding = undefined;
            current.identity.clear();
            throw browserExpired();
          }
          if (popup) {
            if (popup.opener !== page || popup.page.isClosed()) throw browserExpired();
            await sealChatBrowserNetwork(popup.page);
            const tab = await runtime.attachTab(current.sessionId, ownerId, popup.page);
            if (popup.page.isClosed() || current.popup !== popup) {
              await runtime.closeTab(current.sessionId, ownerId, tab.id);
              runtime.switchTab(current.sessionId, ownerId, popup.openerTabId);
              throw browserExpired();
            }
            popup.tabId = tab.id;
            current.page = popup.page;
            page = popup.page;
          }
          current.identity.approve(action.redirectId, page, Boolean(embedding));
          if (embedding) {
            current.pendingEmbedding = undefined;
            current.embeddedIdentity = {
              frame: embedding.frame,
              ownerUrl: embedding.ownerUrl,
              origin: pending.target.origin,
              entryUrl: pending.target.href,
              interactiveChallenge: isTurnstileFrame(pending.target),
            };
          }
          if (popup)
            current.popupCallback = {
              opener: popup.opener,
              popup: popup.page,
              expiresAt: Date.now() + 5 * 60_000,
            };
        } catch {
          throw chatBrowserFailure(
            "cloud_browser_site_denied",
            "This sign-in destination is blocked or unavailable.",
            409,
          );
        }
        current.privateAuth = true;
        getSession(true);
        try {
          await (embedding?.frame ?? page).goto(pending.target.href, {
            waitUntil: "domcontentloaded",
            timeout: 4500,
          });
        } catch {
          if (embedding?.frame.isDetached()) {
            current.embeddedIdentity = undefined;
          } else if (!popup || !popup.page.isClosed() || current.page !== popup.opener) {
            current.controls.abort();
            await runtime.closeSession(current.sessionId, ownerId).catch(() => undefined);
            throw browserExpired();
          }
          page = current.page;
        }
      }
      current.frame = undefined;
    } else if (action.kind === "frame") {
      const viewport = page.viewportSize();
      if (
        action.width !== undefined &&
        action.height !== undefined &&
        (viewport?.width !== action.width || viewport?.height !== action.height)
      )
        await page.setViewportSize({ width: action.width, height: action.height });
    } else {
      if (current.identity.pending)
        throw chatBrowserFailure(
          "cloud_browser_identity_pending",
          "Approve or dismiss the sign-in destination first.",
          409,
        );
      const session = getSession(true);
      if (
        action.kind === "new-tab" ||
        action.kind === "switch-tab" ||
        action.kind === "close-tab"
      ) {
        const popup = current.popup;
        if (popup && (action.kind !== "close-tab" || action.tabId !== popup.tabId))
          throw chatBrowserFailure(
            "cloud_browser_identity_pending",
            "Finish or close the sign-in window first.",
            409,
          );
        const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
        try {
          assertCloudBrowserDestination(rules, current.origin);
        } catch {
          throw chatBrowserFailure(
            "cloud_browser_site_denied",
            "This site is blocked in your Cloud Browser settings.",
            403,
          );
        }
        const select = (id: string) => {
          const selected = session.tabs.get(id);
          if (!selected || !current.identity.allows(new URL(selected.page.url()).origin))
            throw new Error("cloud_browser_tab_unavailable");
          runtime.switchTab(current.sessionId, ownerId, id);
          page = selected.page;
          current.page = page;
        };
        try {
          const state = await manageCloudBrowserTabs(action, {
            state: () => ({
              tabIds: [...session.tabs.keys()],
              activeTabId: session.descriptor.activeTabId ?? "",
            }),
            create: async () => {
              const create = () => runtime.createTab(current.sessionId, ownerId);
              return (await (current.popupScope ? current.popupScope.createTab(create) : create()))
                .id;
            },
            openHome: async (id) => {
              const created = session.tabs.get(id);
              if (!created) throw browserExpired();
              current.page = created.page;
              await sealChatBrowserNetwork(created.page);
              await runtime.openUrl(current.sessionId, ownerId, id, current.origin, 4500);
              select(id);
            },
            select,
            close: (id) => runtime.closeTab(current.sessionId, ownerId, id),
          });
          const selected = session.tabs.get(state.activeTabId);
          if (!selected) throw browserExpired();
          page = selected.page;
          current.page = page;
          await setChatBrowserScripts(page, true);
          current.frame = undefined;
        } catch (error) {
          if (error instanceof Error && error.message === "cloud_browser_tab_limit")
            throw chatBrowserFailure(
              "cloud_browser_tab_limit",
              "Close a browser tab before opening another.",
              409,
            );
          if (error instanceof Error && error.message === "cloud_browser_last_tab")
            throw chatBrowserFailure(
              "cloud_browser_last_tab",
              "Close the browser workspace to close its last tab.",
              409,
            );
          if (error instanceof Error && error.message === "cloud_browser_tab_unavailable")
            throw chatBrowserFailure(
              "cloud_browser_tab_unavailable",
              "That browser tab is no longer available.",
              409,
            );
          throw error;
        }
      } else if (
        action.kind === "navigate" ||
        action.kind === "back" ||
        action.kind === "forward" ||
        action.kind === "reload"
      ) {
        // Typed addresses stay on the current, explicitly authorized origin.
        // Additional identity origins can only be granted by the review action.
        const pageOrigin = new URL(page.url()).origin;
        const destination =
          action.kind === "navigate"
            ? resolveCloudBrowserPath(pageOrigin, action.path)
            : new URL(page.url());
        if (!destination || !current.identity.allows(destination.origin))
          throw chatBrowserFailure(
            "cloud_browser_site_denied",
            "Cloud Browser stays on the site opened in this chat.",
            403,
          );
        const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
        try {
          assertCloudBrowserDestination(rules, destination.href);
        } catch {
          throw chatBrowserFailure(
            "cloud_browser_site_denied",
            "This site is blocked in your Cloud Browser settings.",
            403,
          );
        }
        const options = { waitUntil: "domcontentloaded" as const, timeout: 4500 };
        current.privateInputPending = false;
        current.privateInputFrame = undefined;
        if (action.kind === "navigate") await page.goto(destination.href, options);
        else if (action.kind === "reload") await page.reload(options);
        else if (action.kind === "back") await page.goBack(options);
        else await page.goForward(options);
        // History can include the initial blank tab. Restore the authorized
        // page rather than issuing an unrelated network request.
        if (page.url() === "about:blank" && action.kind === "back") await page.goForward(options);
      } else if (action.kind === "click" || action.kind === "scroll") {
        const frame = current.frame;
        if (
          !frame ||
          action.frame !== frame.id ||
          action.x >= frame.width ||
          action.y >= frame.height
        )
          return frame ?? null;
        if (action.kind === "click") {
          await activateOwnerPage({ x: action.x, y: action.y }, async () => {
            await page.mouse.click(action.x, action.y);
            await page
              .waitForLoadState("domcontentloaded", { timeout: 3500 })
              .catch(() => undefined);
          });
        } else {
          await page.mouse.move(action.x, action.y);
          await page.mouse.wheel(action.deltaX, action.deltaY);
        }
      } else if (action.kind === "input") {
        for (const document of controlledIdentityDocuments()) {
          const focused = document.locator(privateBrowserInput).and(document.locator(":focus"));
          if (!(await focused.count())) continue;
          if (!current.privateAuth || !current.identity.allows(new URL(document.url()).origin))
            throw chatBrowserFailure(
              "cloud_browser_private_input_unavailable",
              "Take control of the sign-in page before entering private information.",
              422,
            );
          current.privateInputPending = true;
          current.privateInputFrame = document;
          break;
        }
        await page.keyboard.insertText(action.text);
      } else if (action.kind === "key") {
        if (action.key === "Enter")
          await activateOwnerPage(null, async () => {
            await page.keyboard.press(action.key);
            await page
              .waitForLoadState("domcontentloaded", { timeout: 3500 })
              .catch(() => undefined);
          });
        else await page.keyboard.press(action.key);
      }
    }
    if (action.kind !== "frame" && action.kind !== "scroll" && action.kind !== "input")
      await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => undefined);
    page = current.page;
    if (page.isClosed() || !current.identity.allows(new URL(page.url()).origin))
      throw chatBrowserFailure(
        "cloud_browser_site_denied",
        "Cloud Browser stays on the site opened in this chat.",
        403,
      );
    await enterPrivateSignIn();
    const viewport = page.viewportSize();
    if (!viewport) throw browserExpired();
    // Keep owner-entered page state in the browser. Never save these frames in Chat history.
    for (const quality of [55, 32, 16]) {
      const bytes = await page.screenshot({
        type: "jpeg",
        quality,
        timeout: 3500,
        mask: controlledIdentityDocuments().map((document) =>
          document.locator(privateBrowserInput).filter({ visible: true }),
        ),
      });
      if (bytes.length > maxBrowserFrameBytes) continue;
      const live = getSession();
      const activeTabId = live.descriptor.activeTabId;
      const tabIds = [...live.tabs.keys()];
      if (!activeTabId || live.tabs.get(activeTabId)?.page !== page) throw browserExpired();
      const jpeg = bytes.toString("base64");
      const siteOrigin = new URL(page.url()).origin;
      const identityRedirect = current.identity.summary();
      const deviceReviewId = current.identity.deviceReviewId(page, siteOrigin);
      const deviceLogin: CloudBrowserFrame["deviceLogin"] =
        current.takeover &&
        current.privateAuth &&
        !current.privateInputPending &&
        !identityRedirect &&
        !current.embeddedIdentity &&
        ((!current.popup && siteOrigin === current.origin) ||
          (deviceReviewId && (!current.popup || current.popup.page === page)))
          ? ((await offeredDeviceLogin(page, siteOrigin)) ?? "local")
          : undefined;
      if (current.page !== page || new URL(page.url()).origin !== siteOrigin)
        throw browserExpired();
      if (
        current.frame?.jpeg !== jpeg ||
        current.frame.siteOrigin !== siteOrigin ||
        current.frame.deviceReviewId !== deviceReviewId ||
        current.frame.deviceLogin !== deviceLogin ||
        current.frame.identityRedirect?.id !== identityRedirect?.id ||
        current.frame.width !== viewport.width ||
        current.frame.height !== viewport.height ||
        current.frame.activeTabId !== activeTabId ||
        current.frame.tabIds?.join(",") !== tabIds.join(",")
      )
        current.frame = {
          id: randomUUID(),
          jpeg,
          ...viewport,
          tabIds,
          activeTabId,
          siteOrigin,
          deviceLogin,
          deviceReviewId,
          identityRedirect,
        };
      return current.frame;
    }
    throw chatBrowserFailure(
      "cloud_browser_frame_too_large",
      "Cloud Browser could not display this page.",
    );
  } finally {
    current.busy = false;
  }
}

export async function readChatBrowserPreview(caller: AuthedCaller, requestId: string) {
  const result = await database(caller)
    .from("browserbase_queue")
    .select("preview_jpeg")
    .eq("owner_id", caller.userId)
    .eq("request_id", requestId)
    .eq("claimed", true)
    .gt("preview_expires_at", new Date().toISOString())
    .abortSignal(AbortSignal.timeout(5000))
    .maybeSingle();
  return result.error ? null : (result.data?.preview_jpeg ?? null);
}

export async function chatBrowserReadiness(caller: AuthedCaller) {
  const apiKey = process.env.BROWSERBASE_API_KEY?.trim();
  const projectId = process.env.BROWSERBASE_PROJECT_ID?.trim();
  const isolated = process.env.KOVA_CHAT_BROWSER_ISOLATED_CHROMIUM_PATH?.trim();
  if (!isolated && (!apiKey || !projectId)) return false;
  try {
    const [capacity, queue] = await Promise.all([
      isolated
        ? Promise.resolve(1)
        : readBrowserCapacity({ projectId: projectId!, apiKey: apiKey! }),
      database(caller)
        .from("browserbase_queue")
        .select("request_id,quota_reserved_ms")
        .limit(0)
        .abortSignal(AbortSignal.timeout(5000)),
    ]);
    return capacity > 0 && !queue.error;
  } catch {
    return false;
  }
}
