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
 * authorized one-step continuation. No arbitrary model URL, query, fragment, or form. */
export function readableBrowserLink(origin: string, raw: string): string | null {
  try {
    const url = new URL(raw);
    if (
      url.origin !== origin || url.protocol !== "https:" || url.username || url.password ||
      url.port || url.search || url.hash || url.href.length > 2048 ||
      !/^\/[A-Za-z0-9/_.~-]*$/.test(url.pathname) ||
      /(?:^|[/_.~-])(?:auth|login|logout|log-in|log-out|signin|signout|sign-in|sign-out|oauth2?|authorize|callback|sso|mfa|verify|reset|delete|remove|cancel|unsubscribe|purchase|checkout|payment|submit|confirm|approve|revoke|download|export)(?:[/_.~-]|$)/i.test(url.pathname)
    ) return null;
    return url.href;
  } catch { return null; }
}

/** Return visible anchors from the actual document, never values from form controls. */
export function visibleBrowserPageLinks(body: Element): { href: string; label: string }[] {
  const root = body.querySelector("main, [role=main]") ?? body;
  const output: { href: string; label: string }[] = [];
  for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).slice(0, 300)) {
    if (anchor.closest("form,[hidden],[aria-hidden=true],[contenteditable]") || anchor.hasAttribute("download") || !anchor.getClientRects().length) continue;
    let visible = true;
    for (let element: Element | null = anchor; element; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") { visible = false; break; }
    }
    if (!visible) continue;
    const label = anchor.innerText.trim().replace(/\s+/g, " ").slice(0, 80);
    if (label && anchor.href.length <= 2048) output.push({href: anchor.href, label});
    if (output.length >= 60) break;
  }
  return output;
}
