import { expect, test, type Page } from "@playwright/test";
import { openRoute, preparePage, routes, scope } from "./shared";

// Temporary verification sweep (runner branch only, never merged): open each
// page, press every visible control one at a time, and report any layout or
// runtime problem the press reveals. All account data is synthetic and every
// off-origin request is blocked.
const maxClicks = Number(process.env.SWEEP_MAX_CLICKS ?? (scope === "public" ? 40 : 150));
const candidateSelector = [
  "button",
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="combobox"]',
  "summary",
  'input[type="checkbox"]',
  'input[type="radio"]',
].join(",");

type Issue = { kind: string; control: string; detail: string };

async function tagControls(page: Page, limit: number) {
  return page.evaluate(
    ({ selector, limit }) => {
      const seen = new Map<string, number>();
      const keys: string[] = [];
      // With a modal open, only its own controls can be reached.
      const modal = [
        ...document.querySelectorAll<HTMLElement>(
          '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
        ),
      ].find((node) => node.getBoundingClientRect().width > 0);
      for (const node of (modal ?? document).querySelectorAll<HTMLElement>(selector)) {
        if (keys.length >= limit) break;
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        if (!box.width || !box.height || style.visibility !== "visible" || style.display === "none")
          continue;
        if (node.closest('[aria-hidden="true"], [inert]')) continue;
        if ((node as HTMLButtonElement).disabled || node.getAttribute("aria-disabled") === "true")
          continue;
        const name = (
          node.getAttribute("aria-label") ||
          node.textContent ||
          node.getAttribute("title") ||
          node.tagName
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 60);
        const count = (seen.get(name) ?? 0) + 1;
        seen.set(name, count);
        const key = `${name}#${count}`;
        node.setAttribute("data-sweep-key", key);
        keys.push(key);
      }
      return keys;
    },
    { selector: candidateSelector, limit },
  );
}

async function layoutIssues(page: Page): Promise<Omit<Issue, "control">[]> {
  return page.evaluate(() => {
    const issues: { kind: string; detail: string }[] = [];
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    if (document.documentElement.scrollWidth > width + 1)
      issues.push({
        kind: "page-pans-sideways",
        detail: `scrollWidth ${document.documentElement.scrollWidth} > ${width}`,
      });
    const inScroller = (node: Element) => {
      let ancestor = node.parentElement;
      while (ancestor && ancestor !== document.body) {
        const style = getComputedStyle(ancestor);
        if (
          /^(auto|scroll)$/.test(style.overflowX) &&
          ancestor.scrollWidth > ancestor.clientWidth + 1
        )
          return true;
        ancestor = ancestor.parentElement;
      }
      return false;
    };
    for (const node of document.querySelectorAll<HTMLElement>(
      "button, input, textarea, select, [role=button], [role=menuitem], [role=option], [role=tab]",
    )) {
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (!box.width || !box.height || style.visibility !== "visible") continue;
      if (node.closest('[aria-hidden="true"], [inert]')) continue;
      if (node.getAttribute("aria-hidden") === "true" && node.getAttribute("tabindex") === "-1")
        continue;
      if (box.left < -1 || box.right > width + 1) {
        if (inScroller(node)) continue;
        issues.push({
          kind: "control-off-screen",
          detail: `${(node.getAttribute("aria-label") || node.textContent || node.tagName).trim().slice(0, 50)} @ ${Math.round(box.left)}..${Math.round(box.right)} of ${width}`,
        });
      }
    }
    for (const overlay of document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]',
    )) {
      const box = overlay.getBoundingClientRect();
      const style = getComputedStyle(overlay);
      if (!box.width || !box.height || style.visibility !== "visible" || style.display === "none")
        continue;
      if (overlay.closest('[aria-hidden="true"]')) continue;
      const label =
        overlay.getAttribute("aria-label") ||
        document.getElementById(overlay.getAttribute("aria-labelledby") ?? "")?.textContent ||
        overlay.getAttribute("role") ||
        "overlay";
      if (box.left < -1 || box.right > width + 1 || box.top < -1 || box.bottom > height + 1)
        issues.push({
          kind: "overlay-off-screen",
          detail: `${label.trim().slice(0, 50)} @ ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)} in ${width}x${height} (visualViewport ${Math.round(window.visualViewport?.height ?? 0)}, focus ${(document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName || "").slice(0, 30)} @ ${Math.round(document.activeElement?.getBoundingClientRect().top ?? -1)})`,
        });
      if (
        getComputedStyle(overlay).overflowX !== "visible" &&
        overlay.scrollWidth > overlay.clientWidth + 1 &&
        getComputedStyle(overlay).overflowX !== "auto" &&
        getComputedStyle(overlay).overflowX !== "scroll"
      ) {
        const inner =
          overlay.getBoundingClientRect().left + overlay.clientLeft + overlay.clientWidth;
        const wide = [...overlay.querySelectorAll<HTMLElement>("*")]
          .filter((child) => child.getBoundingClientRect().right > inner + 1)
          .slice(0, 3)
          .map(
            (child) =>
              `${child.tagName.toLowerCase()}.${String(child.className).split(" ").slice(0, 2).join(".")} "${(child.textContent ?? "").trim().slice(0, 24)}" w${Math.round(child.getBoundingClientRect().width)} r${Math.round(child.getBoundingClientRect().right)}`,
          )
          .join("; ");
        issues.push({
          kind: "overlay-content-clipped",
          detail: `${label.trim().slice(0, 50)} content ${overlay.scrollWidth} > ${overlay.clientWidth}: ${wide}`,
        });
      }
      const role = overlay.getAttribute("role");
      if (
        width < 768 &&
        (role === "dialog" || role === "alertdialog") &&
        !(box.left <= 1 && box.height >= height - 2) &&
        box.width < width - 2 &&
        Math.abs(box.left + box.width / 2 - document.documentElement.clientWidth / 2) > 2
      )
        issues.push({
          kind: "phone-dialog-not-centered",
          detail: `${label.trim().slice(0, 50)} ${Math.round(box.left)}..${Math.round(box.right)} vs ${width} (composer ${[...document.querySelectorAll(".spec400-composer")].map((node) => `${Math.round(node.getBoundingClientRect().left)}..${Math.round(node.getBoundingClientRect().right)}`).join(",")})`,
        });
    }
    return issues;
  });
}

for (const route of routes) {
  test(`${scope} deep click: ${route}`, async ({ page, context }, info) => {
    test.setTimeout(8 * 60_000);
    const issues: Issue[] = [];
    const printed = new Set<string>();
    const record = (issue: Issue) => {
      issues.push(issue);
      const line = `${issue.kind}|${issue.control}|${issue.detail}`;
      if (printed.has(line)) return;
      printed.add(line);
      console.log(`SWEEP|${info.project.name}|${route}|${line}`);
    };
    let current = "(load)";
    page.on("pageerror", (error) => {
      // WebKit reports requests cancelled by a navigation this way; nothing failed.
      if (/due to access control checks/.test(error.message)) return;
      if (/^ResizeObserver loop/.test(error.message)) return;
      record({ kind: "page-error", control: current, detail: error.message.slice(0, 200) });
    });
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    context.on("page", (popup) => popup.close().catch(() => {}));
    await preparePage(page, context);
    const status = await openRoute(page, route);
    if (status >= 400) record({ kind: "http-status", control: "(load)", detail: String(status) });
    for (const issue of await layoutIssues(page)) record({ ...issue, control: "(load)" });
    const startUrl = new URL(page.url());
    let keys = await tagControls(page, maxClicks);
    let clicks = 0;
    const history: string[] = [];
    for (const key of keys) {
      current = key;
      history.push(key);
      let target = page.locator(`[data-sweep-key="${key.replaceAll('"', '\\"')}"]`);
      if ((await target.count()) === 0) {
        await openRoute(page, route);
        await tagControls(page, maxClicks);
        target = page.locator(`[data-sweep-key="${key.replaceAll('"', '\\"')}"]`);
        if ((await target.count()) === 0) continue;
      }
      try {
        await target.first().click({ timeout: 2_500 });
        clicks++;
      } catch (error) {
        const message = String(error);
        const intercept = /<([a-z]+)[^>]*> (?:from .*?)?intercepts pointer events/.exec(message);
        if (intercept)
          record({ kind: "click-intercepted", control: key, detail: intercept[0].slice(0, 160) });
        await openRoute(page, route);
        await tagControls(page, maxClicks);
        continue;
      }
      await page.waitForTimeout(200);
      let found = await layoutIssues(page);
      if (found.some((issue) => issue.kind === "overlay-off-screen")) {
        const first = await page.evaluate(async () => {
          const start = performance.now();
          const fired = await Promise.race([
            new Promise<number>((done) => requestAnimationFrame(() => done(performance.now() - start))),
            new Promise<number>((done) => setTimeout(() => done(-1), 3000)),
          ]);
          return `raf=${Math.round(fired)}ms vis=${document.visibilityState}`;
        });
        console.log(`SWEEP_FIRST|${info.project.name}|${route}|${key}|${first}`);
      }
      // A late page change (a notice that loads after the page) can move a menu
      // mid-check; only report what is still wrong once the page has settled.
      if (found.length) {
        await page.waitForTimeout(800);
        const again = new Set((await layoutIssues(page)).map((issue) => issue.kind));
        found = found.filter((issue) => again.has(issue.kind));
      }
      if (found.some((issue) => issue.kind === "overlay-off-screen")) {
        const diag = await page.evaluate(() => {
          const wrap = document.querySelector<HTMLElement>("[data-radix-popper-content-wrapper]");
          const content = wrap?.firstElementChild as HTMLElement | null;
          const trigger = document.querySelector<HTMLElement>('[role="combobox"][aria-expanded="true"]');
          const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
          const rect = (node?: Element | null) => {
            const box = node?.getBoundingClientRect();
            return box ? `${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}` : "none";
          };
          return [
            `wrapTransform=${wrap?.style.transform}`,
            `wrapStyle=${wrap?.getAttribute("style")?.slice(0, 200)}`,
            `side=${content?.getAttribute("data-side")} state=${content?.getAttribute("data-state")}`,
            `trigger=${rect(trigger)} connected=${trigger?.isConnected} id=${trigger?.id}`,
            `dialog=${rect(dialog)} scrollY=${scrollY} docTop=${document.scrollingElement?.scrollTop}`,
            `vv=${visualViewport?.offsetTop},${visualViewport?.pageTop} scale=${visualViewport?.scale}`,
          ].join(" | ");
        });
        console.log(`SWEEP_DIAG|${info.project.name}|${route}|${key}|after ${history.slice(-4).join(" > ")}|${diag}`);
        // Does the page still paint? Time the next animation frame and where the list is after it.
        const frame = await page.evaluate(async () => {
          const list = () => {
            const node = document.querySelector('[role="listbox"]');
            const box = node?.getBoundingClientRect();
            return box ? `${Math.round(box.left)},${Math.round(box.top)}` : "none";
          };
          const before = list();
          const start = performance.now();
          const fired = await Promise.race([
            new Promise<number>((done) => requestAnimationFrame(() => done(performance.now() - start))),
            new Promise<number>((done) => setTimeout(() => done(-1), 3000)),
          ]);
          return `vis=${document.visibilityState} focus=${document.hasFocus()} raf=${Math.round(fired)}ms before=${before} after=${list()}`;
        });
        console.log(`SWEEP_FRAME|${info.project.name}|${route}|${key}|${frame}`);
      }
      for (const issue of found) record({ ...issue, control: key });
      await page.keyboard.press("Escape").catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
      const now = new URL(page.url());
      const overlayOpen = await page
        .locator('[role="dialog"]:visible, [role="alertdialog"]:visible, [role="menu"]:visible')
        .count();
      const settingsRoute = route.includes("?settings=");
      if (
        now.pathname !== startUrl.pathname ||
        now.search !== startUrl.search ||
        overlayOpen > (settingsRoute ? 1 : 0)
      ) {
        await openRoute(page, route);
        keys = keys.length ? keys : await tagControls(page, maxClicks);
        await tagControls(page, maxClicks);
      }
    }
    current = "(end)";
    const project = info.project.name;
    const unique = [
      ...new Map(
        issues.map((issue) => [`${issue.kind}|${issue.control}|${issue.detail}`, issue]),
      ).values(),
    ];
    console.log(
      `SWEEP_DONE|${project}|${route}|controls=${keys.length}|clicked=${clicks}|issues=${unique.length}`,
    );
    const blocking = unique.filter(
      (issue) => !["click-intercepted", "phone-dialog-not-centered"].includes(issue.kind),
    );
    expect(blocking, `${route} issues`).toEqual([]);
  });
}
