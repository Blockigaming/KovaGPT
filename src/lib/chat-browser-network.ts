import { randomUUID } from "node:crypto";
import type { CDPSession, Frame, Page, Route } from "playwright";
import { createBrowserEgress } from "../../work-runner/browser-egress.mjs";
import { createBrowserIdentityScope, reviewBrowserRedirect } from "./chat-browser-identity.ts";

const turnstileOrigin = "https://challenges.cloudflare.com";
const turnstileScriptPath = "/turnstile/v0/api.js";

export function isTurnstileFrame(url: URL) {
  return (
    url.origin === turnstileOrigin &&
    url.pathname.startsWith("/cdn-cgi/challenge-platform/") &&
    !url.username &&
    !url.password &&
    url.href.length <= 4096
  );
}

export const privateBrowserInput = [
  'input[type="password"]',
  'input[autocomplete~="username"]',
  'input[autocomplete~="one-time-code"]',
  'input[autocomplete~="current-password"]',
  'input[autocomplete~="new-password"]',
  ...["otp", "totp", "mfa_code", "verification_code", "verificationCode"].flatMap((name) => [
    `input[name="${name}" i]`,
    `input[id="${name}" i]`,
  ]),
].join(", ");

export type BrowserNetworkState = {
  loading: boolean;
  origin: string;
  page?: Page;
  identity: ReturnType<typeof createBrowserIdentityScope>;
  takeover: boolean;
  privateAuth?: boolean;
  privateInputPending?: boolean;
  busy: boolean;
  sleeping?: boolean;
  readNavigation?: string;
  popupCallback?: { opener: Page; popup: Page; expiresAt: number };
  embeddedIdentity?: {
    frame: Frame;
    ownerUrl: string;
    origin: string;
    entryUrl: string;
    interactiveChallenge?: boolean;
  };
  privateInputFrame?: Frame;
};

const denied = () => {
  throw new Error("browser_request_denied");
};
const methods = new Set(["GET", "HEAD"]);
const staticTypes = new Set(["document", "stylesheet", "image", "font"]);
const ownerTypes = new Set([...staticTypes, "script", "xhr", "fetch"]);
const oidcReturnErrors = new Set([
  "access_denied",
  "interaction_required",
  "login_required",
  "account_selection_required",
  "consent_required",
  "server_error",
  "temporarily_unavailable",
  "invalid_request",
  "unauthorized_client",
  "unsupported_response_type",
  "invalid_scope",
]);

/** Same-origin requests from the owner page may carry credentials in their body.
 * Cross-origin POSTs require an approved, single-use identity authorization return.
 * The caller obtains this metadata from Chromium, never from a model/tool argument. */
export function authorizeChatBrowserRequest(input: {
  lane: "initial" | "owner" | "reader";
  origin: string;
  pageUrl: string;
  url: string;
  method: string;
  resourceType: string;
  mainFrame: boolean;
  navigation: boolean;
  privateInputPending: boolean;
  readNavigation?: string;
  headers: Record<string, string>;
  body: Buffer;
  takeFormPost?: (fields: URLSearchParams) => boolean;
  reviewedCorsOrigin?: string;
  publicChallengeScript?: boolean;
}) {
  const url = new URL(input.url);
  const page = new URL(input.pageUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.href.length > 4096 ||
    !input.mainFrame ||
    input.body.length > 65536 ||
    (methods.has(input.method) && input.body.length)
  )
    denied();
  const owner = input.lane === "owner";
  const write = !methods.has(input.method);
  const crossOrigin = url.origin !== page.origin;
  const cors = Boolean(
    owner && crossOrigin && !input.navigation && url.origin === input.reviewedCorsOrigin,
  );
  let body = input.body;
  if (!owner) {
    if (
      write ||
      url.origin !== input.origin ||
      !staticTypes.has(input.resourceType) ||
      (input.lane === "reader" && input.navigation && url.href !== input.readNavigation)
    )
      denied();
  } else if (input.publicChallengeScript) {
    if (
      !crossOrigin ||
      input.navigation ||
      input.privateInputPending ||
      input.method !== "GET" ||
      input.resourceType !== "script" ||
      url.origin !== turnstileOrigin ||
      url.pathname !== turnstileScriptPath
    )
      denied();
    return { headers: {}, bodyBase64: "", allowWrites: false };
  } else if (cors) {
    const preflight = input.method === "OPTIONS";
    if (
      input.privateInputPending ||
      input.headers.origin !== page.origin ||
      (input.headers["sec-fetch-mode"] && input.headers["sec-fetch-mode"] !== "cors") ||
      input.headers.authorization ||
      input.headers["x-csrf-token"] ||
      input.headers["x-xsrf-token"] ||
      input.headers["x-requested-with"] ||
      (preflight
        ? body.length > 0 ||
          !["GET", "POST"].includes(input.headers["access-control-request-method"] ?? "") ||
          !/^(?:content-type)?$/i.test(input.headers["access-control-request-headers"] ?? "")
        : !["fetch", "xhr"].includes(input.resourceType) ||
          !["GET", "POST"].includes(input.method) ||
          (input.method === "POST" &&
            (body.length > 8192 ||
              !/^application\/(?:json|x-www-form-urlencoded)(?:;|$)/i.test(
                input.headers["content-type"] ?? "",
              ))))
    )
      denied();
  } else {
    if (!ownerTypes.has(input.resourceType) || (write && input.method !== "POST")) denied();
    if (crossOrigin && !input.navigation) denied();
    if (write && crossOrigin) {
      if (
        input.privateInputPending ||
        input.resourceType !== "document" ||
        (input.headers.origin !== "null" && input.headers.origin !== page.origin) ||
        !/^application\/x-www-form-urlencoded(?:;|$)/i.test(input.headers["content-type"] ?? "")
      )
        denied();
      const fields = new URLSearchParams(input.body.toString("utf8"));
      if (fields.has("SAMLResponse")) {
        if (
          fields.getAll("SAMLResponse").length !== 1 ||
          fields.getAll("RelayState").length > 1 ||
          [...fields.keys()].some((key) => key !== "SAMLResponse" && key !== "RelayState") ||
          !input.takeFormPost?.(fields)
        )
          denied();
      } else {
        if (input.body.length > 8192) denied();
        const code = fields.get("code");
        const error = fields.get("error");
        const issuer = fields.get("iss");
        const sessionState = fields.get("session_state");
        if (sessionState !== null && !/^[\x21-\x7e]{1,1024}$/.test(sessionState)) denied();
        if (issuer !== null) {
          const issuerUrl = URL.parse(issuer);
          if (
            !issuerUrl ||
            issuerUrl.origin !== page.origin ||
            issuerUrl.username ||
            issuerUrl.password ||
            issuerUrl.search ||
            issuerUrl.hash
          )
            denied();
        }
        const successful =
          code !== null &&
          error === null &&
          /^[\x21-\x7e]{1,4096}$/.test(code) &&
          !fields.has("error_description") &&
          !fields.has("error_uri");
        const rejected = error !== null && code === null && oidcReturnErrors.has(error);
        const fieldNames = new Set([
          "code",
          "error",
          "state",
          "iss",
          "session_state",
          "error_description",
          "error_uri",
        ]);
        if (
          (!successful && !rejected) ||
          fields.getAll("state").length !== 1 ||
          [...fields.keys()].some(
            (key) => !fieldNames.has(key) || fields.getAll(key).length !== 1,
          ) ||
          !input.takeFormPost?.(fields)
        )
          denied();
        if (rejected) {
          // Finish cancellation without forwarding provider diagnostics or session metadata.
          fields.delete("error_description");
          fields.delete("error_uri");
          fields.delete("session_state");
          body = Buffer.from(fields.toString());
        }
      }
    } else if (write) {
      // Chromium sends Origin:null for an HTML form under no-referrer. The
      // browser-owned main-frame and page URL still bind this submission to
      // the exact target origin; never accept null-origin background requests.
      const privateFormOrigin =
        input.navigation && input.resourceType === "document" && input.headers.origin === "null";
      if (
        (input.headers.origin !== url.origin && !privateFormOrigin) ||
        page.origin !== url.origin ||
        !/^(?:application\/(?:x-www-form-urlencoded|json)(?:;|$)|text\/plain(?:;|$)|multipart\/form-data;\s*boundary=)/i.test(
          input.headers["content-type"] ?? "",
        )
      )
        denied();
    }
    // A private value can appear in a URL regardless of how Chromium loaded
    // it, including an image or stylesheet requested by a page script.
    if (input.privateInputPending && !write) denied();
  }
  const headers: Record<string, string> = {
    "user-agent": "KovaGPT/1.0 (https://kovagpt.com/help/contact)",
  };
  if (input.lane !== "initial") {
    // Authentication providers can bind their session to the browser agent.
    // Keep that identity consistent when the same cookie context resumes reads.
    for (const name of ["accept", "accept-language", "cookie", "user-agent"])
      if (input.headers[name]) headers[name] = input.headers[name];
    if (owner && url.origin === page.origin) {
      for (const name of ["authorization", "x-csrf-token", "x-xsrf-token", "x-requested-with"])
        if (input.headers[name]) headers[name] = input.headers[name];
    }
    if (write || cors) headers.origin = page.origin;
    if (input.headers["content-type"] && write)
      headers["content-type"] = input.headers["content-type"];
    if (cors && input.method === "OPTIONS") {
      delete headers.cookie;
      for (const name of ["access-control-request-method", "access-control-request-headers"]) {
        if (input.headers[name]) headers[name] = input.headers[name];
      }
    }
  }
  return { headers, bodyBase64: body.toString("base64"), allowWrites: owner && write };
}

export function chatBrowserContentPolicy(
  ownerScripts: boolean,
  origins: string[],
  allowPopups = false,
  allowIdentityFrames = false,
) {
  // Only the private takeover page executes scripts. Popups also require
  // the separately isolated browser, even while the owner has control.
  const common = `default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; object-src 'none'; frame-src ${ownerScripts && allowIdentityFrames ? "https:" : "'none'"}; worker-src 'none'; media-src 'none'; manifest-src 'none'`;
  return ownerScripts
    ? `${common}; sandbox allow-scripts allow-same-origin allow-forms${allowPopups ? " allow-popups" : ""}; script-src 'self' 'unsafe-inline'${allowIdentityFrames ? ` ${turnstileOrigin}${turnstileScriptPath}` : ""}; connect-src 'self'${allowIdentityFrames ? " https:" : ""}; form-action ${origins.join(" ")}`
    : `${common}; form-action 'self'`;
}

/** A fresh document navigation crosses interception again. Native HTTP redirects
 * can bypass Playwright's route callback on subsequent hops, so never relay them. */
export function chatBrowserRedirectDocument(target: URL) {
  const href = target.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<!doctype html><meta http-equiv="refresh" content="0;url=${href}"><title>Continuing sign-in</title><a href="${href}">Continue</a>`;
}

/** No page-owned network transport can bypass the pinned HTTP request broker.
 * Installed before the first document and in every frame. CSP independently
 * denies workers/frames; WebSocket interception is also registered on context. */
export function restrictChatBrowserTransports() {
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "WebTransport",
    "WebSocket",
    "Worker",
    "SharedWorker",
  ]) {
    Object.defineProperty(globalThis, name, {
      configurable: false,
      writable: false,
      value: undefined,
    });
  }
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: false,
    writable: false,
    value: () => false,
  });
  // HTTP is available through the host broker even though Chromium's own
  // network is deliberately offline. Keep ordinary sign-in UI operational.
  Object.defineProperty(navigator, "onLine", {
    configurable: false,
    get: () => true,
  });
}

const sealedPages = new WeakMap<Page, CDPSession>();

/** A browser-level backstop for traffic outside Playwright HTTP interception,
 * including WebRTC transports obtained from another JavaScript realm. Allowed
 * requests are fulfilled by the server broker and work while Chromium is offline.
 * Retain this CDP session until page close; detaching would reset the restriction. */
export async function sealChatBrowserNetwork(page: Page) {
  if (sealedPages.has(page)) return;
  const cdp = await page.context().newCDPSession(page);
  try {
    await Promise.all([cdp.send("Network.enable"), cdp.send("Page.enable")]);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
      packetLoss: 100,
    });
    sealedPages.set(page, cdp);
    page.once("close", () => sealedPages.delete(page));
  } catch (error) {
    await cdp.detach().catch(() => undefined);
    throw error;
  }
}

/** The sandbox blocks the popup itself. Chromium still reports the attempted
 * URL on this tab's CDP session, without running a new tab or making a request. */
export async function observeChatBrowserPopup(
  page: Page,
  activate: () => Promise<void>,
  review: (url: string) => void,
) {
  const cdp = sealedPages.get(page);
  const opened = ({ url, userGesture }: { url: string; userGesture: boolean }) => {
    if (userGesture && url.length <= 4096) review(url);
  };
  cdp?.on("Page.windowOpen", opened);
  try {
    await activate();
  } finally {
    cdp?.off("Page.windowOpen", opened);
  }
}

/** Bound the shared context for its entire lifetime, including owner sign-in.
 * No request/response data or provider error is logged or retained here. */
export function createChatBrowserNetwork(options: {
  state: () => BrowserNetworkState;
  signal: () => AbortSignal;
  authorizeDestination: (url: string) => Promise<void>;
  didSubmit: () => void;
  exchange?: ReturnType<typeof createBrowserEgress>;
  holdPopup?: (route: Route) => Promise<boolean>;
  allowPopups?: (page: Page, url: URL) => boolean;
  reviewIdentityFrame?: (frame: Frame, url: URL) => void;
}) {
  let requests = 0;
  let inflight = 0;
  let bytes = 0;
  return async (route: Route) => {
    let admitted = false;
    try {
      if (++requests > 500 || inflight >= 8 || bytes > 20 * 1024 * 1024) denied();
      inflight++;
      admitted = true;
      const state = options.state();
      const initial = state.loading;
      const readNavigation = state.readNavigation;
      const signal = options.signal();
      signal.throwIfAborted();
      const request = route.request();
      // Playwright can receive a popup navigation before it exposes its Page.
      // Only the isolated popup scope may fulfill such a request, locally.
      let frame;
      try {
        frame = request.frame();
      } catch {
        if (await options.holdPopup?.(route)) return;
        return denied();
      }
      const page = frame.page();
      const url = new URL(request.url());
      const callbackAllowed = (live: BrowserNetworkState) => {
        const grant = live.popupCallback;
        return Boolean(
          grant &&
          grant === state.popupCallback &&
          grant.opener === page &&
          (live.page === grant.popup || live.page === page) &&
          grant.expiresAt > Date.now() &&
          live.takeover &&
          live.privateAuth &&
          !live.readNavigation &&
          !live.sleeping &&
          !live.privateInputPending &&
          frame === page.mainFrame() &&
          url.origin === live.origin &&
          new URL(page.url()).origin === live.origin,
        );
      };
      const popupCallback = callbackAllowed(state);
      if (state.page !== undefined && state.page !== page && !popupCallback) {
        if (await options.holdPopup?.(route)) return;
        denied();
      }
      const mainFrame = frame === page.mainFrame();
      const navigation = request.isNavigationRequest();
      const owner = !state.loading && !state.readNavigation && state.takeover && state.privateAuth;
      if (state.identity.pending || (url.origin !== state.origin && !owner)) denied();
      const sourceOrigin = new URL(page.url()).origin;
      const publicChallengeScript = Boolean(
        owner &&
        mainFrame &&
        !navigation &&
        options.reviewIdentityFrame &&
        sourceOrigin === state.origin &&
        url.origin === turnstileOrigin &&
        url.pathname === turnstileScriptPath &&
        request.resourceType() === "script" &&
        request.method() === "GET" &&
        !state.privateInputPending,
      );
      const embedded = state.embeddedIdentity;
      const embeddedAllowed = (live: BrowserNetworkState) =>
        Boolean(
          embedded &&
          live.embeddedIdentity === embedded &&
          embedded.frame === frame &&
          frame.parentFrame() === page.mainFrame() &&
          page.url() === embedded.ownerUrl &&
          embedded.origin === url.origin &&
          (URL.parse(frame.url())?.origin === embedded.origin ||
            (navigation && request.method() === "GET" && url.href === embedded.entryUrl)),
        );
      if (!mainFrame) {
        if (!owner || !state.busy) return denied();
        if (!embeddedAllowed(state)) {
          if (
            navigation &&
            frame.parentFrame() === page.mainFrame() &&
            request.method() === "GET" &&
            sourceOrigin === state.origin &&
            !state.privateInputPending
          )
            options.reviewIdentityFrame?.(frame, url);
          return denied();
        }
      }
      if (state.privateInputFrame && state.privateInputFrame !== frame) return denied();
      const corsAllowed = (live: BrowserNetworkState) =>
        Boolean(
          owner &&
          mainFrame &&
          !navigation &&
          embedded &&
          live.embeddedIdentity === embedded &&
          !embedded.interactiveChallenge &&
          !embedded.frame.isDetached() &&
          live.page === page &&
          page.url() === embedded.ownerUrl &&
          sourceOrigin === live.origin &&
          url.origin === embedded.origin &&
          !live.privateInputPending,
        );
      const reviewedCors = corsAllowed(state);
      const reviewNavigation =
        owner &&
        state.busy &&
        navigation &&
        mainFrame &&
        request.method() === "GET" &&
        !state.privateInputPending;
      if (
        (!publicChallengeScript && !state.identity.allows(url.origin)) ||
        (reviewNavigation && state.identity.requiresFormPostReview(sourceOrigin, url, page))
      ) {
        // JS location changes and ordinary identity links have the same review
        // boundary as HTTP redirects. No unapproved request is dispatched.
        if (reviewNavigation && state.identity.allows(sourceOrigin))
          state.identity.stage({ id: randomUUID(), sourceOrigin, target: url });
        denied();
      }
      if (owner && !state.busy && !popupCallback) denied();
      const authorized = authorizeChatBrowserRequest({
        lane: state.loading ? "initial" : owner ? "owner" : "reader",
        origin: state.origin,
        pageUrl: mainFrame
          ? page.url() === "about:blank"
            ? state.origin
            : page.url()
          : embedded!.origin,
        url: request.url(),
        method: request.method(),
        resourceType: request.resourceType(),
        mainFrame: mainFrame || Boolean(embedded),
        navigation,
        privateInputPending: Boolean(state.privateInputPending),
        readNavigation: state.readNavigation,
        reviewedCorsOrigin: reviewedCors ? embedded!.origin : undefined,
        publicChallengeScript,
        headers: await request.allHeaders(),
        body: request.postDataBuffer() ?? Buffer.alloc(0),
        takeFormPost: (fields) =>
          state.identity.takeFormPost(page, new URL(page.url()).origin, url.href, fields),
      });
      const assertAuthority = async () => {
        signal.throwIfAborted();
        if (options.signal() !== signal) denied();
        await options.authorizeDestination(request.url());
        signal.throwIfAborted();
        const live = options.state();
        if (
          live.identity.pending ||
          (!mainFrame && !embeddedAllowed(live)) ||
          (reviewedCors && !corsAllowed(live)) ||
          (live.privateInputFrame && live.privateInputFrame !== frame) ||
          live.loading !== initial ||
          live.readNavigation !== readNavigation ||
          (popupCallback
            ? !callbackAllowed(live)
            : live.page !== undefined && live.page !== page) ||
          (owner &&
            (!live.takeover ||
              !live.privateAuth ||
              (!live.busy && !popupCallback) ||
              (live.privateInputPending && !authorized.allowWrites)))
        )
          denied();
      };
      await assertAuthority();
      const fetchPage =
        options.exchange ??
        createBrowserEgress({
          origins: publicChallengeScript ? [turnstileOrigin] : state.identity.origins(),
          assertAuthority,
          reviewExternalRedirects: true,
        });
      const result = await fetchPage(
        { url: request.url(), method: request.method(), ...authorized },
        { signal, allowWrites: authorized.allowWrites },
      );
      await assertAuthority();
      const body = Buffer.from(result.bodyBase64, "base64");
      bytes += body.length;
      if (body.length > 2 * 1024 * 1024 || bytes > 20 * 1024 * 1024) denied();
      if (
        authorized.allowWrites &&
        request.method() === "POST" &&
        result.status >= 200 &&
        result.status < 400
      )
        options.didSubmit();
      const target = reviewBrowserRedirect({
        source: request.url(),
        location: result.headers.location,
        status: result.status,
        method: request.method(),
        ownerAuth: Boolean(owner),
      });
      const headers: Record<string, string> = {
        "x-dns-prefetch-control": "off",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
        "permissions-policy":
          "camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=(), publickey-credentials-create=(), publickey-credentials-get=()",
        "content-security-policy":
          chatBrowserContentPolicy(
            Boolean(owner),
            state.identity.origins(),
            Boolean(owner && mainFrame && options.allowPopups?.(page, url)),
            Boolean(
              owner && mainFrame && sourceOrigin === state.origin && options.reviewIdentityFrame,
            ),
          ) +
          (!mainFrame && result.headers["content-security-policy"]
            ? `, ${result.headers["content-security-policy"]}`
            : ""),
        ...(!mainFrame && result.headers["x-frame-options"]
          ? { "x-frame-options": result.headers["x-frame-options"] }
          : {}),
        ...(reviewedCors && result.headers["access-control-allow-origin"] === sourceOrigin
          ? Object.fromEntries(
              [
                "access-control-allow-origin",
                "access-control-allow-credentials",
                "access-control-allow-headers",
                "access-control-allow-methods",
              ]
                .filter((name) => result.headers[name])
                .map((name) => [name, result.headers[name]]),
            )
          : {}),
        ...(result.headers["cross-origin-opener-policy"]
          ? { "cross-origin-opener-policy": result.headers["cross-origin-opener-policy"] }
          : {}),
        ...(result.headers["content-type"]
          ? { "content-type": result.headers["content-type"] }
          : {}),
        ...(!state.loading && !publicChallengeScript && result.headers["set-cookie"]
          ? { "set-cookie": result.headers["set-cookie"] }
          : {}),
      };
      if (target) {
        if (
          reviewedCors ||
          state.readNavigation ||
          (popupCallback && target.origin !== state.origin)
        )
          denied();
        // Background redirects cannot be handed back to Chromium, which could
        // follow later redirects without interception. JS auth uses same-origin
        // JSON responses and a reviewed top-level navigation instead.
        if (!navigation || (!mainFrame && target.origin !== embedded?.origin)) denied();
        if (
          !state.identity.allows(target.origin) ||
          (owner && state.identity.requiresFormPostReview(url.origin, target, page))
        ) {
          state.identity.stage({ id: randomUUID(), sourceOrigin: url.origin, target });
          await route.fulfill({
            status: 200,
            headers: { ...headers, "content-type": "text/html; charset=utf-8" },
            body: "<main><p>Review the sign-in destination in the browser workspace.</p></main>",
          });
          return;
        }
        // Every hop becomes a fresh intercepted GET with no credential body.
        // Replay-preserving 307/308 POST responses were rejected by review.
        await route.fulfill({
          status: 200,
          headers: { ...headers, "content-type": "text/html; charset=utf-8" },
          body: chatBrowserRedirectDocument(target),
        });
        return;
      }
      if (result.status < 200 || result.status >= 300) {
        // Private POSTs, including reviewed identity returns, can render 4xx
        // validation pages without clearing the pending credential protection.
        if (
          !owner ||
          (navigation && !authorized.allowWrites) ||
          result.status < 400 ||
          result.status > 499
        )
          denied();
      }
      await route.fulfill({ status: result.status, headers, body });
    } catch {
      // ERR_ABORTED keeps the source page visible. ERR_FAILED replaces it with
      // chrome-error://, losing the source binding needed for identity review.
      await route.abort("aborted").catch(() => undefined);
    } finally {
      if (admitted) inflight--;
    }
  };
}

const disabledPages = new WeakMap<Page, CDPSession>();

/** Keep the CDP session attached while scripts are disabled: detaching resets the
 * Chromium emulation override and would silently restart page-owned JavaScript. */
export async function setChatBrowserScripts(page: Page, enabled: boolean) {
  const existing = disabledPages.get(page);
  if (enabled) {
    if (!existing) return;
    await existing.send("Emulation.setScriptExecutionDisabled", { value: false });
    disabledPages.delete(page);
    if (existing !== sealedPages.get(page)) await existing.detach();
  } else if (!existing) {
    const guard = sealedPages.get(page);
    const cdp = guard ?? (await page.context().newCDPSession(page));
    try {
      if (!guard) await cdp.send("Page.enable");
      await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
      disabledPages.set(page, cdp);
      page.once("close", () => disabledPages.delete(page));
    } catch (error) {
      if (!guard) await cdp.detach().catch(() => undefined);
      throw error;
    }
  }
}

// Headless Chromium may acknowledge a freeze without suspending foreground
// timers. Preserve any pre-existing read-only restriction across a pause.
const pausedScripts = new WeakSet<Page>();

// Some hosted targets reject lifecycle commands. Only allow a guarded pause
// on an offline, script-disabled tab with no child frames or media. Keep the
// guard attached and verify the animation clock on both transitions.
const pausedRates = new WeakMap<Page, number>();

async function setAnimationRate(client: CDPSession, playbackRate: number) {
  await client.send("Animation.setPlaybackRate", { playbackRate });
  const current = await client.send("Animation.getPlaybackRate");
  if (current.playbackRate !== playbackRate) throw new Error("cloud_browser_clock_failed");
}

export async function transitionChatPage(page: Page, state: "frozen" | "active") {
  // The network guard is already attached with Page enabled. Never detach it
  // on wake, even when this pause temporarily disabled script execution.
  let step = "script_guard";
  try {
    if (state === "frozen" && !disabledPages.has(page)) {
      await setChatBrowserScripts(page, false);
      pausedScripts.add(page);
    }
    step = "lifecycle";
    const client = disabledPages.get(page);
    if (!client) throw new Error("cloud_browser_script_guard_missing");
    const savedRate = pausedRates.get(page);
    if (savedRate !== undefined) {
      if (state === "frozen") return;
      step = "restore_clock";
      await setAnimationRate(client, savedRate);
      pausedRates.delete(page);
    } else {
      try {
        await client.send("Page.setWebLifecycleState", { state });
      } catch (error) {
        if (state !== "frozen" || sealedPages.get(page) !== client) throw error;
        if (!(error instanceof Error) || !error.message.includes("Protocol error")) throw error;
        if (page.isClosed() || page.frames().length !== 1) throw error;
        step = "check_document";
        const { root } = await client.send("DOM.getDocument", { depth: -1, pierce: true });
        const pending = [root];
        while (pending.length) {
          const node = pending.pop();
          if (!node) break;
          if (/^(audio|video|embed|object|iframe|frame)$/i.test(node.nodeName)) throw error;
          if (node.children) pending.push(...node.children);
          if (node.shadowRoots) pending.push(...node.shadowRoots);
        }
        step = "pause_clock";
        const { playbackRate } = await client.send("Animation.getPlaybackRate");
        if (!Number.isFinite(playbackRate)) throw error;
        await setAnimationRate(client, 0);
        pausedRates.set(page, playbackRate);
      }
    }
    if (state === "active" && pausedScripts.delete(page)) {
      step = "restore_scripts";
      await setChatBrowserScripts(page, true);
    }
  } catch (error) {
    // Remote protocol errors may contain private details. Only log fixed labels.
    const reason = error instanceof Error ? error.message : "";
    const category = /closed|detached/i.test(reason)
      ? "closed"
      : /not found|not supported|wasn't found|unknown method/i.test(reason)
        ? "unsupported"
        : "protocol";
    console.warn("[cloud-browser] transition failed", { state, step, category });
    throw error;
  }
}
