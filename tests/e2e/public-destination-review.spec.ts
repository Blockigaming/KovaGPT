import { expect, test, type Browser, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { waitForKovaHydration } from "./hydration";

const batchOne = [
  "/contact-support",
  "/help",
  "/status",
  "/privacy",
  "/terms",
  "/refund",
  "/legal",
  "/",
  "/about",
  "/overview",
  "/features",
  "/pricing",
  "/download",
  "/getting-started",
  "/use-cases",
  "/changelog",
  "/resources/faq",
  "/resources/supported-countries",
  "/resources/supported-languages",
  "/contact",
  "/academy",
  "/features/chat",
  "/modes",
  "/features/search",
];

const root = "artifacts/public-destination-review";
const controls = "a[href],button,summary,[role=button],[role=link],input,select,textarea";

async function openPage(browser: Browser, theme: "light" | "dark", width: number, height: number) {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4189",
    viewport: { width, height },
    colorScheme: theme,
    hasTouch: width < 1024,
    isMobile: width === 390,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
  return { context, page };
}

async function settle(page: Page) {
  await waitForKovaHydration(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator("body")).toBeVisible();
}

async function inventory(page: Page, state: string) {
  return page.evaluate(
    ({ state, controls }) => ({
      state,
      renderedRoute: location.pathname + location.search + location.hash,
      heading: document.querySelector("main h1")?.textContent?.trim() ?? null,
      linksAndControls: Array.from(document.querySelectorAll<HTMLElement>(controls)).map((node) => {
        const href = node.getAttribute("href");
        let destination = null;
        if (href !== null) {
          try {
            const target = new URL(href, location.href);
            destination =
              target.origin === location.origin
                ? target.pathname + target.search + target.hash
                : target.href;
          } catch {
            destination = href;
          }
        }
        return {
          label:
            node.getAttribute("aria-label") ||
            node.getAttribute("title") ||
            node.textContent?.trim().replace(/\s+/g, " ").slice(0, 500) ||
            node.getAttribute("placeholder") ||
            "",
          tag: node.tagName.toLowerCase(),
          href,
          destination,
          visible: !!node.getClientRects().length && getComputedStyle(node).visibility !== "hidden",
          expanded: node.getAttribute("aria-expanded"),
          controls: node.getAttribute("aria-controls"),
          formAction: node.getAttribute("formaction"),
          type: node.getAttribute("type"),
          destinationReview: destination
            ? "reconcile-with-independent-owner-approval"
            : "classify-control-and-resolve-navigation-if-applicable",
        };
      }),
    }),
    { state, controls },
  );
}

async function capture(page: Page, folder: string, state: string, fullPage = false) {
  await page.screenshot({
    path: `${folder}/${state}.png`,
    fullPage,
    animations: "disabled",
  });
}

async function reviewControls(page: Page, folder: string, state: string, width: number) {
  const targets = page.locator(controls);
  const count = await targets.count();
  const results: { index: number; label: string; state: string; screenshot?: string }[] = [];
  for (let index = 0; index < count; index++) {
    const target = targets.nth(index);
    if (!(await target.isVisible()) || !(await target.isEnabled())) continue;
    const label = await target.evaluate(
      (node) => node.getAttribute("aria-label") || node.textContent?.trim() || node.tagName,
    );
    const prefix = `${state}-control-${String(index).padStart(3, "0")}`;
    // The skip link is visually hidden until focused; its intended state is keyboard-only.
    const keyboardOnly = await target.evaluate((node) => node.classList.contains("sr-only"));
    if (width >= 1024 && !keyboardOnly) {
      await target.evaluate((node) => node.scrollIntoView({ block: "center", inline: "nearest" }));
      await target.hover();
      await capture(page, folder, `${prefix}-hover`);
      results.push({ index, label, state: "hover", screenshot: `${prefix}-hover.png` });
    }
    // Establish keyboard modality before focusing an individual control.
    // This is focus-state evidence, not a claim of complete tab-order verification.
    await page.keyboard.press("Tab");
    await target.focus();
    await expect(target).toBeFocused();
    await capture(page, folder, `${prefix}-focus`);
    results.push({ index, label, state: "focus", screenshot: `${prefix}-focus.png` });
  }
  return results;
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 026 Kovas actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-026/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let captureStatus = "incomplete";
      try {
        await page.goto("/gpts");
        await settle(page);
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Kovas");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        await expect(
          page.getByRole("link", { name: "Explore Kovas", exact: true }).first(),
        ).toHaveAttribute("href", "/assistants");
        await expect(
          page.getByRole("link", { name: "Create a Kova", exact: true }).first(),
        ).toHaveAttribute("href", "/kovas");
        await expect(
          page.locator(".kova-public-header img[src='/kova-logo.png']").first(),
        ).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        const faqSummaries = page.locator(".kovas-faq details > summary");
        await expect(faqSummaries).toHaveCount(4);
        for (let index = 0; index < (await faqSummaries.count()); index++) {
          const summary = faqSummaries.nth(index);
          const state = `faq-${index + 1}`;
          await summary.click();
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `${state}-open`, true);
          states.push(await inventory(page, `${state}-open`));
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `${state}-closed`, true);
          states.push(await inventory(page, `${state}-closed`));
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(...(await reviewControls(page, folder, "mobile-navigation-open", width)));
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
          states.push(await inventory(page, "mobile-navigation-closed"));
        }
        const footerToggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await footerToggles.count()); index++) {
          const toggle = footerToggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          const state = `footer-group-${index + 1}`;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          await capture(page, folder, `${state}-open`, true);
          states.push(await inventory(page, `${state}-open`));
          interactions.push(...(await reviewControls(page, folder, `${state}-open`, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `${state}-closed`, true);
          states.push(await inventory(page, `${state}-closed`));
        }
        for (const [label, requested] of [
          ["Explore Kovas", "/assistants"],
          ["Create a Kova", "/kovas"],
          ["Open Kovas workspace", "/kovas"],
          ["Community directory", "/assistants"],
          ["Compare plans", "/pricing"],
          ["Privacy", "/privacy"],
        ]) {
          await page.goto("/gpts");
          await settle(page);
          await page.getByRole("link", { name: label, exact: true }).first().click();
          await expect(page).not.toHaveURL(/\/gpts$/);
          // The root hydration marker may persist while a lazy route is pending.
          // Preserve the transient frame, then require the actual destination UI.
          const pending = `handoff-${label.toLowerCase().replaceAll(" ", "-")}-initial`;
          await capture(page, folder, pending, true);
          states.push(await inventory(page, pending));
          await settle(page);
          const heading = page.getByRole("heading", {
            level: 1,
            name:
              requested === "/assistants"
                ? "KovaGPT Assistants"
                : requested === "/kovas"
                  ? "Custom Kovas"
                  : undefined,
            exact: true,
          });
          await expect(heading.first()).toBeVisible({ timeout: 30_000 });
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const state = `handoff-${label.toLowerCase().replaceAll(" ", "-")}-settled-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        captureStatus = "passed";
      } finally {
        const manifest = {
          sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
          sourceRoute: "/gpts",
          viewport: { width, height },
          theme,
          evidence: "built-browser",
          designApproval: "pending",
          destinationApprovals: "independent-and-pending",
          status: captureStatus,
          states,
          interactions,
        };
        await writeFile(`${folder}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
        await context.close();
      }
    });

    for (const route of batchOne) {
      test(`Batch 1 discover destination controls ${route} ${theme} ${width}`, async ({ browser }) => {
        const slug = route === "/" ? "home" : route.slice(1).replaceAll("/", "-");
        const folder = `${root}/batch-1/${slug}/${theme}-${width}`;
        await mkdir(folder, { recursive: true });
        const { context, page } = await openPage(browser, theme, width, height);
        const states: Awaited<ReturnType<typeof inventory>>[] = [];
        try {
          await page.goto(route);
          await settle(page);
          states.push(await inventory(page, "default"));
          const menu = page.getByRole("button", { name: "Open navigation" });
          if (await menu.isVisible()) {
            await menu.click();
            states.push(await inventory(page, "mobile-navigation-open"));
            await page.keyboard.press("Escape");
          }
          const details = page.locator("details > summary");
          for (let index = 0; index < (await details.count()); index++) {
            const summary = details.nth(index);
            if (!(await summary.isVisible())) continue;
            if (
              !(await summary.evaluate((node) => (node.parentElement as HTMLDetailsElement).open))
            ) {
              await summary.click();
              states.push(await inventory(page, `details-${index + 1}-open`));
              await summary.click();
            }
          }
          const toggles = page.locator(".kova-footer-group-toggle");
          for (let index = 0; index < (await toggles.count()); index++) {
            const toggle = toggles.nth(index);
            if (!(await toggle.isVisible())) continue;
            await toggle.click();
            states.push(await inventory(page, `footer-group-${index + 1}-open`));
            await toggle.click();
          }
        } finally {
          await writeFile(
            `${folder}/manifest.json`,
            JSON.stringify(
              {
                sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
                sourceRoute: route,
                viewport: { width, height },
                theme,
                scope: "initial discovery; dynamic and unresolved controls remain pending",
                states,
              },
              null,
              2,
            ) + "\n",
          );
          await context.close();
        }
      });
    }
  }
}
