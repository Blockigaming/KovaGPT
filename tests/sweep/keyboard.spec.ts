import { expect, test } from "@playwright/test";
import { openRoute, preparePage, routes } from "./shared";

// Temporary keyboard sweep (runner branch only): Tab through each page and
// report focus that lands somewhere a keyboard user can't see or use.
const maxTabs = Number(process.env.SWEEP_MAX_TABS ?? 80);

for (const route of routes) {
  test(`keyboard: ${route}`, async ({ page, context, browserName }, info) => {
    test.setTimeout(5 * 60_000);
    const issues = new Map<string, string>();
    const record = (kind: string, detail: string) => {
      const line = `${kind}|${detail}`;
      if (issues.has(line)) return;
      issues.set(line, kind);
      console.log(`SWEEP|${info.project.name}|${route}|${line}`);
    };
    page.on("pageerror", (error) => {
      if (/due to access control checks|^ResizeObserver loop/.test(error.message)) return;
      record("page-error", error.message.slice(0, 200));
    });
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    await preparePage(page, context);
    await openRoute(page, route);
    await page.evaluate(() => {
      const look = (node: Element) => {
        const chain: Element[] = [node];
        for (let up = node.parentElement; up && chain.length < 4; up = up.parentElement)
          chain.push(up);
        // Custom switches and radios draw their ring on the next sibling ("peer" styles).
        if (node.nextElementSibling) chain.push(node.nextElementSibling);
        if (node.nextElementSibling?.firstElementChild)
          chain.push(node.nextElementSibling.firstElementChild);
        return chain
          .map((element) => {
            const style = getComputedStyle(element);
            return [
              style.outlineStyle === "none"
                ? "none"
                : `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
              style.boxShadow,
              style.borderTopColor,
              style.borderBottomColor,
              style.backgroundColor,
              style.textDecorationLine,
            ].join("|");
          })
          .join("//");
      };
      const before = new Map<Element, string>();
      for (const node of document.querySelectorAll(
        "a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]",
      ))
        // A control that already has focus (a dialog's autofocus) has no "before" look.
        if (node !== document.activeElement) before.set(node, look(node));
      Object.assign(window, { sweepLook: look, sweepBefore: before });
    });
    const startUrl = page.url();
    const seen: string[] = [];
    let repeats = 0;
    // WebKit only moves Tab between controls with Alt+Tab, like Safari's default.
    const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";
    for (let index = 0; index < maxTabs; index += 1) {
      // Snapshot controls that appeared since load (async data), while unfocused.
      await page.evaluate(() => {
        const store = window as unknown as {
          sweepLook: (element: Element) => string;
          sweepBefore: Map<Element, string>;
        };
        for (const node of document.querySelectorAll(
          "a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]",
        ))
          if (!store.sweepBefore.has(node) && node !== document.activeElement)
            store.sweepBefore.set(node, store.sweepLook(node));
      });
      await page.keyboard.press(tabKey);
      await page.waitForTimeout(250);
      if (page.url() !== startUrl) break;
      const focus = await page.evaluate(async () => {
        const node = document.activeElement as HTMLElement | null;
        // Focus has left the page for the browser's own toolbar.
        if (!document.hasFocus()) return null;
        if (!node || node === document.body || node === document.documentElement) return null;
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const name = (
          node.getAttribute("aria-label") ||
          (node as HTMLInputElement).labels?.[0]?.textContent ||
          node.getAttribute("placeholder") ||
          node.textContent ||
          node.getAttribute("title") ||
          node.tagName
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 40);
        const counter = window as unknown as { sweepNext?: number };
        if (!node.dataset.sweepFocusId) {
          counter.sweepNext = (counter.sweepNext ?? 0) + 1;
          node.dataset.sweepFocusId = String(counter.sweepNext);
        }
        const type = node.getAttribute("type") ? `[${node.getAttribute("type")}]` : "";
        const id = `${node.tagName.toLowerCase()}${type} "${name}" #${node.dataset.sweepFocusId}`;
        // A focus indicator is any visible change from how the control looked
        // before anything had focus (snapshotted at load), on it or a wrapper.
        const store = window as unknown as {
          sweepLook: (element: Element) => string;
          sweepBefore: Map<Element, string>;
        };
        const before = store.sweepBefore.get(node);
        const ring =
          before === undefined
            ? (getComputedStyle(node).outlineStyle !== "none" &&
                parseFloat(getComputedStyle(node).outlineWidth) > 0) ||
              getComputedStyle(node).boxShadow !== "none"
            : before !== store.sweepLook(node);
        const hiddenAncestor = node.closest('[aria-hidden="true"], [inert]');
        const modal = [
          ...document.querySelectorAll<HTMLElement>(
            '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
          ),
        ].find((element) => element.getBoundingClientRect().width > 0);
        const header = [...document.querySelectorAll<HTMLElement>("header, [data-sticky-header]")]
          .filter((element) => ["sticky", "fixed"].includes(getComputedStyle(element).position))
          .map((element) => element.getBoundingClientRect())
          .filter(
            (rect) => rect.top <= 0 && rect.height < innerHeight / 2 && rect.width > innerWidth / 2,
          );
        const coveredByHeader = header.some(
          (rect) => box.bottom <= rect.bottom + 1 && !node.closest("header"),
        );
        // Is this the last control Tab can reach, in its dialog or on the page?
        const ownDialog = node.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
        const scope = ownDialog ?? document.body;
        const reachable = [
          ...scope.querySelectorAll<HTMLElement>(
            "a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]",
          ),
        ].filter(
          (element) =>
            element.tabIndex >= 0 &&
            !(element as HTMLButtonElement).disabled &&
            element.getClientRects().length > 0 &&
            // Firefox keeps boxes for the hidden contents of a closed details panel.
            !element.closest("details:not([open]) > :not(summary)") &&
            getComputedStyle(element).visibility === "visible",
        );
        return {
          id,
          last: reachable[reachable.length - 1] === node,
          inModal: scope !== document.body,
          zero: box.width < 1 || box.height < 1,
          offscreen:
            box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth,
          invisible: style.visibility !== "visible" || Number(style.opacity) === 0,
          focusVisible: node.matches(":focus-visible"),
          ring,
          hidden: Boolean(hiddenAncestor),
          outsideModal: Boolean(modal && !modal.contains(node)),
          coveredByHeader,
          skip: node.classList.contains("sr-only") || node.matches('[class*="sr-only"]'),
        };
      });
      if (!focus) continue;
      if (seen.length && seen[seen.length - 1] === focus.id) repeats += 1;
      else repeats = 0;
      seen.push(focus.id);
      if (repeats >= 3 && (focus.last || focus.inModal)) {
        // The end of the tab order. In a dialog, plain Tab must wrap back to its start
        // (Radix ignores Alt+Tab, which WebKit needs to reach buttons).
        if (focus.inModal) {
          await page.keyboard.press("Tab");
          await page.waitForTimeout(250);
          const wrapped = await page.evaluate((id) => {
            const node = document.activeElement as HTMLElement | null;
            const dialog = node?.closest('[role="dialog"], [role="alertdialog"]');
            if (!node || node.dataset.sweepFocusId === id || !dialog) return null;
            return (node.getAttribute("aria-label") || node.textContent || node.tagName)
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 40);
          }, focus.id.split("#").pop());
          if (!wrapped) record("focus-stuck", `${focus.id} (end of dialog, Tab does not wrap)`);
          else console.log(`SWEEP_WRAP|${info.project.name}|${route}|${focus.id} -> "${wrapped}"`);
        }
        console.log(`SWEEP_END|${info.project.name}|${route}|${focus.id}`);
        break;
      }
      if (repeats >= 3) record("focus-stuck", `${focus.id} after ${seen.slice(-8, -3).join(", ")}`);
      if (focus.hidden) record("focus-in-hidden", focus.id);
      if (focus.outsideModal) record("focus-escaped-dialog", focus.id);
      if (focus.skip) continue;
      if (focus.zero || focus.invisible) record("focus-invisible-element", focus.id);
      else if (focus.offscreen) record("focus-offscreen", focus.id);
      else if (focus.coveredByHeader) record("focus-under-sticky-header", focus.id);
      if (!focus.zero && !focus.invisible && !focus.ring)
        record("no-focus-ring", `${focus.id} focusVisible=${focus.focusVisible}`);
      if (seen.length > 4 && seen.indexOf(focus.id) === 0 && seen.indexOf(focus.id, 1) > 0) break;
    }
    console.log(
      `SWEEP_DONE|${info.project.name}|${route}|tabs=${seen.length}|issues=${issues.size}`,
    );
    const blocking = [...issues.values()].filter((kind) =>
      ["page-error", "focus-in-hidden", "focus-escaped-dialog", "focus-stuck"].includes(kind),
    );
    expect(blocking, `${route} keyboard issues`).toEqual([]);
  });
}
