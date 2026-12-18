export type CloudBrowserSize = { width: number; height: number };
export type CloudBrowserFrame = CloudBrowserSize & {
  id: string;
  jpeg: string;
  tabIds?: string[];
  activeTabId?: string;
  sleeping?: true;
  siteOrigin?: string;
  deviceReviewId?: string;
  deviceLogin?: import("./chat-browser-passkey").DeviceLogin;
  identityRedirect?: { id: string; origin: string };
};

export function sameShareableBrowserFrame(
  before: CloudBrowserFrame,
  after: CloudBrowserFrame | null,
): boolean {
  return (
    !!after &&
    !!before.id &&
    before.id === after.id &&
    !!before.siteOrigin &&
    before.siteOrigin === after.siteOrigin &&
    before.activeTabId === after.activeTabId &&
    before.jpeg === after.jpeg &&
    !!before.jpeg &&
    !after.sleeping &&
    !after.identityRedirect &&
    !after.deviceReviewId &&
    (!after.deviceLogin || after.deviceLogin === "local")
  );
}

export type CloudBrowserTabAction =
  { kind: "new-tab" } | { kind: "switch-tab" | "close-tab"; tabId: string };

export type CloudBrowserControl =
  | CloudBrowserTabAction
  | { kind: "takeover" | "release" }
  | { kind: "sleep" | "wake" }
  | { kind: "back" | "forward" | "reload" }
  | { kind: "navigate"; path: string }
  | { kind: "approve-identity-redirect" | "dismiss-identity-redirect"; redirectId: string }
  | ({ kind: "frame" } & Partial<CloudBrowserSize>)
  | { kind: "click"; frame: string; x: number; y: number }
  | { kind: "scroll"; frame: string; x: number; y: number; deltaX: number; deltaY: number }
  | { kind: "input"; text: string }
  | { kind: "key"; key: string };

export type CloudBrowserResumeAction =
  | { kind: "resume"; chatId: string; continuation?: { turnId: string; limit: number } }
  | { kind: "read-link"; chatId: string; linkId: string; turnId: string }
  | { kind: "read-control"; chatId: string; controlId: string; turnId: string };
export type CloudBrowserRelayAction = CloudBrowserControl | CloudBrowserResumeAction;

export function parseCloudBrowserRelayAction(value: unknown): CloudBrowserRelayAction | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.kind === "resume") {
    if (typeof body.chatId !== "string" || !cloudBrowserId.test(body.chatId)) return null;
    if (Object.keys(body).length === 2) return { kind: "resume", chatId: body.chatId };
    if (
      Object.keys(body).length !== 3 ||
      !body.continuation ||
      typeof body.continuation !== "object" ||
      Array.isArray(body.continuation)
    )
      return null;
    const grant = body.continuation as Record<string, unknown>;
    if (
      Object.keys(grant).length !== 2 ||
      typeof grant.turnId !== "string" ||
      !cloudBrowserId.test(grant.turnId) ||
      typeof grant.limit !== "number" ||
      !Number.isInteger(grant.limit) ||
      grant.limit < 1 ||
      grant.limit > 3
    )
      return null;
    return {
      kind: "resume",
      chatId: body.chatId,
      continuation: { turnId: grant.turnId, limit: grant.limit },
    };
  }
  if (body.kind === "read-link") {
    return Object.keys(body).length === 4 &&
      typeof body.chatId === "string" &&
      cloudBrowserId.test(body.chatId) &&
      typeof body.linkId === "string" &&
      cloudBrowserId.test(body.linkId) &&
      typeof body.turnId === "string" &&
      cloudBrowserId.test(body.turnId)
      ? { kind: "read-link", chatId: body.chatId, linkId: body.linkId, turnId: body.turnId }
      : null;
  }
  if (body.kind === "read-control") {
    return Object.keys(body).length === 4 &&
      typeof body.chatId === "string" &&
      cloudBrowserId.test(body.chatId) &&
      typeof body.controlId === "string" &&
      cloudBrowserId.test(body.controlId) &&
      typeof body.turnId === "string" &&
      cloudBrowserId.test(body.turnId)
      ? {
          kind: "read-control",
          chatId: body.chatId,
          controlId: body.controlId,
          turnId: body.turnId,
        }
      : null;
  }
  return parseCloudBrowserControl(body);
}

export const cloudBrowserId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const cloudBrowserWidth = 1600;
export const cloudBrowserHeight = 1200;
export const cloudBrowserTabLimit = 5;

type TabState = { tabIds: string[]; activeTabId: string };
type TabAdapter = {
  state: () => TabState;
  create: () => Promise<string>;
  openHome: (id: string) => Promise<void>;
  select: (id: string) => void;
  close: (id: string) => Promise<void>;
};

/** Only operate on tabs belonging to the already authenticated session. */
export async function manageCloudBrowserTabs(action: CloudBrowserTabAction, tabs: TabAdapter) {
  const before = tabs.state();
  if (!before.tabIds.includes(before.activeTabId)) throw new Error("cloud_browser_tab_unavailable");
  if (action.kind === "new-tab") {
    if (before.tabIds.length >= cloudBrowserTabLimit) throw new Error("cloud_browser_tab_limit");
    const id = await tabs.create();
    try {
      await tabs.openHome(id);
    } catch (error) {
      await tabs.close(id);
      tabs.select(before.activeTabId);
      throw error;
    }
  } else {
    if (!before.tabIds.includes(action.tabId)) throw new Error("cloud_browser_tab_unavailable");
    if (action.kind === "switch-tab") tabs.select(action.tabId);
    else {
      if (before.tabIds.length <= 1) throw new Error("cloud_browser_last_tab");
      await tabs.close(action.tabId);
    }
  }
  const after = tabs.state();
  if (!after.tabIds.includes(after.activeTabId)) throw new Error("cloud_browser_tab_unavailable");
  return after;
}

// Detaching a CDP client is transport cleanup. A slow detach must not turn
// an acknowledged freeze into a failed transition and destroy the user's tab.
export async function setCloudPageLifecycle(
  client: {
    send: (
      method: "Page.setWebLifecycleState",
      params: { state: "active" | "frozen" },
    ) => Promise<unknown>;
    detach: () => Promise<void>;
  },
  state: "active" | "frozen",
) {
  try {
    await client.send("Page.setWebLifecycleState", { state });
  } finally {
    void client.detach().catch(() => undefined);
  }
}

// The caller closes the entire remote session if any page fails to transition.
// Never acknowledge a sleeping state after a partial or timed-out freeze.
export async function transitionCloudBrowserPages<T>(
  pages: readonly T[],
  state: "active" | "frozen",
  transition: (page: T, state: "active" | "frozen") => Promise<void>,
  timeoutMs = 3500,
): Promise<void> {
  if (!pages.length || pages.length > cloudBrowserTabLimit) {
    throw new Error("cloud_browser_lifecycle_unavailable");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const results = await Promise.race([
      Promise.allSettled(pages.map((page) => transition(page, state))),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("cloud_browser_lifecycle_timeout")), timeoutMs);
      }),
    ]);
    if (results.some((result) => result.status === "rejected")) {
      throw new Error("cloud_browser_lifecycle_unavailable");
    }
  } finally {
    clearTimeout(timer);
  }
}

const keys = new Set([
  "Enter",
  "Tab",
  "Shift+Tab",
  "Escape",
  "Backspace",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowDown",
  "ArrowUp",
  "ArrowLeft",
  "ArrowRight",
  "ControlOrMeta+A",
]);
const integer = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= low && value <= high;

/** A control can navigate inside the already authorized HTTPS origin only.
 * Never accept a second origin, scheme, userinfo, or raw control character. */
export function resolveCloudBrowserPath(origin: string, path: string): URL | null {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    /\s/u.test(path) ||
    new TextEncoder().encode(path).length > 2048
  )
    return null;
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  try {
    const base = new URL(origin);
    const url = new URL(path, base);
    return base.protocol === "https:" &&
      !base.username &&
      !base.password &&
      !base.port &&
      url.origin === base.origin
      ? url
      : null;
  } catch {
    return null;
  }
}

export function resolveCloudBrowserAddress(hostname: string, text: string): URL | null {
  try {
    const origin = new URL(`https://${hostname}`).origin;
    const input = text.trim();
    if (!input) return null;
    if (input.startsWith("/")) return resolveCloudBrowserPath(origin, input);

    // Search is an explicit choice on a Google-pinned session. Never send a
    // rejected URL, path, or user-supplied scheme to a search service.
    if (hostname === "www.google.com" && input.startsWith("? ")) {
      const query = input.slice(2).trim();
      if (!query) return null;
      const params = new URLSearchParams({ q: query });
      return resolveCloudBrowserPath(origin, `/search?${params}`);
    }
    const url = new URL(input.includes("://") ? input : `https://${input}`);
    if (url.origin !== origin || url.username || url.password || url.port) return null;
    return resolveCloudBrowserPath(origin, url.pathname + url.search + url.hash);
  } catch {
    return null;
  }
}

export function parseCloudBrowserControl(
  body: Record<string, unknown>,
): CloudBrowserControl | null {
  const { kind } = body;
  const count = Object.keys(body).length;
  if (kind === "takeover" || kind === "release") return count === 1 ? { kind } : null;
  if (kind === "back" || kind === "forward" || kind === "reload")
    return count === 1 ? { kind } : null;
  if (kind === "new-tab" || kind === "sleep" || kind === "wake")
    return count === 1 ? { kind } : null;
  if (kind === "switch-tab" || kind === "close-tab") {
    const { tabId } = body;
    if (count !== 2 || typeof tabId !== "string" || !cloudBrowserId.test(tabId)) {
      return null;
    }
    return { kind, tabId };
  }
  if (kind === "approve-identity-redirect" || kind === "dismiss-identity-redirect") {
    const { redirectId } = body;
    if (count !== 2 || typeof redirectId !== "string" || !cloudBrowserId.test(redirectId))
      return null;
    return { kind, redirectId };
  }
  if (kind === "navigate") {
    const { path } = body;
    return count === 2 &&
      typeof path === "string" &&
      resolveCloudBrowserPath("https://example.com", path)
      ? { kind, path }
      : null;
  }
  if (kind === "frame") {
    if (count === 1) return { kind };
    const { width, height } = body;
    return count === 3 &&
      integer(width, 160, cloudBrowserWidth) &&
      integer(height, 160, cloudBrowserHeight)
      ? { kind, width, height }
      : null;
  }
  if (kind === "input") {
    const { text } = body;
    return count === 2 &&
      typeof text === "string" &&
      text.length > 0 &&
      new TextEncoder().encode(text).length <= 3000 &&
      !text.includes("\0")
      ? { kind, text }
      : null;
  }
  if (kind === "key") {
    const { key } = body;
    return count === 2 && typeof key === "string" && keys.has(key) ? { kind, key } : null;
  }
  if (kind === "click" || kind === "scroll") {
    const { frame, x, y } = body;
    if (
      typeof frame !== "string" ||
      !cloudBrowserId.test(frame) ||
      !integer(x, 0, cloudBrowserWidth - 1) ||
      !integer(y, 0, cloudBrowserHeight - 1)
    )
      return null;
    if (kind === "click") return count === 4 ? { kind, frame, x, y } : null;
    const { deltaX, deltaY } = body;
    return count === 6 &&
      integer(deltaX, -900, 900) &&
      integer(deltaY, -900, 900) &&
      (deltaX !== 0 || deltaY !== 0)
      ? { kind, frame, x, y, deltaX, deltaY }
      : null;
  }
  return null;
}
