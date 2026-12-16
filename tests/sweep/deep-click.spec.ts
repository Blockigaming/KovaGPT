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
        if (node.closest('[aria-hidden="true"], [inert], details:not([open]) > :not(summary)'))
          continue;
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
      if (node.closest('[aria-hidden="true"], [inert], details:not([open]) > :not(summary)'))
        continue;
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

// Text that is hard to read: WCAG AA (4.5:1, or 3:1 for large text) against the
// colour actually painted behind it. Skipped in forced colours, where the system picks.
async function contrastIssues(page: Page, within: string | null) {
  if ((process.env.SWEEP_FORCED ?? "none") === "active") return [];
  // A page caught mid-redirect has no readable text yet; measure once it has settled.
  for (let attempt = 0; ; attempt++) {
    const result = await measureContrast(page, within);
    if (result.looked > 0 || within || attempt >= 3) {
      if (!within)
        console.log(
          `SWEEP_CONTRAST_STATS ${result.stats}|${test.info().project.name}|${new URL(page.url()).pathname}`,
        );
      return result.issues;
    }
    await page.waitForTimeout(1_000);
  }
}

async function measureContrast(page: Page, within: string | null) {
  // A click can start a new document; wait until it has a body (Firefox reports null mid-load).
  for (let attempt = 0; ; attempt++) {
    await page
      .waitForFunction(() => document.body !== null, undefined, { timeout: 15_000 })
      .catch(() => {});
    try {
      return await measureContrastOnce(page, within);
    } catch (error) {
      const message = String((error as Error).message);
      if (attempt >= 2 || !/document\.body is null|Execution context was destroyed/.test(message))
        throw error;
      await page.waitForLoadState("load").catch(() => {});
    }
  }
}

async function measureContrastOnce(page: Page, within: string | null) {
  return page.evaluate((within) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255] as [number, number, number, number];
    };
    const over = (top: number[], under: number[]) =>
      [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // The colour behind an element, or null when an image, gradient or blur sits behind it.
    const behind = (start: Element): number[] | null => {
      const layers: number[][] = [];
      for (let node: Element | null = start; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (
          style.backgroundImage !== "none" ||
          (style.backdropFilter !== "none" && style.backdropFilter !== "")
        )
          return null;
        if (Number(style.opacity) < 0.99) return null;
        const color = rgba(style.backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 0.999) break;
      }
      let base = [255, 255, 255];
      for (const layer of layers.reverse()) base = over(layer, base);
      return base;
    };
    // Prove the measurement works in this browser before trusting a clean result.
    const probe = document.createElement("p");
    probe.textContent = "contrast self-test";
    probe.style.cssText =
      "position:fixed;left:0;top:0;margin:0;font-size:14px;color:oklch(0.72 0 0);background:#ffffff";
    document.body.append(probe);
    const probeBack = behind(probe);
    const probeFore = rgba(getComputedStyle(probe).color);
    probe.remove();
    if (!probeBack || probeFore[3] === 0 || probeFore[0] < 120 || probeFore[0] > 200)
      throw new Error(
        `contrast self-test failed: ${getComputedStyle(document.body).color} ${probeFore} ${probeBack}`,
      );
    let skipped = 0;
    let lowest = 99;
    const roots = within
      ? [...document.querySelectorAll(within)].filter(
          (node) => node.getBoundingClientRect().width > 0,
        )
      : [document.body];
    const found = new Map<string, { kind: string; detail: string }>();
    let looked = 0;
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const done = new Set<Element>();
      for (let text = walker.nextNode(); text && looked < 2500; text = walker.nextNode()) {
        const element = text.parentElement;
        if (!element || done.has(element) || !text.textContent?.trim()) continue;
        done.add(element);
        if (
          element.closest(
            '[aria-hidden="true"], [inert], details:not([open]) > :not(summary), script, style, noscript, svg, .sr-only, [disabled], [aria-disabled="true"]',
          )
        )
          continue;
        const box = element.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        const style = getComputedStyle(element);
        if (style.visibility !== "visible" || style.color === "transparent") continue;
        if (style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)") continue;
        looked++;
        const back = behind(element);
        const fore = rgba(style.color);
        if (!back || fore[3] === 0) {
          skipped++;
          continue;
        }
        const shown = over(fore, back);
        const [a, b] = [lum(shown), lum(back)];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const size = parseFloat(style.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        const need = large ? 3 : 4.5;
        lowest = Math.min(lowest, ratio);
        if (ratio + 0.05 >= need) continue;
        const label = text.textContent.replace(/\s+/g, " ").trim().slice(0, 40);
        const where = `${element.tagName.toLowerCase()}.${String(element.className).split(" ").filter(Boolean).slice(0, 2).join(".")}`;
        const key = `${where}|${style.color}`;
        if (!found.has(key))
          found.set(key, {
            kind: "low-contrast-text",
            detail: `"${label}" ${ratio.toFixed(2)}:1 (needs ${need}) ${where} ${style.color} on rgb(${back.map(Math.round).join(",")})`,
          });
      }
    }
    return {
      looked,
      stats: `looked=${looked} skipped=${skipped} lowest=${lowest.toFixed(2)}`,
      issues: [...found.values()].slice(0, 12),
    };
  }, within);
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
    for (const issue of await contrastIssues(page, null)) record({ ...issue, control: "(load)" });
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
            new Promise<number>((done) =>
              requestAnimationFrame(() => done(performance.now() - start)),
            ),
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
        // Radix keeps a menu parked above the page until its first measured frame; slow
        // CI WebKit can delay that frame past the wait, so let two frames paint first.
        await page.evaluate(
          () =>
            new Promise<void>((done) => {
              const stop = setTimeout(done, 3000);
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  clearTimeout(stop);
                  done();
                }),
              );
            }),
        );
        const again = new Set((await layoutIssues(page)).map((issue) => issue.kind));
        found = found.filter((issue) => again.has(issue.kind));
      }
      if (found.some((issue) => issue.kind === "overlay-off-screen")) {
        const diag = await page.evaluate(() => {
          const wrap = document.querySelector<HTMLElement>("[data-radix-popper-content-wrapper]");
          const content = wrap?.firstElementChild as HTMLElement | null;
          const trigger = document.querySelector<HTMLElement>(
            '[role="combobox"][aria-expanded="true"]',
          );
          const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
          const rect = (node?: Element | null) => {
            const box = node?.getBoundingClientRect();
            return box
              ? `${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}`
              : "none";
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
        console.log(
          `SWEEP_DIAG|${info.project.name}|${route}|${key}|after ${history.slice(-4).join(" > ")}|${diag}`,
        );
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
            new Promise<number>((done) =>
              requestAnimationFrame(() => done(performance.now() - start)),
            ),
            new Promise<number>((done) => setTimeout(() => done(-1), 3000)),
          ]);
          return `vis=${document.visibilityState} focus=${document.hasFocus()} raf=${Math.round(fired)}ms before=${before} after=${list()}`;
        });
        console.log(`SWEEP_FRAME|${info.project.name}|${route}|${key}|${frame}`);
      }
      for (const issue of found) record({ ...issue, control: key });
      // A theme change animates text colour for a moment; report only text that stays hard to read.
      const overlays =
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';
      let faint = await contrastIssues(page, overlays);
      if (faint.length) {
        // Reduced motion keeps 0.01ms transitions, which end on the next frame; slow CI
        // frames can hold the old colour, so wait for running transitions first.
        await page
          .waitForFunction(
            () => document.getAnimations().every((a) => a.playState !== "running"),
            null,
            {
              timeout: 4_000,
            },
          )
          .catch(() => {});
        await page.waitForTimeout(800);
        const still = new Set(
          (await contrastIssues(page, overlays)).map((issue) =>
            issue.detail.replace(/ [\d.]+:1 .*$/, ""),
          ),
        );
        faint = faint.filter((issue) => still.has(issue.detail.replace(/ [\d.]+:1 .*$/, "")));
      }
      for (const issue of faint) record({ ...issue, control: key });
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
