import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { installAuthenticatedFixture } from "./authenticated-fixture";
import { waitForKovaHydration } from "./hydration";
import {
  PUBLIC_WEBSITE_PAGES,
  PUBLIC_WEBSITE_FOOTER,
} from "../../src/lib/public-website-catalog.mjs";

function evidenceDirectory(projectName: string) {
  const root = "artifacts/public-website";
  return projectName ? `${root}/${projectName}` : root;
}
const inventory = JSON.parse(
  await readFile("docs/public-website/route-inventory.json", "utf8"),
) as { paths: string[] };
test.beforeEach(async () => {
  await mkdir(evidenceDirectory(test.info().project.name), { recursive: true });
});

test("implemented homepage, pricing tabs, FAQ, restored responsive asset, and responsive evidence", async ({
  page,
  context,
}, testInfo) => {
  const evidence = evidenceDirectory(testInfo.project.name);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  if (process.env.KOVA_BUILD_SHA)
    await expect(page.locator('meta[name="kova-build"]')).toHaveAttribute(
      "content",
      process.env.KOVA_BUILD_SHA,
    );
  await expect(
    page.getByRole("heading", { name: "Question what’s next", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with Google", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".public-classroom img")).toHaveAttribute(
    "src",
    "/images/classroom-hero-restored.webp",
  );
  await expect
    .poll(() =>
      page
        .locator(".public-classroom img")
        .evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({ path: `${evidence}/desktop-hero.png` });
  await page.screenshot({ path: `${evidence}/desktop-full.png`, fullPage: true });
  await page.locator(".public-plans").screenshot({ path: `${evidence}/pricing-individual.png` });
  await page.getByRole("button", { name: "Business and Enterprise", exact: true }).click();
  const workplacePlans = page.locator(".public-business-plans");
  await expect(workplacePlans).toBeVisible();
  await expect(
    workplacePlans.getByRole("heading", { name: "Business", exact: true }),
  ).toBeVisible();
  await expect(workplacePlans.getByRole("link", { name: "Get Business" })).toHaveAttribute(
    "href",
    "/team",
  );
  await expect(workplacePlans).toContainText("$20");
  await expect(workplacePlans).toContainText("$100–$10,000");
  await expect(workplacePlans).toContainText("do not roll over");
  await page
    .locator(".public-plans")
    .screenshot({ path: `${evidence}/pricing-team-enterprise.png` });
  await page.getByRole("button", { name: "Individual", exact: true }).click();
  const summary = page
    .locator(".public-website-faq summary")
    .filter({ hasText: "What is KovaGPT and how does it work?" });
  await summary.focus({ timeout: 10000 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".public-website-faq details").first()).toHaveAttribute("open", "");
  await page.locator(".public-website-faq").screenshot({ path: `${evidence}/faq.png` });
  await page.locator("footer").screenshot({ path: `${evidence}/footer.png` });
  for (const [width, height] of [
    [320, 700],
    [375, 812],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow, `horizontal overflow at ${width}`).toBe(false);
    if (width === 390) {
      // A fresh page avoids inheriting the FAQ focus and scroll position
      // from the desktop screenshots.
      const mobilePage = await context.newPage();
      try {
        await mobilePage.setViewportSize({ width, height });
        mobilePage.on("pageerror", (error) => errors.push(error.message));
        await mobilePage.goto("/");
        await expect(mobilePage.locator("html")).toHaveAttribute("data-kova-hydration", "ready");
        await expect(
          mobilePage.getByRole("heading", { name: "Question what’s next", exact: true }),
        ).toBeVisible();
        await expect(mobilePage.getByRole("link", { name: "Explore KovaGPT" })).toHaveCount(0);
        await mobilePage.evaluate(() => document.fonts.ready);
        await expect.poll(() => mobilePage.evaluate(() => window.scrollY)).toBe(0);
        await mobilePage.screenshot({ path: `${evidence}/mobile-hero.png` });
        await mobilePage.screenshot({ path: `${evidence}/mobile-home.png`, fullPage: true });
      } finally {
        await mobilePage.close();
      }
    }
  }
  expect(errors).toEqual([]);
});

test("every information route and footer destination resolves with meaningful content", async ({
  page,
  request,
}, testInfo) => {
  const evidence = evidenceDirectory(testInfo.project.name);
  const results: { path: string; status: number; title?: string }[] = [];
  const extras = [
    "/",
    "/login",
    "/signup",
    "/pricing",
    "/about",
    "/help",
    "/changelog",
    "/status",
    "/developers",
    "/terms",
    "/privacy",
    "/refund",
    "/transparency",
    "/accessibility",
  ];
  const paths = new Set([
    ...inventory.paths,
    ...PUBLIC_WEBSITE_PAGES.map((item) => item.path),
    ...PUBLIC_WEBSITE_FOOTER.flatMap((group) => group.links.map((link) => link.to)),
    ...extras,
  ]);
  for (const path of paths) {
    // The shared preview can reset an idle socket under concurrent browser load.
    // Retry only the read-only transport reset; keep all HTTP/content checks strict.
    const response = await request.get(path, { maxRetries: 1 });
    const body = await response.text();
    results.push({ path, status: response.status() });
    expect(response.ok(), path).toBe(true);
    expect(body, path).not.toContain("This page isn’t available");
    expect(body, path).toContain("main-content");
  }
  await writeFile(`${evidence}/route-results.json`, JSON.stringify(results, null, 2));
  for (const [name, path, heading] of [
    ["product", "/features/projects", "Projects"],
    ["developer", "/developers/responses", "Responses API"],
    ["help", "/help/files", "File help"],
    ["legal", "/legal/billing", "Billing terms"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/${name}-page.png`, fullPage: true });
  }
});

test("article outline keeps the destination below the sticky header", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/help/files");
  const section = page.locator("#section-1");
  const header = page.locator(".kova-public-header");
  let link = page
    .getByRole("complementary", { name: "On this page" })
    .locator('a[href="#section-1"]');

  // Phones hide the side outline and show the folding "On this page" list instead.
  // Wait until the article has rendered one of the two before choosing.
  const phoneOutline = page.locator(".public-phone-outline > summary");
  await expect(link.or(phoneOutline).filter({ visible: true })).toHaveCount(1);
  if (await phoneOutline.isVisible()) {
    await phoneOutline.click();
    link = page.getByRole("navigation", { name: "Page sections" }).locator('a[href="#section-1"]');
  }
  await link.press("Enter");
  await expect(page).toHaveURL(/#section-1$/u);
  await expect(section.getByRole("heading", { level: 2 })).toBeInViewport();
  await expect(async () => {
    const destination = await section.boundingBox();
    const stickyHeader = await header.boundingBox();
    expect(destination!.y).toBeGreaterThanOrEqual(stickyHeader!.y + stickyHeader!.height);
  }).toPass({ timeout: 5_000 });
});

test("email entry uses the existing auth route and does not submit a real account", async ({
  page,
}, testInfo) => {
  const evidence = evidenceDirectory(testInfo.project.name);
  await page.goto("/login?return_to=%2Fpricing%3Fplan%3Dplus_monthly");
  await page
    .getByRole("textbox", { name: "Email address", exact: true })
    .fill("public-preview@example.invalid");
  await page.screenshot({ path: `${evidence}/authentication.png` });
  await page.getByRole("button", { name: "Use a password instead" }).click();
  await expect(page).toHaveURL(/\/auth\?email=public-preview%40example\.invalid/);
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
});

test("hosted checkout starts automatically and fails safely without configured payments", async ({
  page,
}, testInfo) => {
  const evidence = evidenceDirectory(testInfo.project.name);
  // This workflow deliberately builds without payment credentials. The fixture
  // owns authentication only; this is not real Stripe acceptance evidence.
  await installAuthenticatedFixture(page);
  const stripeRequests: string[] = [];
  page.on("request", (request) => {
    if (/(?:^|\.)stripe\.(?:com|network)$/u.test(new URL(request.url()).hostname))
      stripeRequests.push(request.method());
  });
  await page.goto("/pricing");
  await waitForKovaHydration(page);
  const start = page.getByRole("button", { name: "Upgrade to Plus", exact: true });
  await start.click();
  await expect(page).toHaveURL(/\/subscribe\?plan=plus_monthly/);
  const dialog = page.getByRole("main");
  // The credential-free fixture must never invent a usable payment session.
  await expect(dialog.locator('[data-checkout-state="error"]')).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Secure checkout could not open.");
  await expect(dialog.getByRole("button", { name: "Retry checkout", exact: true })).toBeVisible();
  await expect(dialog.locator("iframe")).toHaveCount(0);
  await page.screenshot({ path: `${evidence}/checkout-unavailable.png` });
  await page.getByRole("link", { name: "Back to plans", exact: true }).click();
  await expect(page).toHaveURL(/\/pricing/);
  await expect(page.getByRole("button", { name: "Upgrade to Plus", exact: true })).toBeVisible();
  expect(stripeRequests).toEqual([]);
});

// These are raw browser captures used to review and update the intentional
// signed-out design change. The normal visual suite still compares committed baselines.
test("collect exact guest visual baselines for review", async ({ browser }, testInfo) => {
  // Four sequential browser contexts share one test deadline, including screenshot and teardown.
  test.setTimeout(120_000);
  const evidence = evidenceDirectory(testInfo.project.name);
  for (const [project, width, height] of [
    ["phone-390x844", 390, 844],
    ["desktop-1440x900", 1440, 900],
  ] as const) {
    for (const theme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        isMobile: project.startsWith("phone"),
        hasTouch: project.startsWith("phone"),
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Question what’s next");
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator(".public-classroom img")).toHaveJSProperty("complete", true);
      await page.screenshot({
        path: `${evidence}/account-entry-${theme}-${project}-linux.png`,
        animations: "disabled",
        caret: "hide",
        scale: "css",
      });
      await context.close();
    }
  }
});

test("refund policy preserves working section navigation and billing support links", async ({
  browser,
}) => {
  for (const width of [390, 1440]) {
    for (const theme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height: 900 },
        colorScheme: theme,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await page.goto("/refund");
        await waitForKovaHydration(page);
        const main = page.getByRole("main");
        await expect(main.getByRole("heading", { level: 1, name: "Refund Policy" })).toBeVisible();
        await expect(main.locator("[data-legal-section]")).toHaveCount(3);
        const contents = main.locator(width === 390 ? ".legal-toc-mobile" : ".legal-toc-aside");
        if (width === 390) await contents.locator("summary").click();
        await contents.getByRole("link", { name: "Cancel subscription" }).click();
        await expect(page).toHaveURL(/#cancel-subscription$/);
        await expect(main.locator("#cancel-subscription")).toBeInViewport();
        if (width === 390) await expect(contents).not.toHaveAttribute("open", "");
        await expect(main.locator('a[href="mailto:support@kovagpt.com"]')).toHaveCount(2);
        await expect(main.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
          "href",
          "/privacy",
        );
        await expect(main.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
          "href",
          "/terms",
        );
        await main.getByRole("link", { name: "Back to top" }).click();
        await expect(page).toHaveURL(/#main-content$/);
        await expect(main.getByRole("heading", { level: 1 })).toBeInViewport();
      } finally {
        await context.close();
      }
    }
  }
});

test("legal directory searches real policy entries and navigates to their documents", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  for (const width of [390, 1440]) {
    for (const theme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height: 900 },
        colorScheme: theme,
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await page.goto("/legal");
        await waitForKovaHydration(page);
        const main = page.getByRole("main");
        await expect(
          main.getByRole("heading", { level: 1, name: "Legal and policies" }),
        ).toBeVisible();
        await expect(main.getByRole("status")).toHaveText("9 results");
        await expect(main.locator(".kova-legal-directory-link")).toHaveCount(9);
        const published = main.locator('[aria-labelledby="published-policies"]');
        for (const path of ["/terms", "/privacy", "/refund"]) {
          await expect(published.locator('a[href="' + path + '"]')).toHaveCount(1);
        }
        const hrefs = await main
          .locator(".kova-legal-directory-link")
          .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
        for (const href of hrefs) {
          const response = await context.request.get(href, { maxRetries: 1 });
          expect(response.ok(), href).toBe(true);
          expect(await response.text(), href).not.toContain("This page isn’t available");
        }
        const search = main.getByRole("searchbox", { name: "Search policies" });
        await search.fill("refund");
        await expect(main.getByRole("status")).toHaveText("1 result");
        await expect(main.locator(".kova-legal-directory-link")).toHaveCount(1);
        await search.press("Escape");
        await expect(search).toHaveValue("");
        await expect(main.getByRole("status")).toHaveText("9 results");
        await search.fill("no-matching-policy-xyz");
        await expect(main.getByRole("heading", { name: "No matching policies" })).toBeVisible();
        await main.getByRole("button", { name: "Clear search", exact: true }).click();
        await expect(search).toBeFocused();
        await expect(main.getByRole("status")).toHaveText("9 results");
        await search.fill("privacy");
        await main.getByRole("button", { name: "Clear policy search" }).click();
        await expect(search).toHaveValue("");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ).toBe(true);
        await published.locator('a[href="/refund"]').click();
        await expect(page).toHaveURL(/\/refund$/);
        await expect(page.getByRole("heading", { level: 1, name: "Refund Policy" })).toBeVisible();
        await page.goto("/legal");
        await waitForKovaHydration(page);
        await page.getByRole("main").locator('a[href="/contact-support"]').click();
        await expect(page).toHaveURL(/\/contact-support$/);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }
  }
});

test("approved Chat showcase aligns cards and inherits both themes at every review viewport", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const evidence = evidenceDirectory(testInfo.project.name);
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 700],
  ]) {
    for (const theme of ["dark", "light"] as const) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await page.goto("/features/chat");
        await waitForKovaHydration(page);
        await page.evaluate(() => document.fonts.ready);
        const main = page.locator("main.chat-pop");
        await expect(main.getByRole("heading", { level: 1, name: "Chat" })).toBeVisible();
        await expect(main.locator(".public-article-label")).toHaveCount(0);
        await expect(main.getByRole("navigation", { name: "Breadcrumb" })).toHaveText(
          "KovaGPT / Chat",
        );
        await expect(main.locator(".pop-card")).toHaveCount(2);
        await expect(main.locator(".pop-card h2").first()).toHaveText("Describe the outcome");
        await expect(main.locator(".pop-card h2").last()).toHaveText("Keep the useful context");
        await expect(
          main.getByRole("link", { name: "Start chatting", exact: true }),
        ).toHaveAttribute("href", "/");
        const layout = await main.evaluate((node) => {
          const cards = Array.from(node.querySelectorAll(".pop-card"));
          const [first, second] = cards.map((card) => card.getBoundingClientRect());
          const tops = (selector: string) =>
            cards.map((card) => card.querySelector(selector)!.getBoundingClientRect().top);
          const [headingA, headingB] = tops(".pop-text h2");
          const [copyA, copyB] = tops(".pop-text p");
          const style = getComputedStyle(node);
          const accent = getComputedStyle(node.querySelector(".pop-hero strong")!).color;
          const muted = getComputedStyle(node.querySelector(".pop-text p")!).color;
          return {
            widthDifference: Math.abs(first.width - second.width),
            heightDifference: Math.abs(first.height - second.height),
            headingDifference: Math.abs(headingA - headingB),
            copyDifference: Math.abs(copyA - copyB),
            gap: innerWidth >= 768 ? second.left - first.right : second.top - first.bottom,
            equalPanels:
              getComputedStyle(cards[0]).backgroundColor ===
              getComputedStyle(cards[1]).backgroundColor,
            neutralIcons: Array.from(
              node.querySelectorAll(".pop-symbol, .pop-layer-icon, .pop-links svg"),
            ).every((element) => getComputedStyle(element).color === muted),
            accentDistinct: accent !== muted && accent !== style.color,
            fits: document.documentElement.scrollWidth <= innerWidth + 1,
          };
        });
        expect(layout.equalPanels).toBe(true);
        expect(layout.neutralIcons).toBe(true);
        expect(layout.accentDistinct).toBe(true);
        expect(layout.fits).toBe(true);
        expect(layout.gap).toBeCloseTo(width < 768 ? 12 : 16, 0);
        if (width >= 768) {
          expect(layout.widthDifference).toBeLessThanOrEqual(1);
          expect(layout.heightDifference).toBeLessThanOrEqual(1);
          expect(layout.headingDifference).toBeLessThanOrEqual(1);
          expect(layout.copyDifference).toBeLessThanOrEqual(1);
        }
        await page.screenshot({ path: `${evidence}/chat-${theme}-${width}.png`, fullPage: true });
        for (const link of await main.getByRole("link").all()) {
          const href = await link.getAttribute("href");
          expect(href).toBeTruthy();
          await link.focus();
          await expect(link).toBeFocused();
          if (href?.startsWith("/")) {
            const response = await context.request.get(href, { maxRetries: 1 });
            expect(response.ok(), href).toBe(true);
          }
        }
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }
  }
});

test("native iOS account entry excludes website marketing and checkout on phone and tablet", async ({
  browser,
  baseURL,
}, testInfo) => {
  const evidence = evidenceDirectory(testInfo.project.name);
  for (const [width, height, name] of [
    [390, 844, "iphone"],
    [1024, 1366, "ipad"],
  ] as const) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      userAgent: "Mozilla/5.0 KovaGPTNative/iOS KovaGPTApp/1.0",
    });
    try {
      await context.addInitScript(() => {
        Object.defineProperty(window, "webkit", {
          value: { messageHandlers: { kovaNative: { postMessage: () => {} } } },
        });
      });
      const page = await context.newPage();
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: "Welcome to KovaGPT", exact: true }),
      ).toBeVisible();
      await expect(page.locator("#public-sign-in-email")).toBeVisible();
      await expect(page.getByRole("button", { name: "Continue with email" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Need help signing in?" })).toHaveAttribute(
        "href",
        "/contact-support",
      );
      await expect(
        page.locator(".public-plans,.public-classroom,[data-kova-account-entry]"),
      ).toHaveCount(0);
      await expect(page.getByText("Use KovaGPT in your browser.")).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: `${evidence}/native-${name}-account-entry.png`,
        fullPage: true,
      });
    } finally {
      await context.close();
    }
  }
});

test("guest navigation does not post to authenticated server functions", async ({ page }) => {
  const denied: string[] = [];
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (
      path.startsWith("/_serverFn/") &&
      response.request().method() === "POST" &&
      response.status() === 401
    )
      denied.push(path);
  });
  for (const path of ["/", "/pricing", "/connections/etoro"]) {
    await page.goto(path);
    await waitForKovaHydration(page);
    await expect(page.locator("main").first()).toBeVisible();
    // Let the one-second operational event batch flush while the page is open.
    await page.waitForTimeout(1500);
  }
  expect(denied).toEqual([]);
});
