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
export function visibleBrowserPageText(body: HTMLElement): string {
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
      if (
        style.display === "none" ||
        style.visibility !== "visible" ||
        style.opacity === "0"
      ) {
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
