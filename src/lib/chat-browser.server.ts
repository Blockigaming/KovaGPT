import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright";
import { RealtimeClient, type SupabaseClient } from "@supabase/supabase-js";
import { createBrowserEgress } from "../../work-runner/browser-egress.mjs";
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
  issueBrowserLinkGrant,
  readableBrowserLink,
  visibleBrowserPageLinks,
  visibleBrowserPageText,
  type BrowserLinkGrant,
} from "@/lib/chat-browser-resume";
import { createBrowserIdentityScope, reviewBrowserRedirect } from "@/lib/chat-browser-identity";
import {
  manageCloudBrowserTabs,
  resolveCloudBrowserPath,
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
  privateInputPending?: boolean;
  sharedLinks?: BrowserLinkGrant;
  readNavigation?: string;
  busy: boolean;
  sleeping?: boolean;
  frame?: CloudBrowserFrame;
  controls: AbortController;
  supabaseAdmin: AuthedCaller["supabaseAdmin"];
};
const privateBrowserInput =
  'input[type="password"], input[autocomplete~="one-time-code"], input[autocomplete~="current-password"], input[autocomplete~="new-password"]';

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
        if (action.kind === "resume" || action.kind === "read-link") {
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
  const unavailable = () =>
    chatBrowserFailure(
      "cloud_browser_unavailable",
      "Cloud Browser is temporarily unavailable. Try again shortly.",
    );
  if (!apiKey || !projectId) throw unavailable();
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
    const capacity = await readBrowserCapacity({ projectId, apiKey });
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
      ownerId: userId,
      workspaceId: chatId ?? requestId,
      chatId,
      readOnly: true,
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
    // Browserbase renders behind the same DNS-pinned broker as isolated Work.
    // Only explicitly reviewed origins can receive traffic; credential POSTs
    // remain same-origin and owner-controlled even inside an identity flow.
    const identity = createBrowserIdentityScope(url.origin);
    let remaining = 40;
    let loading = true;
    const controls = new AbortController();
    const browserSignal = () => {
      if (loading) return signal;
      if (
        (interactive.takeover || interactive.readNavigation) &&
        !interactive.sleeping &&
        active.get(userId) === interactive
      )
        return interactive.controls.signal;
      throw new Error("browser_request_denied");
    };
    await context.route("**/*", async (route) => {
      try {
        if (--remaining < 0) throw new Error("browser_request_budget");
        const request = route.request();
        const signal = browserSignal();
        const readNavigation = !loading && interactive.readNavigation;
        const ownerAuth =
          !loading &&
          !readNavigation &&
          interactive.takeover &&
          interactive.privateAuth &&
          interactive.busy;
        const method = request.method();
        const requestUrl = new URL(request.url());
        if (
          identity.pending ||
          !identity.allows(requestUrl.origin) ||
          (requestUrl.origin !== url.origin && !ownerAuth)
        )
          throw new Error("browser_request_denied");
        if (
          readNavigation &&
          (requestUrl.origin !== url.origin ||
            !["GET", "HEAD"].includes(method) ||
            !["document", "stylesheet", "image", "font"].includes(request.resourceType()) ||
            request.frame() !== interactive.page.mainFrame() ||
            (request.isNavigationRequest() && requestUrl.href !== readNavigation))
        )
          throw new Error("browser_request_denied");
        if (
          readNavigation ||
          (ownerAuth && (method === "POST" || requestUrl.origin !== url.origin))
        ) {
          const rules = await readCloudBrowserRules(caller.supabaseAdmin, userId);
          assertCloudBrowserDestination(rules, requestUrl.href);
          signal.throwIfAborted();
        }
        const fetchPage = createBrowserEgress({
          origins: identity.origins(),
          assertAuthority: () => browserSignal().throwIfAborted(),
          reviewExternalRedirects: true,
        });
        const headers: Record<string, string> = {
          "user-agent": "KovaGPT/1.0 (https://kovagpt.com/help/contact)",
        };
        let bodyBase64 = "";
        if (ownerAuth || readNavigation) {
          if (interactive.privateInputPending && request.isNavigationRequest() && method !== "POST")
            throw new Error("browser_request_denied");
          const requestHeaders = await request.allHeaders();
          if (requestHeaders.cookie) headers.cookie = requestHeaders.cookie;
          if (method === "POST") {
            if (
              !request.isNavigationRequest() ||
              request.frame() !== interactive.page.mainFrame() ||
              requestHeaders.origin !== requestUrl.origin ||
              new URL(interactive.page.url()).origin !== requestUrl.origin ||
              !/^application\/x-www-form-urlencoded(?:;|$)/i.test(
                requestHeaders["content-type"] ?? "",
              )
            )
              throw new Error("browser_request_denied");
            headers.origin = requestUrl.origin;
            headers["content-type"] = requestHeaders["content-type"];
            bodyBase64 = request.postDataBuffer()?.toString("base64") ?? "";
          }
        }
        const result = await fetchPage(
          { url: request.url(), method, headers, bodyBase64 },
          { signal, allowWrites: Boolean(ownerAuth && method === "POST") },
        );
        signal.throwIfAborted();
        if (ownerAuth && method === "POST") interactive.privateInputPending = false;
        const redirectTarget = reviewBrowserRedirect({
          source: request.url(),
          location: result.headers.location,
          status: result.status,
          method,
          ownerAuth: Boolean(ownerAuth),
        });
        let continuation: string | null = null;
        if (redirectTarget) {
          if (readNavigation) throw new Error("browser_request_denied");
          const external = redirectTarget.origin !== requestUrl.origin;
          if (external) {
            // A redirect from an image, iframe or other background request
            // can never acquire new origin authority.
            if (
              !request.isNavigationRequest() ||
              request.frame().parentFrame() !== null ||
              (!loading && request.frame() !== interactive.page.mainFrame())
            )
              throw new Error("browser_request_denied");
          }
          if (!identity.allows(redirectTarget.origin)) {
            identity.stage({
              id: randomUUID(),
              sourceOrigin: requestUrl.origin,
              target: redirectTarget,
            });
            // No destination URL, query or credential appears in page evidence.
            continuation =
              "<main><p>This site requests an external sign-in destination. Review it in the browser workspace.</p></main>";
          } else {
            const href = redirectTarget.href
              .replaceAll("&", "&amp;")
              .replaceAll('"', "&quot;")
              .replaceAll("<", "&lt;");
            // No native Location response: the next request is intercepted and pinned again.
            continuation = `<main><p>This site is redirecting you.</p><a href="${href}">Continue on this site</a></main>`;
          }
        }
        if (!continuation && (result.status < 200 || result.status >= 300))
          throw new Error("browser_request_denied");
        await route.fulfill({
          status: continuation ? 200 : result.status,
          contentType: continuation ? "text/html; charset=utf-8" : result.headers["content-type"],
          headers: {
            "x-dns-prefetch-control": "off",
            "referrer-policy": "no-referrer",
            "cache-control": "no-store",
            ...((ownerAuth || readNavigation) && result.headers["set-cookie"]
              ? { "set-cookie": result.headers["set-cookie"] }
              : {}),
            "content-security-policy":
              "default-src 'none'; img-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; form-action 'self'; base-uri 'none'",
          },
          body: continuation ?? Buffer.from(result.bodyBase64, "base64"),
        });
      } catch {
        await route.abort().catch(() => undefined);
      }
    });
    await context.routeWebSocket("**/*", (socket) => socket.close());
    const tab = await runtime.createTab(sessionId, userId);
    await runtime.openUrl(sessionId, userId, tab.id, url.href, 12_000);
    const session = runtime.sessions.get(sessionId, userId);
    const page = session.tabs.get(tab.id)!.page;
    const { expiresAt } = session.descriptor;
    const interactive: ActiveChatBrowser = {
      requestId,
      sessionId,
      page,
      origin: url.origin,
      identity,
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
    const requiresSignIn = Boolean(identity.pending) || (await authenticationFields.count()) > 0;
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

    const content = await page
      .locator("main, [role=main], body")
      .last()
      .evaluate(
        (element) => (element as HTMLElement).innerText.trim().slice(0, 10_000),
        undefined,
        { timeout: 2500 },
      );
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
  return readLocalBrowserLink(ownerId, current, action.chatId, action.linkId, action.turnId);
}

async function readLocalBrowserLink(
  ownerId: string,
  current: ActiveChatBrowser,
  chatId: string,
  linkId: string,
  turnId: string,
): Promise<BrowserResumeEvidence> {
  const runtime = getBrowserRuntime();
  const session = runtime.sessions.get(current.sessionId, ownerId, false);
  const authorization = consumeBrowserLinkGrant(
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
    readableBrowserLink(current.origin, target) !== target ||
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
      "This shared link is unavailable. Take control and share again.",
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
      (await current.page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw new Error("browser_request_denied");
    current.controls = new AbortController();
    current.readNavigation = target;
    const response = await current.page.goto(target, {
      waitUntil: "domcontentloaded",
      timeout: 4500,
    });
    current.controls.abort();
    current.readNavigation = undefined;
    if (
      !response?.ok() ||
      current.page.url() !== target ||
      current.page.frames().length !== 1 ||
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
    };
  } catch {
    throw chatBrowserFailure(
      "cloud_browser_link_unavailable",
      "Kova could not read the shared link. Take control to continue.",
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
  if (
    current.page.url() !== source ||
    current.page.frames().length !== 1 ||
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
      (await page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw cannotResume();

    // Stop the owner-only network lane before reading evidence. No page scripts,
    // form values, cookies, URLs containing queries, screenshots or HTML are sent.
    // A later explicit takeover can reacquire this same session.
    current.takeover = false;
    current.controls.abort();
    current.frame = undefined;
    const content = await page.locator("body").evaluate(visibleBrowserPageText, undefined, {
      timeout: 2500,
    });
    if (
      !content ||
      new URL(page.url()).origin !== current.origin ||
      (await page.locator(privateBrowserInput).filter({ visible: true }).count())
    )
      throw cannotResume();
    const live = runtime.sessions.get(current.sessionId, ownerId, false);
    if (live.descriptor.chatId !== chatId || active.get(ownerId) !== current)
      throw browserExpired();
    current.sharedLinks = undefined;
    let links: { id: string; label: string }[] = [];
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
      ...(continuation ? { links } : {}),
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
  async function enterPrivateSignIn() {
    if (
      current.privateAuth ||
      (!current.identity.pending &&
        !(await page.locator(privateBrowserInput).filter({ visible: true }).count()))
    )
      return;
    current.privateAuth = true;
    // Recreate the first redirect or form in the owner lane so the original
    // website can establish a session cookie before its identity provider is contacted.
    current.identity.clear();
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
            try {
              await cdp.send("Page.setWebLifecycleState", { state });
            } finally {
              await cdp.detach().catch(() => undefined);
            }
          },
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
      if (action.kind === "dismiss-identity-redirect") {
        current.identity.clear();
      } else {
        const rules = await readCloudBrowserRules(current.supabaseAdmin, ownerId);
        try {
          assertCloudBrowserDestination(rules, pending.sourceOrigin);
          assertCloudBrowserDestination(rules, pending.target.href);
          current.identity.approve(action.redirectId);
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
          await page.goto(pending.target.href, { waitUntil: "domcontentloaded", timeout: 4500 });
        } catch {
          // Ambiguous cross-site navigation must not automatically replay.
          current.controls.abort();
          await runtime.closeSession(current.sessionId, ownerId).catch(() => undefined);
          throw browserExpired();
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
        };
        try {
          const state = await manageCloudBrowserTabs(action, {
            state: () => ({
              tabIds: [...session.tabs.keys()],
              activeTabId: session.descriptor.activeTabId ?? "",
            }),
            create: async () => (await runtime.createTab(current.sessionId, ownerId)).id,
            openHome: async (id) => {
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
          await page.mouse.click(action.x, action.y);
          await page.waitForLoadState("domcontentloaded", { timeout: 3500 }).catch(() => undefined);
        } else {
          await page.mouse.move(action.x, action.y);
          await page.mouse.wheel(action.deltaX, action.deltaY);
        }
      } else if (action.kind === "input") {
        const focused = page.locator(privateBrowserInput).and(page.locator(":focus"));
        if (await focused.count()) {
          const acceptsPrivateInput = await focused.evaluate((node, origin) => {
            const form = (node as HTMLInputElement).form;
            return (
              form?.method === "post" &&
              form.enctype === "application/x-www-form-urlencoded" &&
              new URL(form.action).origin === origin
            );
          }, new URL(page.url()).origin);
          if (!current.privateAuth || !acceptsPrivateInput)
            throw chatBrowserFailure(
              "cloud_browser_private_input_unavailable",
              "This browser supports private sign-in through same-site forms.",
              422,
            );
          current.privateInputPending = true;
        }
        await page.keyboard.insertText(action.text);
      } else if (action.kind === "key") {
        await page.keyboard.press(action.key);
        if (action.key === "Enter")
          await page.waitForLoadState("domcontentloaded", { timeout: 3500 }).catch(() => undefined);
      }
    }
    if (!current.identity.allows(new URL(page.url()).origin))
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
        mask: [page.locator(privateBrowserInput).filter({ visible: true })],
      });
      if (bytes.length > maxBrowserFrameBytes) continue;
      const live = getSession();
      const activeTabId = live.descriptor.activeTabId;
      const tabIds = [...live.tabs.keys()];
      if (!activeTabId || live.tabs.get(activeTabId)?.page !== page) throw browserExpired();
      const jpeg = bytes.toString("base64");
      const siteOrigin = new URL(page.url()).origin;
      const identityRedirect = current.identity.summary();
      if (
        current.frame?.jpeg !== jpeg ||
        current.frame.siteOrigin !== siteOrigin ||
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
  if (!apiKey || !projectId) return false;
  try {
    const [capacity, queue] = await Promise.all([
      readBrowserCapacity({ projectId, apiKey }),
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
