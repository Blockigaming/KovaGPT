import type { BrowserContext, Page, Request, Route } from "playwright";

const hold = {
  status: 200,
  headers: {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; sandbox allow-same-origin",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
  },
  body: "<!doctype html><title>Waiting for sign-in approval</title>",
};

/** Only install this in a browser with operating-system network isolation.
 * The broker can hold HTTP requests, but it cannot contain a popup's initial
 * blank document or non-HTTP transports before Chromium exposes its Page. */
export function createChatBrowserPopupScope(context: BrowserContext) {
  let activation: { opener: Page; initial: Request[] } | undefined;
  let creatingTab = false;
  const closeIfUnclaimed = async (page: Page) => {
    if (creatingTab) return;
    const current = activation;
    // Later and background targets have no owner action to bind to.
    if (
      !current ||
      context.pages().length > 18 ||
      (await page.opener()) !== current.opener ||
      activation !== current
    )
      await page.close().catch(() => undefined);
  };
  context.on("page", (page) => void closeIfUnclaimed(page).catch(() => undefined));

  return {
    async createTab<T>(create: () => Promise<T>) {
      creatingTab = true;
      try {
        return await create();
      } finally {
        creatingTab = false;
      }
    },
    async holdRequest(route: Route) {
      const request = route.request();
      if (
        !activation ||
        activation.initial.length >= 3 ||
        !request.isNavigationRequest() ||
        request.method() !== "GET" ||
        request.url().length > 4096
      )
        return false;
      const url = URL.parse(request.url());
      if (!url || url.protocol !== "https:" || url.username || url.password || url.port)
        return false;
      activation.initial.push(request);
      await route.fulfill(hold);
      return true;
    },
    async capture(
      opener: Page,
      click: () => Promise<void>,
      review: (page: Page, target: URL) => boolean,
    ) {
      const state = { opener, initial: [] as Request[] };
      activation = state;
      const candidates = new Set<Page>();
      const collect = (page: Page) => candidates.add(page);
      opener.on("popup", collect);
      let selected: Page | undefined;
      try {
        await click();
        // The listener catches synchronous popups. Start the bounded wait for a
        // delayed Page only after Playwright finishes dispatching the click.
        if (!candidates.size)
          await opener.waitForEvent("popup", { timeout: 500 }).catch(() => undefined);
        for (const candidate of candidates) {
          const request = state.initial.find((initial) => {
            try {
              return initial.frame() === candidate.mainFrame();
            } catch {
              return false;
            }
          });
          if (
            !selected &&
            request &&
            !candidate.isClosed() &&
            (await candidate.opener()) === state.opener &&
            review(candidate, new URL(request.url()))
          )
            selected = candidate;
        }
      } finally {
        activation = undefined;
        opener.off("popup", collect);
        await Promise.all(
          [...candidates]
            .filter((page) => page !== selected)
            .map((page) => page.close().catch(() => undefined)),
        );
      }
    },
  };
}
