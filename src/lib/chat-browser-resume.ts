type ResumeState = {
  actualChatId?: string;
  chatId: string;
  origin: string;
  pageUrl: string;
  takeover: boolean;
  busy: boolean;
  sleeping: boolean;
  privateInputPending: boolean;
};

/** Resume only a chat-bound, owner-controlled page on its original site. */
export function canResumeBrowserPage(state: ResumeState): boolean {
  if (
    !state.actualChatId ||
    state.actualChatId !== state.chatId ||
    !state.takeover ||
    state.busy ||
    state.sleeping ||
    state.privateInputPending
  )
    return false;
  try {
    const url = new URL(state.pageUrl);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.origin === state.origin &&
      !/(?:^|\/)(?:auth|login|log-in|signin|sign-in|oauth2?|authorize|callback|sso|mfa|verify)(?:\/|$)/i.test(
        url.pathname,
      )
    );
  } catch {
    return false;
  }
}

/** Runs inside Chromium against the rendered document, even with site scripts disabled.
 * Read visible text only: no form values, markup, attributes, storage, cookies or URLs. */
export function visibleBrowserPageText(body: Element): string {
  const root = body.querySelector("main, [role=main]") ?? body;
  const skip =
    "form,input,textarea,select,button,script,style,template,noscript,iframe,[contenteditable],[hidden],[aria-hidden=true]";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  let length = 0;
  let visited = 0;
  let node: Node | null;
  while ((node = walker.nextNode()) && visited++ < 3000 && length < 10000) {
    const parent = node.parentElement;
    const value = node.textContent?.trim();
    if (!parent || !value || parent.closest(skip)) continue;
    let visible = true;
    for (let element: Element | null = parent; element; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") {
        visible = false;
        break;
      }
    }
    if (!visible) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (!range.getClientRects().length) continue;
    const text = value.slice(0, 10000 - length);
    parts.push(text);
    length += text.length + 1;
  }
  return parts.join("\n").slice(0, 10000);
}

/** Only ordinary, same-origin HTTPS document links are candidates for an explicitly
 * authorized bounded continuation. No arbitrary model URL, query, fragment, or form. */
export function readableBrowserLink(origin: string, raw: string): string | null {
  try {
    const url = new URL(raw);
    if (
      url.origin !== origin ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      url.href.length > 2048 ||
      !/^\/[A-Za-z0-9/_.~-]*$/.test(url.pathname) ||
      /(?:^|[/_.~-])(?:auth|login|logout|log-in|log-out|signin|signout|sign-in|sign-out|oauth2?|authorize|callback|sso|mfa|verify|reset|delete|remove|cancel|unsubscribe|purchase|checkout|payment|submit|confirm|approve|revoke|download|export)(?:[/_.~-]|$)/i.test(
        url.pathname,
      )
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Return visible anchors from the actual document, never values from form controls. */
export function visibleBrowserPageLinks(body: Element): { href: string; label: string }[] {
  const root = body.querySelector("main, [role=main]") ?? body;
  const output: { href: string; label: string }[] = [];
  for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).slice(
    0,
    300,
  )) {
    if (
      anchor.closest("form,[hidden],[aria-hidden=true],[contenteditable]") ||
      anchor.hasAttribute("download") ||
      !anchor.getClientRects().length
    )
      continue;
    let visible = true;
    for (let element: Element | null = anchor; element; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") {
        visible = false;
        break;
      }
    }
    if (!visible) continue;
    const label = anchor.innerText.trim().replace(/\s+/g, " ").slice(0, 80);
    if (label && anchor.href.length <= 2048) output.push({ href: anchor.href, label });
    if (output.length >= 60) break;
  }
  return output;
}

export type BrowserLinkGrant = {
  turnId: string;
  source: string;
  expiresAt: number;
  remaining: number;
  visited: ReadonlySet<string>;
  targets: ReadonlyMap<string, string>;
};

/** Issue opaque, page-bound capabilities for only visible same-site links. */
export function issueBrowserLinkGrant(input: {
  turnId: string;
  origin: string;
  source: string;
  expiresAt: number;
  remaining: number;
  visited: ReadonlySet<string>;
  candidates: { href: string; label: string }[];
  nextId: () => string;
  now: number;
}): { grant?: BrowserLinkGrant; links: { id: string; label: string }[] } {
  const links: { id: string; label: string }[] = [];
  if (
    !Number.isInteger(input.remaining) ||
    input.remaining < 1 ||
    input.remaining > 3 ||
    input.expiresAt <= input.now ||
    new URL(input.source).origin !== input.origin
  )
    return { links };
  const visited = new Set(input.visited);
  visited.add(input.source);
  const destinations = new Set<string>();
  const targets = new Map<string, string>();
  for (const candidate of input.candidates) {
    const href = readableBrowserLink(input.origin, candidate.href);
    if (!href || visited.has(href) || destinations.has(href)) continue;
    const id = input.nextId();
    if (targets.has(id)) continue;
    const label = candidate.label.trim().slice(0, 80);
    if (!label) continue;
    destinations.add(href);
    targets.set(id, href);
    links.push({ id, label });
    if (links.length === 12) break;
  }
  return {
    grant: targets.size
      ? {
          turnId: input.turnId,
          source: input.source,
          expiresAt: input.expiresAt,
          remaining: input.remaining,
          visited,
          targets,
        }
      : undefined,
    links,
  };
}

/** Caller discards the original grant before navigating, including on failure. */
export function consumeBrowserLinkGrant(
  grant: BrowserLinkGrant | undefined,
  turnId: string,
  source: string,
  id: string,
  now: number,
) {
  if (
    !grant ||
    grant.turnId !== turnId ||
    grant.source !== source ||
    grant.expiresAt <= now ||
    grant.remaining < 1
  )
    return null;
  const target = grant.targets.get(id);
  if (!target || grant.visited.has(target)) return null;
  return {
    target,
    remaining: grant.remaining - 1,
    expiresAt: grant.expiresAt,
    visited: new Set([...grant.visited, target]),
  };
}
