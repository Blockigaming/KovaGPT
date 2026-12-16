import { expect, test, type Page } from "@playwright/test";
import { PUBLIC_REVIEW_PATHS } from "../../src/lib/seo-policy.mjs";

// Read-only check of the deployed site (runner branch only, never merged).
// Zachary approved it on Dec 12, 2026: every public page, signed out. It only
// loads pages. Every request that is not a GET or HEAD to the site itself is
// aborted before it leaves the browser, so nothing on the live site can change.
const base = new URL(process.env.SWEEP_BASE || "https://kovagpt.com");
const theme = (process.env.SWEEP_THEME ?? "dark") as "dark" | "light";
const shard = Number(process.env.SWEEP_SHARD ?? 0);
const shards = Number(process.env.SWEEP_SHARDS ?? 1);
const only = (process.env.SWEEP_ONLY ?? "").split(",").filter(Boolean);
const all = [...PUBLIC_REVIEW_PATHS, "/login", "/signup"];
const routes = only.length
  ? all.filter((route) => only.includes(route))
  : all.filter((_, index) => index % shards === shard);

// The CDN refusing the browser is reported once and stops the job; it is never worked around.
let refusals = 0;

async function layoutIssues(page: Page) {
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
      for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (
          /^(auto|scroll|hidden|clip)$/.test(style.overflowX) &&
          up.scrollWidth > up.clientWidth + 1
        )
          return true;
      }
      return false;
    };
    for (const node of document.querySelectorAll<HTMLElement>(
      "a[href], button, input, textarea, select, [role=button], [role=tab]",
    )) {
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (!box.width || !box.height || style.visibility !== "visible") continue;
      if (node.closest('[aria-hidden="true"], [inert], details:not([open]) > :not(summary)'))
        continue;
      // "Skip to content" links sit off screen until focused, on purpose.
      if (node.matches('a[href^="#"]') && box.right <= 1) continue;
      if ((box.left < -1 || box.right > width + 1) && !inScroller(node))
        issues.push({
          kind: "control-off-screen",
          detail: `${(node.getAttribute("aria-label") || node.textContent || node.tagName).trim().slice(0, 50)} @ ${Math.round(box.left)}..${Math.round(box.right)} of ${width}`,
        });
    }
    for (const node of document.querySelectorAll<HTMLElement>("h1, h2, h3, p, li, td, th")) {
      const box = node.getBoundingClientRect();
      if (
        !box.width ||
        node.closest('[aria-hidden="true"], [inert], details:not([open]) > :not(summary), .sr-only')
      )
        continue;
      if (getComputedStyle(node).visibility !== "visible") continue;
      if ((box.left < -1 || box.right > width + 1) && !inScroller(node))
        issues.push({
          kind: "text-off-screen",
          detail: `${(node.textContent ?? "").trim().slice(0, 40)} @ ${Math.round(box.left)}..${Math.round(box.right)} of ${width}`,
        });
      if (node.scrollWidth > node.clientWidth + 2 && getComputedStyle(node).overflowX === "visible")
        issues.push({
          kind: "text-overflows-box",
          detail: `${node.tagName.toLowerCase()} "${(node.textContent ?? "").trim().slice(0, 40)}" ${node.scrollWidth} > ${node.clientWidth}`,
        });
    }
    for (const image of document.querySelectorAll<HTMLImageElement>("img")) {
      const box = image.getBoundingClientRect();
      if (!box.width || image.loading === "lazy") continue;
      if (image.complete && image.naturalWidth === 0)
        issues.push({ kind: "image-broken", detail: (image.currentSrc || image.src).slice(-80) });
    }
    for (const overlay of document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    )) {
      const box = overlay.getBoundingClientRect();
      if (!box.width || !box.height || getComputedStyle(overlay).visibility !== "visible") continue;
      if (box.left < -1 || box.right > width + 1 || box.top < -1 || box.bottom > height + 1)
        issues.push({
          kind: "overlay-off-screen",
          detail: `${overlay.getAttribute("aria-label") || overlay.getAttribute("role")} @ ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}`,
        });
    }
    return issues;
  });
}

for (const route of routes) {
  test(`live: ${route}`, async ({ page, context }, info) => {
    test.setTimeout(3 * 60_000);
    test.skip(refusals >= 3, "the site's CDN refused this browser; stopped");
    const issues = new Map<string, string>();
    const record = (kind: string, detail: string) => {
      const line = `${kind}|${detail}`;
      if (issues.has(line)) return;
      issues.set(line, kind);
      console.log(`SWEEP|${info.project.name}|${route}|${line}`);
    };
    let blockedWrites = 0;
    await context.route("**/*", (request) => {
      const url = new URL(request.request().url());
      const method = request.request().method();
      if (url.origin === base.origin && (method === "GET" || method === "HEAD"))
        return request.continue();
      if (url.origin === base.origin) blockedWrites++;
      return request.abort("blockedbyclient");
    });
    await context.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
    page.on("pageerror", (error) => {
      if (/due to access control checks|^ResizeObserver loop/.test(error.message)) return;
      // Requests this check aborts on purpose (writes, other sites) are not site bugs.
      if (
        /Failed to fetch|NetworkError|Load failed|blockedbyclient|ERR_BLOCKED/i.test(error.message)
      )
        return;
      record("page-error", error.message.slice(0, 200));
    });
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    context.on("page", (popup) => popup.close().catch(() => {}));

    const response = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 60_000 });
    const status = response?.status() ?? 0;
    const server = response?.headers()["server"] ?? "";
    if ((status === 403 || status === 429 || status === 503) && /cloudflare/i.test(server)) {
      refusals++;
      record("cdn-refused", `${status} from ${server}`);
      return;
    }
    if (status >= 400) record("http-status", String(status));
    await page
      .locator('html[data-kova-hydration="ready"]')
      .waitFor({ state: "attached", timeout: 30_000 })
      .catch(() => page.waitForLoadState("load", { timeout: 30_000 }).catch(() => {}));
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    await page.waitForTimeout(600);
    const landed = new URL(page.url());
    if (landed.pathname.replace(/\/$/, "") !== route.replace(/\/$/, "") && route !== "/")
      record("redirected", landed.pathname);
    for (const issue of await layoutIssues(page)) record(issue.kind, issue.detail);
    // Walk down the page so scroll-driven sections and late images are checked too.
    const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    const step = Math.max(400, Math.round((page.viewportSize()?.height ?? 800) * 0.9));
    for (let y = step; y < Math.min(pageHeight, 40_000); y += step) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(500);
    for (const issue of await layoutIssues(page)) record(issue.kind, issue.detail);
    console.log(
      `SWEEP_DONE|${info.project.name}|${route}|status=${status}|blockedWrites=${blockedWrites}|issues=${issues.size}`,
    );
    const blocking = [...issues.entries()].filter(([, kind]) => kind !== "redirected");
    expect(
      blocking.map(([line]) => line),
      `${route} issues`,
    ).toEqual([]);
  });
}
