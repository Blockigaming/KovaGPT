import { PUBLISH_TASK_INTERVALS } from "../../src/lib/public-task-intervals.mjs";
import { test, expect, type Page, type Locator } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { waitForKovaHydration } from "./hydration";

// Element-only evidence must not have the sticky header covering its middle.
// The full viewport captures preserve the real sticky behavior.
const sectionCaptureStyle =
  "[data-public-shell] .kova-public-header { position: static !important; }";

// Full-document evidence must start at the document origin, not the scroll
// position of the last clicked control. Keep the actual sticky header and
// restore the interaction's scroll position after collecting the evidence.
async function captureFullPage(page: Page, options: { path: string; animations?: "disabled" }) {
  const position = await page.evaluate(() => {
    const previous = { left: window.scrollX, top: window.scrollY };
    window.scrollTo({ left: 0, top: 0, behavior: "instant" });
    return previous;
  });
  try {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const header = document.querySelector<HTMLElement>(
            "[data-public-shell] > .kova-public-header",
          );
          return (
            window.scrollX === 0 &&
            window.scrollY === 0 &&
            (!header ||
              !header.getClientRects().length ||
              Math.abs(header.getBoundingClientRect().top) <= 1)
          );
        }),
      )
      .toBe(true);
    await page.screenshot({ ...options, fullPage: true });
  } finally {
    if (position.left !== 0 || position.top !== 0) {
      await page.evaluate((previous) => {
        window.scrollTo({ ...previous, behavior: "instant" });
      }, position);
    }
  }
}

test("reviewed public pages render in both themes with original branding", async ({ browser }) => {
  test.setTimeout(240_000);
  const evidence = "artifacts/public-design";
  await mkdir(evidence, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    for (const [width, height] of [
      [1440, 900],
      [820, 1180],
      [390, 844],
    ] as const) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        for (const route of [
          "/contact-support",
          "/help",
          "/status",
          "/privacy",
          "/terms",
          "/refund",
          "/legal",
        ]) {
          // Tablet evidence is added one page at a time, starting with Support.
          if (width === 820 && route !== "/contact-support") continue;
          await openReviewedPage(page, route);
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          const main = page.locator("main");
          await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
          if (route === "/help" && width === 390) {
            const heading = main.getByRole("heading", { level: 1 });
            const kerning = await heading.evaluate((node) => {
              const style = getComputedStyle(node);
              const spacing = Number.parseFloat(style.letterSpacing) || 0;
              return spacing / Number.parseFloat(style.fontSize);
            });
            expect(kerning).toBeCloseTo(0.005, 3);
            await expect(heading).toHaveCSS("font-kerning", "normal");
            expect(await heading.evaluate((node) => getComputedStyle(node).fontFamily)).toContain(
              "Kova DM Sans",
            );
          }
          if (width === 390) {
            const launch = page.locator(".kova-public-header .kova-public-launch");
            await expect(launch).toBeVisible();
            await expect(launch).toHaveCSS("height", "34px");
            await expect(launch).toHaveCSS("min-width", "112px");
            const bounds = await launch.boundingBox();
            expect(bounds).not.toBeNull();
            expect(bounds!.width).toBeGreaterThanOrEqual(112);
            expect(bounds!.height).toBeCloseTo(34, 0);
            await expect(launch).toHaveText(/Open app/);
            await expect(launch).toHaveCSS("border-radius", "9999px");
          }
          const logo = page.locator(".kova-public-header img[src='/kova-logo.png']").first();
          await expect(logo).toBeVisible();
          await expect
            .poll(() => logo.evaluate((img) => (img as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(0);
          const problems = await main.evaluate((root) => {
            const failures: string[] = [];
            if (document.documentElement.scrollWidth > innerWidth + 1)
              failures.push("document overflow");
            for (const node of root.querySelectorAll<HTMLElement>("h1,h2,h3,p,li,a,summary")) {
              if (!node.getClientRects().length) continue;
              const rect = node.getBoundingClientRect();
              if (rect.left < -1 || rect.right > innerWidth + 1)
                failures.push("outside viewport: " + node.textContent?.slice(0, 60));
              const style = getComputedStyle(node);
              if (
                ["hidden", "clip"].includes(style.overflowY) &&
                node.scrollHeight > node.clientHeight + 2
              )
                failures.push("clipped: " + node.textContent?.slice(0, 60));
            }
            return failures;
          });
          const name = `${evidence}/review-${route.slice(1)}-${theme}-${width}`;
          await page.evaluate(() => window.scrollTo(0, 0));
          await captureFullPage(page, { path: name + ".png" });
          await expect(page.getByText("Explore all pages", { exact: true })).toHaveCount(0);
          await page.locator(".kova-public-footer").screenshot({
            path: name + "-footer.png",
            style: sectionCaptureStyle,
          });
          if (problems.length) console.warn(route, theme, width, problems);
        }
      } finally {
        await context.close();
      }
    }
  }
});

// Owner review of real click-driven UI, separate from the default full-page views.
// Controlled responses exercise error and accepted-request presentation without
// sending real support requests or making claims about production service health.
const interactionRoutes = [
  "/contact-support",
  "/help",
  "/status",
  "/privacy",
  "/terms",
  "/refund",
  "/legal",
] as const;
type EvidenceKind =
  | "actual-browser"
  | "controlled-response"
  | "controlled-network-failure"
  | "controlled-external-handoff";
type Capture = (
  name: string,
  target?: Locator,
  kind?: EvidenceKind,
  scope?: "element" | "full-page",
) => Promise<void>;

async function openReviewedPage(page: Page, route: string) {
  await page.goto(route);
  await expect(page).toHaveURL(new RegExp(route + "$"));
  await waitForKovaHydration(page);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  // Capture the settled built document, including loaded fonts, rather than
  // collecting an intermediate frame during route navigation.
  await expect
    .poll(async () => {
      try {
        return await page.evaluate(
          () => document.fonts.status === "loaded" && document.readyState === "complete",
        );
      } catch {
        return false;
      }
    })
    .toBe(true);
  await waitForKovaHydration(page);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
}

async function assertSupportTypography(target: Locator) {
  await expect(target).toBeVisible();
  const typography = await target.evaluate(async (node) => {
    const style = getComputedStyle(node);
    const text = node.textContent ?? "";
    const faces = await document.fonts.load(
      style.fontWeight + " " + style.fontSize + ' "Kova DM Sans"',
      text || "Search for answers",
    );
    await document.fonts.ready;
    return {
      family: style.fontFamily,
      loaded: faces.some((face) => face.status === "loaded"),
      kerning: style.fontKerning,
      synthesis: style.fontSynthesis,
      spacing: style.letterSpacing === "normal" ? 0 : Number.parseFloat(style.letterSpacing),
      overflow: node.scrollWidth - node.clientWidth,
    };
  });
  expect(typography.family).toContain("Kova DM Sans");
  expect(typography.loaded).toBe(true);
  expect(typography.kerning).toBe("normal");
  expect(typography.synthesis).toBe("none");
  expect(typography.spacing).toBeGreaterThanOrEqual(0);
  expect(typography.overflow).toBeLessThanOrEqual(1);
}

async function supportInteractions(page: Page, width: number, capture: Capture) {
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", { name: "Search support" });
  const topics = main.locator('[aria-labelledby="support-topics-heading"]');
  await assertSupportTypography(main.getByRole("heading", { level: 1 }));
  await assertSupportTypography(search);
  await assertSupportTypography(topics.getByRole("heading", { name: "Browse by topic" }));
  const hover = async (name: string, target: Locator) => {
    if (width === 1440) await captureHover(page, name, target, capture);
  };
  await search.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("border-radius", "9999px");
  await capture("01-search-focused", search);
  await search.fill("billing");
  await expect(topics.getByRole("heading", { name: "Search results" })).toBeVisible();
  const answers = topics.locator(".kova-support-answer");
  await expect(answers.first()).toBeVisible();
  if (width === 1440) {
    const searchBounds = (await search.boundingBox())!;
    const resultsBounds = (await topics.boundingBox())!;
    expect(Math.abs(searchBounds.x - resultsBounds.x)).toBeLessThan(2);
    expect(Math.abs(searchBounds.width - resultsBounds.width)).toBeLessThan(2);
  }
  await capture("02-search-results", answers.first());
  const first = answers.first();
  const second = answers.nth(1);
  await hover("answer", first.locator("summary"));
  await first.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await expect(first).toHaveCSS("border-radius", "16px");
  await capture("03-answer-expanded", first);
  await second.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await expect(second).toHaveAttribute("open", "");
  await expect(second).toHaveCSS("border-radius", "16px");
  const separation = await answers.first().evaluate((node) => {
    const next = node.nextElementSibling!;
    return next.getBoundingClientRect().top - node.getBoundingClientRect().bottom;
  });
  expect(separation).toBeGreaterThanOrEqual(8);
  await capture("03b-two-independent-expanded-cards", first);
  await first.locator("summary").click();
  await expect(first).not.toHaveAttribute("open", "");
  await expect(second).toHaveAttribute("open", "");
  await capture("03c-first-collapsed-second-open", first);
  await second.locator("summary").press("Enter");
  await expect(second).not.toHaveAttribute("open", "");
  await capture("03d-both-collapsed", second);
  const more = topics.getByRole("button", { name: "Show more answers" });
  await expect(more).toBeVisible();
  await hover("more-answers", more);
  const before = await answers.count();
  await more.click();
  expect(await answers.count()).toBeGreaterThan(before);
  await capture("04-more-answers", answers.nth(before));
  await search.fill("no-matching-answer-xyz987");
  const empty = topics.getByRole("heading", { name: "No matching answers" });
  await expect(empty).toBeVisible();
  const emptyBounds = (await main.locator(".kova-support-empty").boundingBox())!;
  const contactBounds = (await main.locator(".kova-support-contact").boundingBox())!;
  expect(contactBounds.y - emptyBounds.y - emptyBounds.height).toBeLessThanOrEqual(18);
  await expect(main.locator(".kova-support-empty")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await capture("05-no-results", empty);
  const browse = topics.getByRole("button", { name: "Browse all topics" });
  await hover("browse-all-topics", browse);
  await browse.click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(topics.getByRole("heading", { name: "Browse by topic" })).toBeVisible();
  await capture("06-browse-all-topics", search);
  await search.fill("billing");
  const clear = main.getByRole("button", { name: "Clear search", exact: true });
  await hover("clear-search", clear);
  await clear.click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await capture("06b-clear-search-button", search);
  // Capture every individual named topic, not only the Billing example.
  const cards = topics
    .locator("button")
    .filter({ has: page.locator("span.text-base.font-semibold") });
  const names = await cards.locator("span.text-base.font-semibold").allTextContents();
  expect(names).toHaveLength(9);
  for (const [index, name] of names.entries()) {
    const card = topics.getByRole("button").filter({ has: page.getByText(name, { exact: true }) });
    const id = String(index + 1).padStart(2, "0");
    await hover("topic-" + id, card);
    await card.click();
    const heading = topics.getByRole("heading", { name, exact: true });
    await assertSupportTypography(heading);
    await expect(answers.first()).toBeVisible();
    await assertSupportTypography(answers.first().locator("summary"));
    await capture("topic-" + id + "-selected", heading);
    await answers.first().locator("summary").click();
    await expect(answers.first()).toHaveAttribute("open", "");
    await expect(answers.first()).toHaveCSS("border-radius", "16px");
    await assertSupportTypography(answers.first().locator("p"));
    await capture("topic-" + id + "-answer-expanded", answers.first());
    const all = topics.getByRole("button", { name: "All topics" });
    if (index === 0) await hover("all-topics", all);
    await all.click();
    await expect(topics.getByRole("heading", { name: "Browse by topic" })).toBeVisible();
    if (index === 0) await capture("07-all-topics-return", search);
  }
  // Popular shortcuts are intentionally absent on phones per prior approval.
  const popular = main.locator(".kova-support-popular");
  if (width >= 768) {
    const questions = await popular.getByRole("button").allTextContents();
    expect(questions).toHaveLength(3);
    for (const [index, question] of questions.entries()) {
      const shortcut = popular.getByRole("button", { name: question, exact: true });
      await hover("popular-" + index, shortcut);
      await shortcut.click();
      await expect(search).toHaveValue(question);
      const exact = answers.filter({ has: page.getByText(question, { exact: true }) }).first();
      await expect(exact).toHaveAttribute("open", "");
      await capture("popular-" + index + "-selected", exact);
      await main.getByRole("button", { name: "Clear search", exact: true }).click();
    }
  } else {
    await expect(popular).toBeHidden();
    await capture("popular-shortcuts-hidden-on-mobile", search);
  }
  // Open the same exact-answer interaction through search on every viewport.
  await search.fill("What is KovaGPT?");
  await expect(answers.first()).toHaveAttribute("open", "");
  await capture("08-exact-question-auto-expanded", answers.first());
  await clear.click();

  // Each page-local navigation control is exercised independently.
  const destinations = [
    { id: "support-brand", href: "/contact-support", index: 0 },
    { id: "header-status", href: "/status", index: 0 },
    { id: "help-center", href: "/help", index: 0 },
    { id: "contact-support", href: "/help#support-form", index: 0 },
    { id: "bottom-status", href: "/status", index: 1 },
    { id: "privacy", href: "/privacy", index: 0 },
    { id: "refund", href: "/refund", index: 0 },
    { id: "back-to-kovagpt", href: "/", index: 0 },
  ];
  for (const { id, href, index } of destinations) {
    await openReviewedPage(page, "/contact-support");
    const link = main.locator('a[href="' + href + '"]').nth(index);
    await hover("link-" + id, link);
    await link.click();
    await expect
      .poll(() => {
        const url = new URL(page.url());
        return url.pathname + url.hash;
      })
      .toBe(href);
    await waitForKovaHydration(page);
    const target = href === "/help#support-form" ? page.locator("#support-email") : undefined;
    if (target) await expect(target).toBeVisible();
    await capture("link-" + id + "-destination", target);
  }
  await openReviewedPage(page, "/contact-support");
  const email = main.getByRole("link", { name: "Email us", exact: true });
  await expect(email).toHaveAttribute("href", "mailto:support@kovagpt.com");
  await hover("email-link", email);
  // Observe the actual click without launching a native mail client or sending mail.
  await email.evaluate((element) => {
    element.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        element.setAttribute("data-review-mailto-clicked", "true");
      },
      { once: true },
    );
  });
  await email.click();
  await expect(email).toHaveAttribute("data-review-mailto-clicked", "true");
  await capture("email-link-native-handoff", email, "controlled-external-handoff");
}

async function assertSharedPublicBranding(page: Page, footer: Locator) {
  const headerLogo = page
    .locator(".kova-public-header, .public-website-header")
    .locator('img[src="/kova-logo.png"]')
    .first();
  const footerLogo = footer.locator('img[src="/kova-logo.png"]');
  await expect(headerLogo).toBeVisible();
  await expect(footerLogo).toHaveCount(1);
  await expect(footerLogo).toBeVisible();
  const dark = await page.locator("html").evaluate((node) => node.classList.contains("dark"));
  if (dark) {
    await expect(headerLogo).toHaveCSS("border-radius", "50%");
    await expect(footerLogo).toHaveCSS("border-radius", "50%");
  }
  if (page.viewportSize()!.width >= 1024) {
    const wordmark = footer.locator(".kova-footer-brand .public-website-brand > span");
    const products = footer.locator(".kova-footer-nav h2").first();
    await expect(products).toContainText("Products");
    const wordmarkBounds = (await wordmark.boundingBox())!;
    const productsBounds = (await products.boundingBox())!;
    const wordmarkCenter = wordmarkBounds.y + wordmarkBounds.height / 2;
    const productsCenter = productsBounds.y + productsBounds.height / 2;
    expect(Math.abs(wordmarkCenter - productsCenter)).toBeLessThanOrEqual(3);
  }
}

async function assertPublicFooter(page: Page) {
  const footer = page.locator("[data-public-shell] > .kova-public-footer");
  await expect(footer).toHaveCount(1);
  await expect(footer).toBeVisible();
  const brand = footer.getByRole("link", { name: "KovaGPT home", exact: true });
  await expect(brand).toBeVisible();
  const typography = await brand.evaluate(async (node) => {
    const style = getComputedStyle(node);
    const faces = await document.fonts.load(
      style.fontWeight + " " + style.fontSize + ' "Kova DM Sans"',
      "KovaGPT",
    );
    return { family: style.fontFamily, loaded: faces.some((face) => face.status === "loaded") };
  });
  expect(typography.family).toContain("Kova DM Sans");
  expect(typography.loaded).toBe(true);
  await expect(footer.getByRole("navigation", { name: "Footer navigation" })).toBeVisible();
  const main = page.getByRole("main");
  const mainBounds = (await main.boundingBox())!;
  const footerBounds = (await footer.boundingBox())!;
  expect(footerBounds.y).toBeGreaterThanOrEqual(mainBounds.y + mainBounds.height - 1);
  expect(footerBounds.height).toBeGreaterThan(0);
  await assertSharedPublicBranding(page, footer);
  return footer;
}

async function assertCenteredChevron(control: Locator, icon: Locator) {
  await expect(icon).toHaveCount(1);
  await expect(icon).toBeVisible();
  const controlBounds = (await control.boundingBox())!;
  const iconBounds = (await icon.boundingBox())!;
  expect(iconBounds.x).toBeGreaterThan(controlBounds.x + controlBounds.width / 2);
  const rightInset = controlBounds.x + controlBounds.width - iconBounds.x - iconBounds.width;
  expect(rightInset).toBeGreaterThanOrEqual(8);
  const controlCenter = controlBounds.y + controlBounds.height / 2;
  const iconCenter = iconBounds.y + iconBounds.height / 2;
  expect(Math.abs(controlCenter - iconCenter)).toBeLessThanOrEqual(2);
}

async function helpInteractions(page: Page, width: number, capture: Capture) {
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", { name: "Search help", exact: true });
  const answers = main.locator('[aria-labelledby="answers-heading"]');
  const toggles = answers.locator(".kova-help-faq-toggle");
  await expect(search).toHaveCSS("border-radius", "9999px");
  await capture("00-search-idle");
  await search.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("border-radius", "9999px");
  await expect(search).toHaveCSS("border-top-width", "1px");
  await expect(search).toHaveCSS("box-shadow", "none");
  await capture("01-search-focused");
  await search.fill("cancel subscription");
  await expect(answers.getByRole("heading", { name: "Search results" })).toBeVisible();
  await expect(toggles.first()).toBeVisible();
  if (width === 390) {
    const label = main.locator(".kova-help-topic-label");
    const heading = answers.locator("#answers-heading");
    await expect(label).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS("font-size", "14px");
    const headerBounds = (await answers.locator(".kova-help-answers-header").boundingBox())!;
    const listBounds = (await answers.locator(".kova-help-answer-list").boundingBox())!;
    expect(listBounds.y - headerBounds.y - headerBounds.height).toBeCloseTo(6, 0);
  }
  await expect(toggles.first()).toHaveCSS("padding-left", width === 390 ? "16px" : "24px");
  await capture("02-search-results");
  await toggles.first().click();
  await expect(toggles.first()).toHaveAttribute("aria-expanded", "true");
  const expanded = answers.locator("article").first();
  const region = expanded.getByRole("region");
  await expect(region).toHaveCSS("padding-left", width === 390 ? "16px" : "24px");
  await expect(region).toHaveCSS("padding-right", width === 390 ? "16px" : "24px");
  await expect(region).toHaveCSS("padding-top", "18px");
  const paragraph = region.locator("p");
  await expect(paragraph).toHaveCSS("text-align", "start");
  await expect(paragraph).toHaveCSS("font-size", "15px");
  const questionBounds = (await expanded.locator(".kova-help-faq-label").boundingBox())!;
  const answerBounds = (await paragraph.boundingBox())!;
  expect(Math.abs(questionBounds.x - answerBounds.x)).toBeLessThanOrEqual(1);
  const questionBottom = questionBounds.y + questionBounds.height;
  expect(answerBounds.y - questionBottom).toBeGreaterThanOrEqual(18);
  const arrow = expanded.locator(".kova-help-faq-chevron");
  await assertCenteredChevron(toggles.first(), arrow);
  await expect(arrow).toHaveCSS("rotate", "180deg");
  await capture("03-answer-expanded", expanded);
  await capture("03b-expanded-answer-detail", expanded, "actual-browser", "element");
  await toggles.first().press("Enter");
  await expect(toggles.first()).toHaveAttribute("aria-expanded", "false");
  await expect(arrow).toHaveCSS("rotate", "0deg");
  await expect(region).toBeHidden();
  await capture("03c-answer-collapsed", expanded);
  await search.fill("no-matching-answer-xyz987");
  await expect(answers.getByRole("heading", { name: "No matching answers" })).toBeVisible();
  await expect(answers.locator(".kova-help-empty")).toHaveCSS("padding-top", "54px");
  await expect(answers.locator(".kova-help-empty")).toHaveCSS("padding-bottom", "42px");
  await capture("04-no-results", answers.getByRole("heading", { name: "No matching answers" }));
  await answers.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(answers.getByRole("heading", { name: "All answers" })).toBeVisible();
  await capture("05-search-cleared");
  if (width === 390) {
    const category = main.getByRole("combobox", { name: "Help category" });
    await category.selectOption("Billing & plans");
    await expect(category).toHaveValue("Billing & plans");
    await assertCenteredChevron(category, main.locator(".kova-help-mobile-category svg"));
    await expect(category).toHaveCSS("appearance", "none");
    await capture("06b-mobile-category-chevron", category);
  } else {
    await main
      .getByRole("navigation", { name: "Help categories" })
      .getByRole("button", { name: /^Billing & plans/ })
      .click();
  }
  await expect(
    answers.getByRole("heading", { level: 2, name: "Billing & plans", exact: true }),
  ).toBeVisible();
  await capture(
    "06-category-selected",
    answers.getByRole("heading", { level: 2, name: "Billing & plans", exact: true }),
  );
  if (width === 390) await main.getByRole("combobox", { name: "Help category" }).selectOption("");
  else
    await main
      .getByRole("navigation", { name: "Help categories" })
      .getByRole("button", { name: /^All topics/ })
      .click();
  await expect(
    answers.getByRole("heading", { level: 2, name: "All answers", exact: true }),
  ).toBeVisible();
  const before = await toggles.count();
  const more = answers.getByRole("button", { name: "Show more answers" });
  await expect(more).toHaveCSS("border-radius", "9999px");
  await expect(more).toHaveCSS("padding-left", "28px");
  if (width === 1440) await captureHover(page, "show-more-answers", more, capture);
  await more.click();
  expect(await toggles.count()).toBeGreaterThan(before);
  await capture("07-more-answers", toggles.nth(before));
  const footer = await assertPublicFooter(page);
  await capture("07b-after-more-complete-page", undefined, "actual-browser", "full-page");
  await capture("07c-after-more-footer", footer, "actual-browser", "element");
  await more.scrollIntoViewIfNeeded();
  await capture("07d-more-button-and-next-section", more);
  const guide = main.locator(".kova-guided-help");
  const guideBounds = (await guide.boundingBox())!;
  expect(Math.abs(guideBounds.x + guideBounds.width / 2 - width / 2)).toBeLessThanOrEqual(2);
  await guide.locator("summary").click();
  await expect(guide).toHaveAttribute("open", "");
  await assertCenteredChevron(guide.locator("summary"), guide.locator("summary svg"));
  await expect(guide.locator("summary svg")).toHaveCSS("rotate", "180deg");
  for (const control of await guide.locator("select").all()) {
    await expect(control).toHaveCSS("appearance", "none");
    await assertCenteredChevron(control, control.locator("..").locator("svg"));
  }
  await capture("08-guided-help-open", guide.locator("summary"));
  await capture("08b-guided-help-complete", guide, "actual-browser", "element");
  await guide.getByRole("searchbox", { name: "Search help issues" }).fill("subscription");
  const issue = guide.getByRole("combobox", { name: "Help issue" });
  const choices = await issue.locator("option").count();
  if (choices > 1) await issue.selectOption({ index: 1 });
  for (const label of ["Help browser", "Help connection", "Help plan", "Help stage"]) {
    await guide.getByRole("combobox", { name: label, exact: true }).selectOption({ index: 1 });
  }
  await expect(guide.getByRole("list", { name: "Troubleshooting steps" })).toBeVisible();
  await capture(
    "09-guided-help-result",
    guide.getByRole("list", { name: "Troubleshooting steps" }),
  );
  await capture("09b-guided-help-result-complete", guide, "actual-browser", "element");
  await guide.locator("summary").click();
  await main
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Contact support" })
    .click();
  await expect(page).toHaveURL(/#support-form$/);
  const form = main.locator("#support-form form");
  await expect(form).toBeVisible();
  const email = form.locator("#support-email");
  const message = form.locator("#support-message");
  await capture("10-support-form", email);
  const topicTrigger = form.locator("#support-topic");
  await assertCenteredChevron(topicTrigger, topicTrigger.locator("svg"));
  await capture("10b-support-topic-chevron", topicTrigger);
  await topicTrigger.click();
  const topicSearch = page.getByRole("combobox", { name: "Search support topics" });
  await expect(topicSearch).toBeVisible();
  await capture("11-topic-picker-open");
  await topicSearch.fill("billing");
  await expect(page.getByRole("option", { name: "Billing & subscription" })).toBeVisible();
  await capture("12-topic-picker-filtered");
  await page.getByRole("option", { name: "Billing & subscription" }).click();
  await expect(form.locator("#support-topic")).toContainText("Billing & subscription");
  let requestCount = 0;
  let responseMode: "reject" | "accept" | "uncertain" = "reject";
  let releaseRequest: (() => void) | undefined;
  await page.route("**/api/public/help-submit", async (route) => {
    requestCount += 1;
    const mode = responseMode;
    // Deliberately hold a local response so the real pending UI is visible.
    if (mode === "reject")
      await new Promise<void>((resolve) => {
        releaseRequest = resolve;
      });
    if (mode === "uncertain") await route.abort("failed");
    else
      await route.fulfill({
        status: mode === "accept" ? 200 : 429,
        contentType: "application/json",
        body: JSON.stringify({ success: mode === "accept" }),
      });
  });
  try {
    await email.fill("invalid-email");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator("#support-email-error")).toBeVisible();
    await expect(form.locator("#support-message-error")).toBeVisible();
    expect(requestCount).toBe(0);
    await capture("13-form-validation", email);
    await email.fill("review@example.invalid");
    await message.fill("Synthetic design review only. No real support request.");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(form.getByRole("button", { name: /Sending/ })).toBeDisabled();
    await expect.poll(() => Boolean(releaseRequest)).toBe(true);
    await capture(
      "14-fixture-sending",
      form.getByRole("status", { name: "Support request status" }),
      "controlled-response",
    );
    releaseRequest?.();
    await expect(form.getByRole("alert")).toContainText("Too many support requests");
    await expect(message).toHaveValue("Synthetic design review only. No real support request.");
    await capture("15-fixture-rejected", form.getByRole("alert"), "controlled-response");
    responseMode = "accept";
    await form.getByRole("button", { name: "Send message" }).click();
    const accepted = main
      .locator("#support-form")
      .getByRole("heading", { name: "Request accepted" });
    await expect(accepted).toBeVisible();
    await capture("16-fixture-accepted", accepted, "controlled-response");
    await main.getByRole("button", { name: "Send another message" }).click();
    await expect(message).toHaveValue("");
    await capture("17-fixture-new-message", message, "controlled-response");
    responseMode = "uncertain";
    await email.fill("review@example.invalid");
    await message.fill("Synthetic failure scenario. No real support request.");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(form.getByRole("alert")).toContainText(
      /confirm whether support accepted this request/i,
    );
    await expect(form.getByRole("button", { name: "Send message" })).toBeDisabled();
    await capture("18-fixture-uncertain", form.getByRole("alert"), "controlled-network-failure");
    expect(requestCount).toBe(3);
  } finally {
    releaseRequest?.();
    await page.unroute("**/api/public/help-submit");
  }
}

async function statusInteractions(page: Page, capture: Capture) {
  const main = page.getByRole("main");
  const summary = main.locator(".kova-status-summary");
  const retry = main.getByRole("button", { name: "Check again" });
  await expect(summary).toHaveAttribute("data-state", /^(responding|unverified)$/);
  await capture("01-real-endpoint-result", summary);
  // Hold, then forward, the real health request rather than fabricate its result.
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/health", async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await retry.click();
    await expect(summary).toHaveAttribute("data-state", "checking");
    await expect(retry).toBeDisabled();
    await capture("02-refresh-checking", summary, "controlled-response");
  } finally {
    release?.();
  }
  await expect(summary).toHaveAttribute("data-state", /^(responding|unverified)$/);
  await capture("03-refresh-real-result", summary);
  await page.unroute("**/api/health");
  await page.route("**/api/health", (route) => route.abort("failed"));
  await retry.click();
  await expect(summary).toHaveAttribute("data-state", "unverified");
  await capture("04-fixture-network-failure", summary, "controlled-network-failure");
  await page.unroute("**/api/health");
  await retry.click();
  await expect(summary).toHaveAttribute("data-state", /^(responding|unverified)$/);
  await capture("05-retry-real-result", summary);
  await main.getByRole("link", { name: "Open health endpoint" }).click();
  await expect(page).toHaveURL(/\/api\/health$/);
  await capture("06-health-endpoint-destination");
  const destinations = [
    { id: "top-help", href: "/help", index: 0 },
    { id: "top-support", href: "/contact-support", index: 0 },
    { id: "bottom-help", href: "/help", index: 1 },
    { id: "bottom-support", href: "/contact-support", index: 1 },
  ];
  for (const { id, href, index } of destinations) {
    await openReviewedPage(page, "/status");
    const link = main.locator('a[href="' + href + '"]').nth(index);
    await expect(link).toBeVisible();
    await link.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(href);
    await waitForKovaHydration(page);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await capture("link-" + id + "-destination");
  }
}

async function legalDocumentInteractions(
  page: Page,
  width: number,
  capture: Capture,
  target: string,
) {
  const main = page.getByRole("main");
  const contents = main.locator(width === 390 ? ".legal-toc-mobile" : ".legal-toc-aside");
  if (width === 390) {
    await contents.locator("summary").click();
    await expect(contents).toHaveAttribute("open", "");
    await capture("01-contents-open", contents.locator("summary"));
  } else {
    await expect(contents).toBeVisible();
    await capture("01-contents-visible", contents);
  }
  const links = await contents
    .locator("a[href^='#']")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") ?? ""));
  expect(links.length).toBeGreaterThan(0);
  for (const href of links) await expect(main.locator(href)).toHaveCount(1);
  await contents.locator('a[href="#' + target + '"]').click();
  await expect.poll(() => new URL(page.url()).hash).toBe("#" + target);
  await expect(main.locator("#" + target)).toBeInViewport();
  if (width === 390) await expect(contents).not.toHaveAttribute("open", "");
  await capture("02-section-selected");
  const back = main.getByRole("link", { name: "Back to top", exact: true });
  await back.click();
  await expect(page).toHaveURL(/#main-content$/);
  await expect(main.getByRole("heading", { level: 1 })).toBeInViewport();
  await capture("03-back-to-top");
}

async function assertLegalCardInsets(page: Page, selector: string) {
  const cards = page.locator(selector);
  expect(await cards.count()).toBeGreaterThan(0);
  const measured = await cards.evaluateAll((nodes) => {
    const viewport = document.documentElement.clientWidth;
    return {
      viewport,
      documentWidth: document.documentElement.scrollWidth,
      cards: nodes.map((node) => {
        const bounds = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const content = Array.from(node.children).map((child) => child.getBoundingClientRect());
        return {
          left: bounds.left,
          right: viewport - bounds.right,
          paddingLeft: Number.parseFloat(style.paddingLeft),
          paddingRight: Number.parseFloat(style.paddingRight),
          clipped:
            node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1,
          contentInside: content.every(
            (child) =>
              child.left >= bounds.left + 15 &&
              child.right <= bounds.right - 15 &&
              child.top >= bounds.top &&
              child.bottom <= bounds.bottom + 1,
          ),
        };
      }),
    };
  });
  expect(measured.documentWidth).toBeLessThanOrEqual(measured.viewport + 1);
  const gutter = measured.viewport < 768 ? 24 : 40;
  for (const card of measured.cards) {
    expect(card.left).toBeGreaterThanOrEqual(gutter - 1);
    expect(card.right).toBeGreaterThanOrEqual(gutter - 1);
    expect(card.paddingLeft).toBeGreaterThanOrEqual(18);
    expect(card.paddingRight).toBeGreaterThanOrEqual(18);
    expect(card.clipped).toBe(false);
    expect(card.contentInside).toBe(true);
  }
}

async function legalDirectoryInteractions(page: Page, capture: Capture) {
  const main = page.getByRole("main");
  const cards = main.locator(".kova-legal-directory-link");
  await expect(cards).toHaveCount(9);
  await assertLegalCardInsets(page, ".kova-legal-directory-link");
  const geometry = await cards.evaluateAll((nodes) =>
    nodes.map((node) => {
      const description = node.querySelector(".kova-legal-entry-description")!;
      const style = getComputedStyle(description);
      const bounds = description.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(description);
      const lines = new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
      return {
        lines,
        descriptionHeight: bounds.height,
        twoLines: Number.parseFloat(style.lineHeight) * 2,
        clipped: description.scrollHeight > description.clientHeight + 1,
        cardHeight: node.getBoundingClientRect().height,
      };
    }),
  );
  for (const entry of geometry) {
    expect(entry.descriptionHeight).toBeGreaterThanOrEqual(entry.twoLines - 1);
    expect(entry.lines).toBeGreaterThanOrEqual(2);
    expect(entry.clipped).toBe(false);
  }
  for (const group of [geometry.slice(0, 3), geometry.slice(3)]) {
    const heights = group.map((entry) => entry.cardHeight);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  }
  // Preserve the complete page width and gutters; do not crop to the card grid.
  await capture("00-equal-policy-cards", undefined, "actual-browser", "full-page");
  const search = main.getByRole("searchbox", { name: "Search policies" });
  await search.click();
  await expect(search).toBeFocused();
  await capture("01-search-focused");
  await search.fill("refund");
  await expect(main.getByRole("status")).toHaveText("1 result");
  await assertLegalCardInsets(page, ".kova-legal-directory-link");
  await capture("02-refund-search-results");
  await main.locator('.kova-legal-directory-link[href="/refund"]').click();
  await expect(page).toHaveURL(/\/refund$/);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Refund Policy", level: 1 }),
  ).toBeVisible();
  await capture("03-policy-opened");
  await openReviewedPage(page, "/legal");
  await search.fill("no-matching-policy-xyz987");
  await expect(main.getByRole("heading", { name: "No matching policies" })).toBeVisible();
  await capture("04-no-results");
  await main.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(main.getByRole("status")).toHaveText("9 results");
  await capture("05-search-cleared");
  await search.fill("privacy");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.fill("billing");
  await main.getByRole("button", { name: "Clear policy search" }).click();
  await expect(search).toHaveValue("");
  await main.locator('.kova-legal-directory-link[href="/legal/billing"]').click();
  await expect(page).toHaveURL(/\/legal\/billing$/);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Billing terms", level: 1 }),
  ).toBeVisible();
  const article = page.locator("main[data-legal-guidance]");
  await expect(article).toBeVisible();
  await assertLegalCardInsets(page, "main[data-legal-guidance] .public-article-body section");
  await expect(article.getByRole("heading", { name: "Review before payment" })).toBeVisible();
  const questions = article.getByRole("heading", { name: "Questions about this information" });
  await expect(questions).toBeVisible();
  const colors = await article.evaluate((node) => {
    const shell = node.closest("[data-public-shell]")!;
    const body = node.querySelector(".public-article-body section")!;
    const heading = body.querySelector("h2")!;
    return {
      articleBg: getComputedStyle(node).backgroundColor,
      shellBg: getComputedStyle(shell).backgroundColor,
      headingColor: getComputedStyle(heading).color,
      articleColor: getComputedStyle(node).color,
    };
  });
  expect(colors.articleBg).toBe(colors.shellBg);
  expect(colors.headingColor).toBe(colors.articleColor);
  await capture("06-guidance-opened");
  await capture("06b-guidance-complete", undefined, "actual-browser", "full-page");
  await openReviewedPage(page, "/legal");
  await main.locator('a[href="/contact-support"]').click();
  await expect(page).toHaveURL(/\/contact-support$/);
  await waitForKovaHydration(page);
  await expect(page.getByRole("heading", { name: "How can we help?", exact: true })).toBeVisible();
  await expect(page.locator("[data-kova-support-route-loading]")).toHaveCount(0);
  await assertPublicFooter(page);
  await capture("07-support-opened");
  await openReviewedPage(page, "/legal");
}

async function captureHover(page: Page, name: string, target: Locator, capture: Capture) {
  await expect(target).toBeVisible();
  await expect(target).toBeEnabled();
  await target.scrollIntoViewIfNeeded();
  // Move away before recording the neutral state. The second image is the
  // actual browser pointer hover, not a forced CSS class or a mockup.
  await page.mouse.move(0, 0);
  await capture("hover-" + name + "-before", target);
  await target.hover({ timeout: 20_000 });
  await expect.poll(() => target.evaluate((element) => element.matches(":hover"))).toBe(true);
  await capture("hover-" + name + "-after");
  await page.mouse.move(0, 0);
}

async function hoverEvidence(page: Page, route: string, capture: Capture) {
  const main = page.getByRole("main");
  const targets: [string, Locator][] = [
    ["header-open-app", page.locator(".kova-public-header .kova-public-launch")],
    [
      "header-navigation",
      page
        .getByRole("navigation", { name: "Public navigation" })
        .getByRole("link", { name: "About", exact: true }),
    ],
  ];
  if (route === "/contact-support") {
    targets.push(
      ["search", main.getByRole("searchbox", { name: "Search support" })],
      ["topic-card", main.locator("button.group").first()],
      ["contact", main.locator('a[href="/help#support-form"]')],
      ["email", main.locator('a[href^="mailto:"]')],
    );
  } else if (route === "/help") {
    targets.push(
      ["search", main.getByRole("searchbox", { name: "Search help", exact: true })],
      [
        "category",
        main
          .getByRole("navigation", { name: "Help categories" })
          .getByRole("button", { name: /^Billing & plans/ }),
      ],
      ["faq", main.locator(".kova-help-faq-toggle").first()],
      ["guided-help", main.locator(".kova-guided-help summary")],
      ["support-topic", main.locator("#support-topic")],
      ["support-submit", main.getByRole("button", { name: "Send message" })],
    );
  } else if (route === "/status") {
    targets.push(
      ["refresh", main.getByRole("button", { name: "Check again" })],
      ["endpoint-link", main.getByRole("link", { name: "Open health endpoint" })],
      ["top-help", main.locator('a[href="/help"]').first()],
      ["top-support", main.locator('a[href="/contact-support"]').first()],
      ["bottom-help", main.locator('a[href="/help"]').last()],
      ["bottom-support", main.locator('a[href="/contact-support"]').last()],
    );
  } else if (route === "/legal") {
    targets.push(
      ["search", main.getByRole("searchbox", { name: "Search policies" })],
      ["policy-row", main.locator(".kova-legal-directory-link").first()],
      ["support-link", main.locator('a[href="/contact-support"]')],
    );
  } else {
    targets.push(
      ["contents-link", main.locator(".legal-toc-aside a").first()],
      ["document-link", main.locator(".legal-body a").first()],
      ["back-to-top", main.getByRole("link", { name: "Back to top", exact: true })],
    );
  }
  targets.push([
    "footer-link",
    page.locator(".kova-public-footer").getByRole("link", { name: "Contact support", exact: true }),
  ]);
  for (const [name, target] of targets) {
    // Some policy documents have no inline body links.
    if (name === "document-link" && (await target.count()) === 0) continue;
    await captureHover(page, name, target, capture);
  }
}

async function sharedNavigationEvidence(page: Page, width: number, capture: Capture) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const header = page.locator(".kova-public-header");
  const launch = header.locator(".kova-public-launch");
  await expect(launch).toBeVisible();
  await capture("shared-launch-default", launch);
  if (width < 1024) {
    const menu = page.getByRole("button", { name: "Open navigation" });
    await menu.click();
    const drawer = page.getByRole("navigation", { name: "Mobile public navigation" });
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS("border-radius", "22px");
    await expect(drawer).toHaveCSS("padding-bottom", "12px");
    await expect(drawer).toHaveCSS("border-top-width", "0px");
    await expect(drawer).toHaveCSS("border-bottom-width", "0px");
    await expect(drawer).toHaveCSS("border-left-width", "0px");
    await expect(drawer).toHaveCSS("border-right-width", "0px");
    const drawerBounds = (await drawer.boundingBox())!;
    const headerBounds = (await header.boundingBox())!;
    expect(drawerBounds.x).toBeCloseTo(4, 0);
    expect(drawerBounds.width).toBeCloseTo(width - 8, 0);
    expect(Math.abs(drawerBounds.y - headerBounds.y - headerBounds.height)).toBeLessThanOrEqual(1);
    const bottomLaunch = drawer.getByRole("link", { name: "Open KovaGPT", exact: true });
    const bottomBounds = (await bottomLaunch.boundingBox())!;
    expect(bottomBounds.width).toBeGreaterThanOrEqual(drawerBounds.width - 12);
    expect(drawerBounds.y + drawerBounds.height - bottomBounds.y - bottomBounds.height).toBeCloseTo(
      12,
      0,
    );
    const destinations = [
      "About",
      "Features",
      "Learn",
      "Business",
      "Pricing",
      "Download",
      "Review",
    ];
    for (const name of destinations) {
      await expect(drawer.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture("shared-mobile-navigation-open");
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(page.getByRole("navigation", { name: "Mobile public navigation" })).toHaveCount(0);
    await capture("shared-mobile-navigation-closed");
  }
  await launch.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  await waitForKovaHydration(page);
  await expect(page.locator(".kova-route-loading")).toHaveCount(0);
  const startup = page.locator("[data-kova-home-startup]");
  // Do not scroll or screenshot a transient element in this destination test.
  // Its separate, held-module test below proves the actual loading surface.
  // Do not label an intermediate loading screen as the destination.
  // The browser capture has no signed-in account: the real destination
  // is the public sign-in/landing experience, not an authenticated chat.
  await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 60_000 });
  await expect(startup).toHaveCount(0);
  await capture("shared-open-app-destination");
}

for (const route of interactionRoutes) {
  for (const theme of ["light", "dark"] as const) {
    for (const [width, height] of [
      [1440, 900],
      [820, 1180],
      [390, 844],
    ] as const) {
      if (width === 820 && route !== "/contact-support") continue;
      test("interaction review " + route + " " + theme + " " + width, async ({ browser }) => {
        test.setTimeout(route === "/contact-support" ? 480_000 : 180_000);
        const folder =
          "artifacts/public-design/interactions/" + route.slice(1) + "/" + theme + "-" + width;
        await mkdir(folder, { recursive: true });
        const context = await browser.newContext({
          baseURL: "http://127.0.0.1:4189",
          viewport: { width, height },
          colorScheme: theme,
          reducedMotion: "reduce",
          hasTouch: width < 1024,
          isMobile: width === 390,
        });
        const evidence: {
          state: string;
          file: string;
          url: string;
          kind: EvidenceKind;
          theme: string;
          width: number;
          height: number;
        }[] = [];
        try {
          const page = await context.newPage();
          await page.addInitScript(
            (value) => localStorage.setItem("kova-theme-mode", value),
            theme,
          );
          await openReviewedPage(page, route);
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          const capture: Capture = async (name, target, kind = "actual-browser", scope) => {
            if (target) await target.scrollIntoViewIfNeeded();
            const file = name + ".png";
            const options = { path: folder + "/" + file, animations: "disabled" as const };
            if (target && scope === "element") {
              await target.screenshot({ ...options, style: sectionCaptureStyle });
            } else {
              if (scope === "full-page") await captureFullPage(page, options);
              else await page.screenshot(options);
            }
            evidence.push({ state: name, file, url: page.url(), kind, theme, width, height });
          };
          const footer = await assertPublicFooter(page);
          await capture("shared-footer-at-page-bottom", footer, "actual-browser", "element");
          if (width === 1440) await hoverEvidence(page, route, capture);
          await openReviewedPage(page, route);
          if (route === "/contact-support") await supportInteractions(page, width, capture);
          else if (route === "/help") await helpInteractions(page, width, capture);
          else if (route === "/status") await statusInteractions(page, capture);
          else if (route === "/legal") await legalDirectoryInteractions(page, capture);
          else
            await legalDocumentInteractions(
              page,
              width,
              capture,
              {
                "/privacy": "storage",
                "/terms": "subscriptions",
                "/refund": "cancel-subscription",
              }[route],
            );
          await openReviewedPage(page, route);
          await assertPublicFooter(page);
          await sharedNavigationEvidence(page, width, capture);
        } finally {
          await writeFile(folder + "/manifest.json", JSON.stringify(evidence, null, 2));
          await context.close();
        }
      });
    }
  }
}

// The guest landing module is lazy-loaded by AppAccountGate. Delay the actual
// built browser chunk after the source page has settled, not the production UI
// or account result. This avoids development-server dependency reloads.
for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("held Open app startup " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(90_000);
      const folder = "artifacts/public-design/startup/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      let release!: () => void;
      const heldModule = new Promise<void>((resolve) => (release = resolve));
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/contact-support");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        let requested = false;
        await page.route(/\/assets\/AccountWelcome-[^/?]+\.js(?:\?|$)/, async (route) => {
          requested = true;
          await heldModule;
          await route.continue();
        });
        await page.locator(".kova-public-header .kova-public-launch").click();
        await expect.poll(() => new URL(page.url()).pathname).toBe("/");
        await expect.poll(() => requested, { timeout: 30_000 }).toBe(true);
        const startup = page.locator("[data-kova-home-route-loading] [data-kova-home-startup]");
        await expect(startup).toBeVisible({ timeout: 30_000 });
        await expect(startup).toHaveAttribute("inert", "");
        await expect(page.locator(".kova-route-loading")).toHaveCount(0);
        await expect(page.locator("#public-home-title")).toHaveCount(0);
        await page.screenshot({ path: folder + "/01-loading.png", animations: "disabled" });
        await expect(startup).toBeVisible();
        release();
        await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 60_000 });
        await expect(startup).toHaveCount(0);
        await page.screenshot({ path: folder + "/02-signed-out-destination.png" });
        await writeFile(
          folder + "/manifest.json",
          JSON.stringify(
            {
              theme,
              width,
              height,
              source: "/contact-support",
              destination: "/",
              loadingEvidence: "controlled-module-delay",
              destinationEvidence: "actual-signed-out-browser",
            },
            null,
            2,
          ),
        );
      } finally {
        release();
        await context.close();
      }
    });
  }
}

// The same footer is rendered across the reviewed public pages. Capture all six
// accordion groups from the real Support route, including the complete link lists.
for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("shared footer interaction review " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(120_000);
      const folder = "artifacts/public-design/footer/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/contact-support");
        const footer = page.locator(".kova-public-footer");
        const nav = footer.getByRole("navigation", { name: "Footer navigation" });
        await expect(footer.getByText("Explore all pages", { exact: true })).toHaveCount(0);
        await expect(nav).toBeVisible();
        await expect(footer).toHaveCSS("color-scheme", theme);
        await footer.screenshot({ path: folder + "/01-default.png", style: sectionCaptureStyle });
        const groups = [
          "Products",
          "Developers",
          "Resources",
          "Security and legal",
          "Company",
          "Connections",
        ];
        if (width === 390) {
          for (const [index, name] of groups.entries()) {
            const toggle = nav.getByRole("button", { name, exact: true });
            const group = toggle.locator("../..");
            const links = group.locator("ul");
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await expect(links).toBeHidden();
            await toggle.click();
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await expect(links).toBeVisible();
            expect(await links.getByRole("link").count()).toBeGreaterThan(0);
            await expect(nav.locator('button[aria-expanded="true"]')).toHaveCount(1);
            const file =
              String(index + 2).padStart(2, "0") + "-" + name.toLowerCase().replaceAll(" ", "-");
            await footer.screenshot({
              path: folder + "/" + file + "-expanded.png",
              style: sectionCaptureStyle,
            });
            await toggle.press("Enter");
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await expect(links).toBeHidden();
          }
          await footer.screenshot({
            path: folder + "/08-collapsed.png",
            style: sectionCaptureStyle,
          });
        }
        // Assert the direct canonical links for all seven approved pages.
        const destinations = [
          { group: "Resources", label: "Contact support", path: "/contact-support" },
          { group: "Resources", label: "Help Center", path: "/help" },
          { group: "Resources", label: "Status", path: "/status" },
          { group: "Security and legal", label: "Privacy", path: "/privacy" },
          { group: "Security and legal", label: "Terms", path: "/terms" },
          { group: "Security and legal", label: "Refunds", path: "/refund" },
          { group: "Security and legal", label: "Legal and policies", path: "/legal" },
        ];
        for (const destination of destinations) {
          await openReviewedPage(page, "/contact-support");
          if (width === 390) {
            await nav.getByRole("button", { name: destination.group, exact: true }).click();
          }
          const link = nav.getByRole("link", { name: destination.label, exact: true });
          await expect(link).toHaveAttribute("href", destination.path);
          await link.click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(destination.path);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
        }
      } finally {
        await context.close();
      }
    });
  }
}

// Verify the shared compact launch geometry on smaller phones and tablets, not
// just the 390px review screenshot. Assert the enlarged hit area without
// activating it or changing account state.
for (const width of [320, 430, 768, 1023]) {
  test("shared mobile launch geometry " + width, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: "http://127.0.0.1:4189",
      viewport: { width, height: 844 },
      hasTouch: true,
      isMobile: true,
      colorScheme: "light",
    });
    try {
      const page = await context.newPage();
      for (const route of interactionRoutes) {
        await openReviewedPage(page, route);
        const launch = page.locator(".kova-public-header .kova-public-launch");
        await expect(launch).toBeVisible();
        await expect(launch).toHaveCSS("height", "34px");
        await expect(launch).toHaveCSS("min-width", "112px");
        await expect(launch).toHaveCSS("border-radius", "9999px");
        const geometry = await launch.evaluate((node) => {
          const bounds = node.getBoundingClientRect();
          const x = (bounds.left + bounds.right) / 2;
          const hit = (y: number) => {
            const target = document.elementFromPoint(x, y);
            return target === node || (target !== null && node.contains(target));
          };
          const header = node.closest("header")!;
          const nav = header.querySelector("nav")!;
          const menu = nav.querySelector("button")!;
          const menuBounds = menu.getBoundingClientRect();
          return {
            inViewport: bounds.left >= 0 && bounds.right <= innerWidth,
            width: bounds.width,
            height: bounds.height,
            topHit: hit(bounds.top - 4),
            bottomHit: hit(bounds.bottom + 4),
            menuVisible: menuBounds.right <= innerWidth && menuBounds.width > 0,
            sameRow:
              Math.abs(
                (menuBounds.top + menuBounds.bottom) / 2 - (bounds.top + bounds.bottom) / 2,
              ) < 2,
          };
        });
        expect(geometry).toMatchObject({
          inViewport: true,
          topHit: true,
          bottomHit: true,
          menuVisible: true,
          sameRow: true,
        });
        expect(geometry.width).toBeGreaterThanOrEqual(112);
        expect(geometry.height).toBeCloseTo(34, 0);
      }
    } finally {
      await context.close();
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("held Contact support navigation " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(90_000);
      const folder = "artifacts/public-design/support-startup/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/legal");
        let requested = false;
        await page.route(
          /\/assets\/(?:contact-support|help-center-data)-[^/?]+\.js(?:\?|$)/,
          async (route) => {
            requested = true;
            await gate;
            await route.continue();
          },
        );
        await page.getByRole("main").locator('a[href="/contact-support"]').click();
        await expect.poll(() => requested, { timeout: 30_000 }).toBe(true);
        const startup = page.locator("[data-kova-support-route-loading]");
        await expect(startup).toBeVisible();
        await expect(startup.locator("[inert]")).toHaveCount(1);
        await expect(startup.locator("[data-support-loading-topic]")).toHaveCount(9);
        await expect(startup.locator(".kova-public-footer")).toBeVisible();
        await expect(page.locator(".kova-route-loading")).toHaveCount(0);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: folder + "/01-loading.png", animations: "disabled" });
        release();
        const heading = page.getByRole("heading", { name: "How can we help?", exact: true });
        await expect(heading).toBeVisible();
        await expect(startup).toHaveCount(0);
        await expect(page.getByRole("searchbox", { name: "Search support" })).toBeEnabled();
        await assertPublicFooter(page);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: folder + "/02-loaded.png", animations: "disabled" });
      } finally {
        release();
        await context.close();
      }
    });
  }
}

// Isolate geometry from interaction captures so a failure in another page
// cannot prevent checking the directory and every linked guidance template.
for (const theme of ["light", "dark"] as const) {
  for (const width of [320, 390, 768, 1440]) {
    test("legal cards retain their gutters " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(120_000);
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height: width < 768 ? 844 : 900 },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 768,
        isMobile: width < 768,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/legal");
        await assertLegalCardInsets(page, ".kova-legal-directory-link");
        const guidancePaths = await page
          .locator('.kova-legal-directory-link[href^="/legal/"]')
          .evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
        expect(guidancePaths).toHaveLength(6);
        for (const path of guidancePaths) {
          await openReviewedPage(page, path);
          const cards = "main[data-legal-guidance] .public-article-body section";
          await assertLegalCardInsets(page, cards);
          await assertPublicFooter(page);
        }
      } finally {
        await context.close();
      }
    });
  }
}

async function assertPhoneLegalTypography(page: Page) {
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveCSS("font-size", "32px");
  await expect(main.getByRole("heading", { level: 1 })).toHaveCSS("line-height", "38px");
  const font = await main.getByRole("heading", { level: 1 }).evaluate(async (node) => {
    const style = getComputedStyle(node);
    const faces = await document.fonts.load('500 32px "Kova DM Sans"', node.textContent ?? "");
    return { family: style.fontFamily, loaded: faces.some((face) => face.status === "loaded") };
  });
  expect(font.family).toContain("Kova DM Sans");
  expect(font.loaded).toBe(true);
  await expect(page.locator(".kova-public-launch")).toHaveCSS("height", "34px");

  const directory = main.locator(".kova-legal-directory-link");
  if (await directory.count()) {
    await assertLegalCardInsets(page, ".kova-legal-directory-link");
    await expect(directory.first()).toHaveCSS("border-radius", "24px");
    await expect(directory.first().locator("strong")).toHaveCSS("font-size", "16px");
    await expect(directory.first().locator("strong")).toHaveCSS("line-height", "22px");
    await expect(directory.first().locator(".kova-legal-entry-description")).toHaveCSS(
      "font-size",
      "14px",
    );
    await expect(directory.first().locator(".kova-legal-entry-description")).toHaveCSS(
      "line-height",
      "21px",
    );
    await expect(main.getByRole("searchbox")).toHaveCSS("border-radius", "9999px");
    for (const card of await directory.all()) {
      await assertCenteredChevron(card, card.locator("svg"));
    }
  } else if (await page.locator("main[data-legal-guidance]").count()) {
    const card = main.locator(".public-article-body section").first();
    await assertLegalCardInsets(page, "main[data-legal-guidance] .public-article-body section");
    await expect(card).toHaveCSS("border-radius", "24px");
    await expect(card.locator("h2")).toHaveCSS("font-size", "20px");
    await expect(card.locator("p").first()).toHaveCSS("font-size", "15px");
    await expect(card.locator("p").first()).toHaveCSS("line-height", "24px");
    const outline = main.locator(".public-phone-outline");
    await expect(outline).toHaveCSS("border-radius", "24px");
    const availability = main.locator(".public-availability");
    await expect(availability).toHaveCSS("border-radius", "24px");
    await expect(availability).toHaveCSS("font-size", "14px");
    await expect(availability).toHaveCSS("font-weight", "500");
    await expect(availability).toHaveCSS("padding-left", "18px");
    await expect(availability).toHaveCSS("padding-top", "14px");
    for (const surface of await main
      .locator(".public-availability, .public-phone-outline, .public-article-body section")
      .all()) {
      await expect(surface).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
    }
    await expect(card).toHaveCSS("margin-bottom", "4px");
    await assertCenteredChevron(outline.locator("summary"), outline.locator("summary svg"));
  }
}

// A separate first-pass review captures the actual phone app before unrelated
// long-running interaction cases. Every image keeps the complete viewport width.
for (const theme of ["light", "dark"] as const) {
  test("Page 007 mobile review " + theme, async ({ browser }) => {
    test.setTimeout(120_000);
    const folder = "artifacts/public-design/mobile-legal-review/" + theme;
    await mkdir(folder, { recursive: true });
    const context = await browser.newContext({
      baseURL: "http://127.0.0.1:4189",
      viewport: { width: 390, height: 844 },
      colorScheme: theme,
      reducedMotion: "reduce",
      hasTouch: true,
      isMobile: true,
    });
    try {
      const page = await context.newPage();
      await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
      const capture = async (name: string, fullPage = false) => {
        await page.screenshot({
          path: folder + "/" + name + ".png",
          fullPage,
          animations: "disabled",
        });
      };
      await openReviewedPage(page, "/legal");
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture("01-directory");
      await capture("02-directory-full", true);
      await assertPhoneLegalTypography(page);
      await assertPublicFooter(page);
      const main = page.getByRole("main");
      const search = main.getByRole("searchbox", { name: "Search policies" });
      const guidancePaths = await main
        .locator('.kova-legal-directory-link[href^="/legal/"]')
        .evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
      const guidanceHeading = main.getByRole("heading", { name: "Policy guidance", exact: true });
      await guidanceHeading.scrollIntoViewIfNeeded();
      await capture("03-guidance-cards");
      await search.click();
      await capture("04-search-focused");
      await search.fill("refund");
      await expect(main.getByRole("status")).toHaveText("1 result");
      await capture("05-search-results");
      await search.fill("no-matching-policy-xyz987");
      await expect(main.getByRole("heading", { name: "No matching policies" })).toBeVisible();
      await capture("06-no-results");
      await main.getByRole("button", { name: "Clear search", exact: true }).click();
      await expect(main.getByRole("status")).toHaveText("9 results");

      await main.locator('a[href="/legal/billing"]').click();
      await expect(page).toHaveURL(/\/legal\/billing$/);
      await expect(main.getByRole("heading", { name: "Billing terms", level: 1 })).toBeVisible();
      await waitForKovaHydration(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture("07-billing");
      await capture("08-billing-full", true);
      await assertPhoneLegalTypography(page);
      const outline = main.locator(".public-phone-outline");
      await outline.locator("summary").click();
      await expect(outline).toHaveAttribute("open", "");
      await capture("09-billing-outline");
      await outline.getByRole("link", { name: "Questions about this information" }).click();
      await expect(page).toHaveURL(/#section-2$/);
      await capture("10-billing-section-selected");

      // Inspect the same guidance template at every linked destination and
      // preserve all original copy; no artificial test markup is substituted.
      expect(guidancePaths).toHaveLength(6);
      for (const path of guidancePaths.filter((value) => value !== "/legal/billing")) {
        await openReviewedPage(page, path);
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture(path.split("/").pop()! + "-full", true);
        await assertPhoneLegalTypography(page);
        await assertPublicFooter(page);
      }

      await openReviewedPage(page, "/legal");
      for (const width of [320, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture("directory-" + width);
        await assertPhoneLegalTypography(page);
        await openReviewedPage(page, "/legal/billing");
        await assertPhoneLegalTypography(page);
        await capture("billing-" + width);
        await openReviewedPage(page, "/legal");
      }
    } finally {
      await context.close();
    }
  });
}

// Page 008 has a dedicated capture job. Its evidence is independent of the
// seven approved pages and never completes a purchase or sends a real inquiry.
async function reviewHomepage(page: Page, capture: Capture, mobile: boolean) {
  const activate = (target: Locator) => (mobile ? target.tap() : target.click());
  const review = async (name: string, target: Locator) => {
    await expect(target).toBeVisible();
    await capture(name + "-before", target);
    if (!mobile && (await target.isEnabled())) {
      await captureHover(page, name, target, capture);
    }
  };
  const home = async () => {
    await openReviewedPage(page, "/");
    await expect(page.locator("#public-home-title")).toBeVisible();
  };
  const visit = async (name: string, target: Locator, path: string) => {
    await review(name, target);
    await activate(target);
    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
    await waitForKovaHydration(page);
    await expect(page.locator("main").first()).toBeVisible();
    await capture(name + "-destination");
    await home();
  };

  await home();
  await expect(page.locator(".public-website[data-kova-account-entry]")).toHaveCSS(
    "color-scheme",
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
  );
  await expect(page.locator(".public-website-faq summary span")).toHaveCount(0);
  await capture("home-full", undefined, "actual-browser", "full-page");
  await capture("home-top");
  const header = page.locator(".public-website-header");
  const brand = header.getByRole("link", { name: "KovaGPT home" });
  await review("header-brand", brand);
  await activate(brand);
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  await capture("header-brand-activated");
  if (mobile) await expect(header.getByRole("link", { name: "Explore KovaGPT" })).toHaveCount(0);
  else
    await visit(
      "header-explore",
      header.getByRole("link", { name: "Explore KovaGPT" }),
      "/overview",
    );
  const launch = header.getByRole("link", { name: "Open KovaGPT" });
  await review("header-open-kovagpt", launch);
  if (mobile) {
    await expect(launch).toHaveCSS("min-height", "44px");
    await expect(launch.locator("span")).toHaveCSS("min-height", "34px");
    expect((await launch.boundingBox())!.width).toBeGreaterThanOrEqual(112);
  }
  await activate(launch);
  await expect(page.getByRole("textbox", { name: "Email address" })).toBeFocused();
  await capture("header-open-kovagpt-account-entry");
  const signIn = page.locator(".public-sign-in");
  const email = signIn.getByRole("textbox", { name: "Email address" });
  const next = signIn.getByRole("button", { name: "Continue with email" });
  for (const provider of ["Google", "GitHub"]) {
    const button = signIn.getByRole("button", { name: "Continue with " + provider });
    await review("provider-" + provider.toLowerCase(), button);
  }
  await review("email-field", email);
  await activate(email);
  await capture("email-focused", email);
  await email.fill("invalid");
  await activate(next);
  expect(await email.evaluate((node) => (node as HTMLInputElement).validity.valid)).toBe(false);
  await email.blur();
  await expect(signIn.getByRole("alert")).toBeVisible();
  await capture("email-invalid", email);
  await email.fill("page008@example.invalid");
  await capture("email-valid", email);
  await expect(signIn.getByRole("button", { name: /^(Create an account|Log in)$/ })).toHaveCount(0);
  await review("continue-email", next);
  const password = signIn.getByRole("button", { name: "Use a password instead" });
  await review("password-alternative", password);
  await activate(password);
  await expect(page).toHaveURL(/\/auth\?email=page008%40example\.invalid/);
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await capture("email-auth-destination");
  await home();

  await visit("auth-terms", signIn.getByRole("link", { name: "Terms of Service" }), "/terms");
  await visit("auth-privacy", signIn.getByRole("link", { name: "Privacy Policy" }), "/privacy");
  await visit(
    "desktop-availability",
    page.getByRole("link", { name: "Desktop availability" }),
    "/downloads",
  );

  const plans = page.locator(".public-plans");
  const individual = plans.getByRole("button", { name: "Individual", exact: true });
  const workplace = plans.getByRole("button", { name: "Business and Enterprise" });
  let businessVisit = 0;
  const business = async () => {
    const name = "workplace-tab-" + ++businessVisit;
    await review(name, workplace);
    await activate(workplace);
    await expect(workplace).toHaveAttribute("aria-pressed", "true");
    await capture(name + "-selected", plans, "actual-browser", "element");
  };
  await expect(individual).toHaveAttribute("aria-pressed", "true");
  await capture("individual-plans", plans, "actual-browser", "element");
  await visit("free-plan", plans.getByRole("link", { name: "Try KovaGPT" }), "/signup");
  for (const [index, tier] of ["Plus", "Pro"].entries()) {
    const card = plans.locator(".public-plan-card").nth(index + 1);
    const action = card.getByRole("button", { name: "Get Kova " + tier });
    await expect(action).toBeEnabled();
    await review("plan-" + tier.toLowerCase(), action);
    await activate(action);
    await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
    expect(new URL(page.url()).searchParams.get("return_to")).toContain("plan=");
    await waitForKovaHydration(page);
    await capture("plan-" + tier.toLowerCase() + "-login-destination");
    await home();
  }
  for (let index = 0; index < 3; index++) {
    await visit(
      "plan-" + index + "-details",
      plans
        .locator(".public-plan-card")
        .nth(index)
        .getByRole("link", { name: "View plan details" }),
      "/help/plans",
    );
  }
  await business();
  await expect(plans.locator(".public-workplace-scope")).toHaveCount(0);
  for (const [index, name, count] of [
    [0, "Business", 9],
    [1, "Enterprise", 13],
  ] as const) {
    const card = plans.locator(".public-business-plans .public-plan-card").nth(index);
    const benefits = card.locator(".public-plan-benefits li");
    await expect(benefits).toHaveCount(count);
    await expect(benefits.locator("svg")).toHaveCount(count);
    await capture("capabilities-" + name.toLowerCase(), card, "actual-browser", "element");
  }
  await expect(plans.getByText("Everything in Business, plus:", { exact: true })).toBeVisible();
  await visit("business-plan", plans.getByRole("link", { name: "Get Business" }), "/team");
  await business();
  await visit(
    "enterprise-plan",
    plans.getByRole("link", { name: "View Enterprise plan" }),
    "/business/enterprise",
  );
  await business();
  const contact = plans.getByRole("button", { name: "Contact KovaGPT" });
  await review("enterprise-contact", contact);
  await activate(contact);
  const dialog = page.getByRole("dialog", { name: "Build your Kova Enterprise workspace" });
  await expect(dialog).toBeVisible();
  await capture("enterprise-dialog-open");
  const submit = dialog.getByRole("button", { name: "Contact sales", exact: true });
  await activate(submit);
  await expect(dialog.locator("input:invalid").first()).toBeFocused();
  await capture("enterprise-required-validation");
  const teamSize = dialog.getByRole("textbox", { name: "Team size", exact: true });
  await expect(teamSize).toHaveAttribute("inputmode", "numeric");
  await activate(teamSize);
  await expect(teamSize).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await capture("enterprise-team-size-focused");
  for (const size of ["1", "37", "1250"]) {
    await teamSize.fill(size);
    await expect(teamSize).toHaveValue(size);
    await capture("enterprise-team-size-" + size, teamSize);
  }
  await dialog.getByLabel("Your name", { exact: true }).fill("Review fixture");
  await dialog.getByLabel("Work email", { exact: true }).fill("page008@example.invalid");
  await dialog.getByLabel("Company", { exact: true }).fill("Review fixture organization");
  await dialog
    .getByLabel("What are you looking for?", { exact: true })
    .fill("Local browser evidence");
  await capture("enterprise-completed-form");
  let responseStatus = 400;
  let requests = 0;
  let releaseResponse = () => {};
  let responseGate = Promise.resolve();
  await page.route("**/api/public/help-submit", async (route) => {
    requests++;
    await responseGate;
    await route.fulfill({ status: responseStatus, json: { success: responseStatus === 200 } });
  });
  await review("enterprise-submit", submit);
  responseGate = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await activate(submit);
  await expect(dialog.getByRole("button", { name: "Sending…" })).toBeDisabled();
  await capture("enterprise-sending", undefined, "controlled-response");
  releaseResponse();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await capture("enterprise-rejected", undefined, "controlled-response");
  responseStatus = 429;
  await activate(submit);
  await expect(dialog.getByRole("alert")).toContainText("Too many requests");
  await capture("enterprise-rate-limited", undefined, "controlled-response");
  responseStatus = 200;
  await activate(submit);
  await expect(dialog.getByRole("status")).toContainText("accepted for delivery");
  await capture("enterprise-accepted", undefined, "controlled-response");
  const another = dialog.getByRole("button", { name: "Send another inquiry" });
  await review("enterprise-another", another);
  await activate(another);
  await expect(dialog.getByLabel("Your name", { exact: true })).toHaveValue("");
  await capture("enterprise-reset");
  expect(requests).toBe(3);
  responseStatus = 503;
  await dialog.getByLabel("Your name", { exact: true }).fill("Review fixture");
  await dialog.getByLabel("Work email", { exact: true }).fill("page008@example.invalid");
  await dialog.getByLabel("Company", { exact: true }).fill("Review fixture organization");
  await dialog
    .getByLabel("What are you looking for?", { exact: true })
    .fill("Local browser evidence");
  await teamSize.fill("37");
  await activate(submit);
  await expect(dialog.getByRole("alert")).toContainText("couldn’t confirm acceptance");
  await expect(submit).toBeDisabled();
  await capture("enterprise-uncertain", undefined, "controlled-response");
  expect(requests).toBe(4);
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  await review("enterprise-cancel", cancel);
  await activate(cancel);
  await expect(dialog).toHaveCount(0);
  await capture("enterprise-dialog-closed", contact);
  await review("individual-tab", individual);
  await activate(individual);
  await expect(individual).toHaveAttribute("aria-pressed", "true");
  await capture("individual-restored", plans, "actual-browser", "element");

  const faqs = page.locator(".public-website-faq details");
  await expect(faqs).toHaveCount(8);
  for (let index = 0; index < 8; index++) {
    const faq = faqs.nth(index);
    const summary = faq.locator("summary");
    const name = "faq-" + (index + 1);
    await review(name, summary);
    await activate(summary);
    await expect(faq).toHaveAttribute("open", "");
    await capture(name + "-open", faq, "actual-browser", "element");
    await activate(summary);
    await expect(faq).not.toHaveAttribute("open", "");
    await capture(name + "-closed", summary);
  }
  await activate(faqs.nth(0).locator("summary"));
  await activate(faqs.nth(1).locator("summary"));
  await expect(page.locator(".public-website-faq details[open]")).toHaveCount(2);
  await capture(
    "faq-multiple-open",
    page.locator(".public-website-faq"),
    "actual-browser",
    "element",
  );
  for (let index = 2; index < 8; index++) {
    await activate(faqs.nth(index).locator("summary"));
    await expect(page.locator(".public-website-faq details[open]")).toHaveCount(index + 1);
    await capture(
      "faq-" + (index + 1) + "-simultaneously-open",
      page.locator(".public-website-faq"),
      "actual-browser",
      "element",
    );
  }
  for (let index = 7; index >= 0; index--) {
    await activate(faqs.nth(index).locator("summary"));
    await expect(page.locator(".public-website-faq details[open]")).toHaveCount(index);
  }
  await capture("faq-all-closed", page.locator(".public-website-faq"), "actual-browser", "element");
  await home();
  const height = page.viewportSize()!.height;
  const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < scrollHeight; y += Math.floor(height * 0.8)) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await capture("scroll-" + String(y).padStart(5, "0"));
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await capture("scroll-bottom");
}

async function reviewHomepageFooter(page: Page, capture: Capture, mobile: boolean) {
  const activate = (target: Locator) => (mobile ? target.tap() : target.click());
  const home = () => openReviewedPage(page, "/");
  await home();
  const footer = page.locator(".kova-public-footer");
  const nav = footer.getByRole("navigation", { name: "Footer navigation" });
  await assertSharedPublicBranding(page, footer);
  await capture("footer-default", footer, "actual-browser", "element");
  const groups = nav.locator(":scope > div");
  await expect(groups).toHaveCount(6);
  const destinations = await groups.evaluateAll((nodes) =>
    nodes.flatMap((node, group) =>
      Array.from(node.querySelectorAll<HTMLAnchorElement>("ul a"), (link, index) => ({
        group,
        index,
        href: link.getAttribute("href") ?? "",
      })),
    ),
  );
  await expect(nav.locator("a")).toHaveCount(63);
  for (let index = 0; index < 6; index++) {
    if (!mobile) continue;
    const toggle = groups.nth(index).locator("button");
    await activate(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await capture("footer-group-" + index + "-open", footer, "actual-browser", "element");
    await activate(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await capture("footer-group-" + index + "-closed", toggle);
  }
  for (const { group, index, href } of destinations) {
    expect(href.startsWith("/") && !href.startsWith("//")).toBe(true);
    const targetGroup = groups.nth(group);
    if (mobile) await activate(targetGroup.locator("button"));
    const target = targetGroup.locator("ul a").nth(index);
    const name = "footer-link-" + group + "-" + index;
    await capture(name + "-before", target);
    if (!mobile) await captureHover(page, name, target, capture);
    await activate(target);
    await expect.poll(() => new URL(page.url()).pathname).toBe(href);
    await waitForKovaHydration(page);
    await expect(page.locator("main").first()).toBeVisible();
    await capture(name + "-destination");
    await home();
  }
}

// The settings fixture exercises real UI state transitions, not live OAuth.
// External authentication is blocked by the surrounding browser context.
async function reviewHomepageProviders(page: Page, capture: Capture, mobile: boolean) {
  let outcome: "available" | "unavailable" | "error" = "available";
  let pending = true;
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/auth/v1/settings", async (route) => {
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "apikey, accept",
      "access-control-allow-methods": "GET, OPTIONS",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (pending) await gate;
    if (outcome === "error") {
      await route.fulfill({ status: 503, headers, body: "" });
      return;
    }
    const available = outcome === "available";
    await route.fulfill({
      status: 200,
      headers,
      json: { external: { google: available, github: available, email: true } },
    });
  });
  // A controlled 204 records the real hosted OAuth navigation without leaving
  // the application document or contacting the external provider. Aborting a
  // top-level navigation can leave mobile Chromium unable to take a screenshot.
  const authorize = /\/auth\/v1\/authorize(?:\?|$)/;
  await page.route(authorize, async (route) => {
    expect(route.request().isNavigationRequest()).toBe(true);
    expect(route.request().method()).toBe("GET");
    await route.fulfill({ status: 204 });
  });
  const fixtureCapture: Capture = (name, target, _kind, scope) =>
    capture(name, target, "controlled-response", scope);
  const signIn = page.locator(".public-sign-in");
  const google = signIn.getByRole("button", { name: "Continue with Google" });
  const github = signIn.getByRole("button", { name: "Continue with GitHub" });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(google).toHaveAttribute("data-provider-state", "pending");
    await expect(github).toHaveAttribute("data-provider-state", "pending");
    await expect(google).toBeDisabled();
    await expect(github).toBeDisabled();
    const opacity = Number(await google.evaluate((node) => getComputedStyle(node).opacity));
    await fixtureCapture("providers-checking");
    pending = false;
    release();
    await expect(google).toHaveAttribute("data-provider-state", "available");
    await expect(github).toHaveAttribute("data-provider-state", "available");
    await expect(google).toBeEnabled();
    await expect(github).toBeEnabled();
    expect(Number(await google.evaluate((node) => getComputedStyle(node).opacity))).toBeGreaterThan(
      opacity,
    );
    await fixtureCapture("providers-available");
    for (const [name, button] of [
      ["google", google],
      ["github", github],
    ] as const) {
      if (!mobile) await captureHover(page, "available-" + name, button, fixtureCapture);
      await fixtureCapture(name + "-before-activation", button);
      const originalUrl = page.url();
      const [response] = await Promise.all([
        page.waitForResponse((candidate) => authorize.test(candidate.url())),
        mobile ? button.tap() : button.click(),
      ]);
      expect(response.status()).toBe(204);
      expect(new URL(response.url()).searchParams.get("provider")).toBe(name);
      await expect(page).toHaveURL(originalUrl);
      await expect(signIn).toBeVisible();
      await capture(name + "-after-activation", undefined, "controlled-external-handoff");
      await openReviewedPage(page, "/");
      await expect(google).toBeEnabled();
      await expect(github).toBeEnabled();
    }
    outcome = "unavailable";
    await openReviewedPage(page, "/");
    await expect(google).toHaveAttribute("data-provider-state", "unavailable");
    await expect(github).toHaveAttribute("data-provider-state", "unavailable");
    await expect(google).toBeDisabled();
    await expect(github).toBeDisabled();
    await fixtureCapture("providers-unavailable");
    outcome = "error";
    await openReviewedPage(page, "/");
    await expect(google).toHaveAttribute("data-provider-state", "unavailable");
    await expect(github).toHaveAttribute("data-provider-state", "unavailable");
    await expect(google).toBeDisabled();
    await expect(github).toBeDisabled();
    await fixtureCapture("providers-probe-failed");
  } finally {
    pending = false;
    release();
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    for (const group of ["controls", "footer", "providers"] as const) {
      test("Page 008 " + group + " " + theme + " " + width, async ({ browser }) => {
        test.setTimeout(group === "footer" ? 900_000 : 480_000);
        const folder = "artifacts/public-design/page-008/" + theme + "-" + width + "/" + group;
        await mkdir(folder, { recursive: true });
        const context = await browser.newContext({
          baseURL: "http://127.0.0.1:4189",
          viewport: { width, height },
          colorScheme: theme,
          reducedMotion: "reduce",
          hasTouch: width === 390,
          isMobile: width === 390,
        });
        const evidence: {
          state: string;
          file: string;
          url: string;
          kind: EvidenceKind;
          theme: string;
          width: number;
          height: number;
        }[] = [];
        try {
          // No external auth, billing or email traffic leaves this review context.
          await context.route("**/*", async (route) => {
            const url = new URL(route.request().url());
            if (url.origin === "http://127.0.0.1:4189" && route.request().method() === "GET")
              await route.continue();
            else await route.abort("blockedbyclient");
          });
          const page = await context.newPage();
          await page.addInitScript(
            (value) => localStorage.setItem("kova-theme-mode", value),
            theme,
          );
          const capture: Capture = async (name, target, kind = "actual-browser", scope) => {
            const file = name + ".png";
            const options = { path: folder + "/" + file, animations: "disabled" as const };
            if (target) await target.scrollIntoViewIfNeeded();
            if (target && scope === "element") await target.screenshot(options);
            else if (scope === "full-page") await captureFullPage(page, options);
            else await page.screenshot(options);
            evidence.push({ state: name, file, url: page.url(), kind, theme, width, height });
          };
          if (group === "controls") await reviewHomepage(page, capture, width === 390);
          else if (group === "footer") await reviewHomepageFooter(page, capture, width === 390);
          else await reviewHomepageProviders(page, capture, width === 390);
        } finally {
          await writeFile(folder + "/manifest.json", JSON.stringify(evidence, null, 2));
          await context.close();
        }
      });
    }
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("Page 010 product overview " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(480_000);
      const folder = "artifacts/public-design/page-010/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        const open = () => openReviewedPage(page, "/overview");
        const capture: Capture = async (name, target, _kind, scope) => {
          if (target) await target.scrollIntoViewIfNeeded();
          const options = { path: folder + "/" + name + ".png", animations: "disabled" as const };
          if (target && scope === "element") await target.screenshot(options);
          else if (scope === "full-page") await captureFullPage(page, options);
          else await page.screenshot(options);
        };
        const activate = (target: Locator) => (width === 390 ? target.tap() : target.click());
        await open();
        const main = page.getByRole("main");
        await expect(main).toHaveClass(/public-overview/);
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        await expect(main.getByRole("heading", { level: 1 })).toHaveCSS(
          "font-family",
          /Kova DM Sans/,
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        await capture("01-full", undefined, "actual-browser", "full-page");
        if (width === 1440) {
          const header = page.locator('.kova-public-header[data-marketing-header="true"]');
          const brand = header.locator("nav:first-child > a").first();
          const launch = header.locator(".kova-public-launch");
          const desktop = header.locator(".kova-public-desktop-links");
          await expect(header).toBeVisible();
          expect((await brand.boundingBox())!.x).toBeCloseTo(24, 0);
          const launchBounds = (await launch.boundingBox())!;
          expect(width - launchBounds.x - launchBounds.width).toBeCloseTo(24, 0);
          const desktopBounds = (await desktop.boundingBox())!;
          expect(desktopBounds.x + desktopBounds.width / 2).toBeCloseTo(width / 2, 0);
          for (const link of await desktop.getByRole("link").all()) {
            await expect(link).toHaveCSS("min-height", "44px");
            const height = await link.evaluate((node) => {
              const pill = getComputedStyle(node, "::before");
              return (
                node.getBoundingClientRect().height - parseFloat(pill.top) - parseFloat(pill.bottom)
              );
            });
            expect(height).toBeCloseTo(32, 0);
            await captureHover(page, "header-" + (await link.innerText()), link, capture);
          }
        }
        await expect(main.locator(".public-closing")).toHaveCount(0);
        const plan = main.locator(".public-plan-band");
        await expect(plan.locator("h2")).toHaveCSS("font-family", /Kova DM Sans/);
        const bottomActions = main.locator(".public-control-actions");
        await expect(bottomActions).toHaveCount(2);
        for (const group of await bottomActions.all()) {
          const links = group.getByRole("link");
          await expect(links).toHaveCount(3);
          for (const link of await links.all()) {
            await expect(link).toHaveCSS("border-radius", "999px");
            await expect(link).toHaveCSS("min-height", "44px");
            expect(await link.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(
              "rgba(0, 0, 0, 0)",
            );
          }
          if (width === 1440) {
            const positions = await links.evaluateAll((nodes) =>
              nodes.map((node) => node.getBoundingClientRect().top),
            );
            expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(2);
          }
        }
        if (width === 1440) {
          const bounds = (await plan.boundingBox())!;
          const heading = (await plan.locator("h2").boundingBox())!;
          expect(bounds.height).toBeLessThan(200);
          expect(heading.x - bounds.x).toBeCloseTo(24, 0);
        }
        const story = main.locator(".public-product-story");
        const storyLinks = story.locator(".public-product-links a.public-action");
        const storySummaries = story.locator(".overview-demo-disclosure > summary");
        await expect(storyLinks).toHaveCount(17);
        await expect(storySummaries).toHaveCount(4);
        const pillBackground = await bottomActions
          .first()
          .getByRole("link")
          .first()
          .evaluate((node) => getComputedStyle(node).backgroundColor);
        for (const control of [...(await storyLinks.all()), ...(await storySummaries.all())]) {
          await expect(control).toHaveCSS("border-radius", "999px");
          await expect(control).toHaveCSS("min-height", "44px");
          await expect(control).toHaveCSS("background-color", pillBackground);
        }
        for (const card of await story.locator(".public-product-card").all()) {
          const art = card.locator(".overview-artwork");
          await expect(art).toBeVisible();
          const artBounds = await art.boundingBox();
          const cardBounds = await card.boundingBox();
          expect(artBounds!.width).toBeGreaterThan(100);
          expect(artBounds!.height).toBeGreaterThan(60);
          expect(cardBounds!.x).toBeGreaterThanOrEqual(23);
          expect(cardBounds!.x + cardBounds!.width).toBeLessThanOrEqual(width - 23);
          if (width === 390) {
            expect(artBounds!.width).toBeCloseTo(cardBounds!.width, 0);
            const heading = card.locator(".public-product-copy > h3");
            await expect(heading).toHaveCount(1);
            expect(artBounds!.y).toBeLessThan((await heading.boundingBox())!.y);
          }
          // Check the visible editorial copy, not the hidden contents of the
          // separate interactive examples (whose behavior is exercised below).
          await expect(card.locator(".overview-demo-disclosure")).not.toHaveAttribute("open", "");
          const overflow = await card
            .locator(
              ".public-product-copy > :is(h3,p), .public-product-links > a, .overview-demo-disclosure > summary",
            )
            .evaluateAll((nodes) =>
              nodes.flatMap((node) => {
                const box = node.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(node);
                return Array.from(range.getClientRects())
                  .filter(
                    (line) =>
                      line.width > 0 &&
                      (line.left < box.left - 1 ||
                        line.right > box.right + 1 ||
                        line.left < 20 ||
                        line.right > innerWidth - 20),
                  )
                  .map(() => node.textContent);
              }),
            );
          expect(overflow).toEqual([]);
        }
        // Preserve the actual viewport gutters in the evidence rather than cropping
        // the story element to its exact content bounds.
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture("vertical-product-pills", undefined, "actual-browser", "full-page");
        await capture("compact-plan", plan, "actual-browser", "element");
        await capture(
          "three-by-three-controls",
          main.locator(".public-control-grid"),
          "actual-browser",
          "element",
        );
        if (theme === "light") {
          const selected = main.locator('.public-gallery-chapters button[aria-pressed="true"]');
          const rgb = await selected.evaluate((node) => {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext("2d")!;
            ctx.fillStyle = getComputedStyle(node).backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
          });
          expect(Math.min(...rgb)).toBeGreaterThan(175);
          expect(Math.max(...rgb)).toBeLessThan(245);
          expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(4);
        }
        const chapter = main.locator(".overview-gallery-chapter");
        await expect(chapter).not.toHaveAttribute("data-gallery-scroll", "pinned");
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const rail = main.locator(".public-product-gallery");
        // Normal-motion scrolling must not mask or translate editorial text.
        for (const heading of await story.locator(".public-product-copy > h3").all()) {
          for (const offset of [height - 20, height / 2, 160]) {
            await heading.evaluate((node, y) => {
              window.scrollTo(0, node.getBoundingClientRect().top + scrollY - y);
            }, offset);
            await expect(heading).toHaveCSS("clip-path", "none");
            await expect(heading).toHaveCSS("animation-name", "none");
            await expect(heading).toHaveCSS("transform", "none");
            await expect(heading).toHaveCSS("opacity", "1");
          }
        }
        if (width === 1440) {
          await expect(chapter).toHaveAttribute("data-gallery-scroll", "pinned");
          const geometry = await chapter.evaluate((node) => {
            const top = parseFloat((node as HTMLElement).style.getPropertyValue("--gallery-top"));
            return {
              top,
              start:
                node.getBoundingClientRect().top +
                scrollY +
                parseFloat(getComputedStyle(node).paddingTop) -
                top,
              travel: parseFloat((node as HTMLElement).style.getPropertyValue("--gallery-travel")),
            };
          });
          expect(geometry.travel).toBeGreaterThan(0);
          const panel = chapter.locator(".overview-gallery-panel");
          for (const [name, progress] of [
            ["start", 0],
            ["middle", 0.5],
            ["end", 1],
            ["reverse", 0.35],
          ] as const) {
            await page.evaluate(
              (y) => window.scrollTo(0, y),
              geometry.start + geometry.travel * progress,
            );
            await expect
              .poll(async () =>
                Math.abs(
                  (await rail.evaluate((node) => node.scrollLeft)) - geometry.travel * progress,
                ),
              )
              .toBeLessThan(4);
            expect(Math.abs((await panel.boundingBox())!.y - geometry.top)).toBeLessThan(4);
            await capture("horizontal-scroll-" + name);
          }
          await activate(chapter.locator(".public-gallery-chapters button").nth(2));
          await expect(chapter.locator(".public-gallery-chapters button").nth(2)).toHaveAttribute(
            "aria-pressed",
            "true",
          );
          await page.evaluate((y) => window.scrollTo(0, y), geometry.start + geometry.travel + 280);
          await expect
            .poll(async () => (await panel.boundingBox())!.y)
            .toBeLessThan(geometry.top - 200);
          await capture("horizontal-scroll-release");
          await page.evaluate((y) => window.scrollTo(0, y), geometry.start);
          await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeLessThan(4);
          const voice = rail.locator('[data-product="voice"] .overview-demo-disclosure > summary');
          await activate(voice);
          await expect(chapter).not.toHaveAttribute("data-gallery-scroll", "pinned");
          await expect(
            rail.locator('[data-product="voice"] .overview-demo-disclosure'),
          ).toHaveAttribute("open", "");
          await activate(voice);
          await expect(chapter).toHaveAttribute("data-gallery-scroll", "pinned");
        } else {
          await expect(chapter).not.toHaveAttribute("data-gallery-scroll", "pinned");
          await rail.scrollIntoViewIfNeeded();
          await rail.evaluate((node) => {
            node.scrollLeft = node.scrollWidth;
          });
          await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
          await capture("mobile-horizontal-gallery");
        }
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(chapter).not.toHaveAttribute("data-gallery-scroll", "pinned");
        await rail.evaluate((node) => {
          node.scrollLeft = 0;
        });
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(main.locator(".overview-hero-art")).toHaveCount(0);
        const artwork = main.locator(".overview-artwork");
        await expect(artwork).toHaveCount(8);
        expect(
          await artwork.evaluateAll(
            (nodes) => new Set(nodes.map((node) => node.getAttribute("data-artwork"))).size,
          ),
        ).toBe(8);
        for (const image of await artwork.locator("img").all()) {
          await expect
            .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
            .toBe(1024);
        }
        const summaries = main.locator(
          ":is(.overview-example-disclosure, .overview-demo-disclosure) > summary",
        );
        await expect(summaries).toHaveCount(9);
        for (const summary of await summaries.all()) {
          await expect(summary).toHaveCSS("list-style-type", "none");
          await expect(summary).toHaveCSS("display", "block");
        }
        await expect(main.locator(".overview-example-disclosure")).not.toHaveAttribute("open", "");
        await activate(main.locator(".overview-example-disclosure > summary"));
        await expect(main.locator(".overview-example-disclosure")).toHaveAttribute("open", "");
        const choices = main.getByRole("group", { name: "Choose an example" });
        for (const [label, heading] of [
          ["Write", "Give your idea a voice."],
          ["Learn", "Make an idea click."],
          ["Plan", "Make a plan you can use."],
        ] as const) {
          const target = choices.getByRole("button", { name: label, exact: true });
          if (width === 1440) await captureHover(page, "example-" + label, target, capture);
          await target.focus();
          await capture("example-" + label + "-focus", target);
          await activate(target);
          await expect(choices.locator('[aria-pressed="true"]')).toHaveText(label);
          await expect(main.getByRole("heading", { name: heading, exact: true })).toBeVisible();
          await capture(
            "example-" + label + "-selected",
            main.locator(".public-workflow-example"),
            "actual-browser",
            "element",
          );
        }
        const stage = main.locator(".overview-application-stage");
        await expect(stage).toHaveAttribute("data-scenario", "2");
        await activate(choices.getByRole("button", { name: "Learn", exact: true }));
        await expect(stage).toHaveAttribute("data-scenario", "1");
        await activate(choices.getByRole("button", { name: "Write", exact: true }));
        await expect(stage).toHaveAttribute("data-scenario", "0");
        await capture("chromatic-application-stage", stage, "actual-browser", "element");
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const replay = main.locator(".overview-replay");
        await activate(replay.getByRole("button", { name: "Replay example", exact: true }));
        await expect(
          replay.getByRole("button", { name: "Replay example", exact: true }),
        ).toBeVisible();
        await expect(replay.locator(".kova-response-output")).toBeVisible({ timeout: 10000 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const openDemo = async (name: string) => {
          const disclosure = main.locator(
            '[data-product="' + name + '"] .overview-demo-disclosure',
          );
          await expect(disclosure).toHaveCount(1);
          if (!(await disclosure.evaluate((node) => (node as HTMLDetailsElement).open))) {
            await activate(disclosure.locator(":scope > summary"));
          }
          await expect(disclosure).toHaveAttribute("open", "");
        };
        await openDemo("models");
        const plot = main.locator('[data-overview-demo="simulation"]');
        await expect(plot.locator("output")).toHaveText("y = 7");
        await plot.locator('input[type="range"]').first().fill("3");
        await expect(plot.locator("output")).toHaveText("y = 10");
        await capture("interactive-plot", plot, "actual-browser", "element");
        await activate(plot.getByRole("button", { name: "Reset", exact: true }));
        await expect(plot.locator("output")).toHaveText("y = 7");
        await openDemo("research");
        const research = main.locator('[data-overview-demo="research"]');
        await activate(research.locator("summary"));
        await expect(research.getByRole("link", { name: /KovaGPT documentation/ })).toBeVisible();
        await capture("source-inspection", research, "actual-browser", "element");
        await activate(research.getByRole("button", { name: "Try a quiz" }));
        await research.getByRole("radio", { name: "Photosynthesis", exact: true }).check();
        await activate(research.getByRole("button", { name: "Check answer" }));
        await expect(research.getByText("Correct", { exact: true })).toBeVisible();
        await activate(research.getByRole("button", { name: "Inspect sources" }));
        await openDemo("create");
        const images = main.locator('[data-overview-demo="images"]');
        await activate(images.getByRole("button", { name: "Watercolor", exact: true }));
        await expect(images.locator(".overview-image-stage img")).toHaveAttribute(
          "alt",
          /watercolor/i,
        );
        await openDemo("work");
        const editor = main.locator('[data-overview-demo="document"]');
        const draft = editor.locator("textarea");
        const original = await draft.inputValue();
        await draft.fill(original + "\nBring a notebook.");
        await activate(editor.getByRole("button", { name: "Compare versions" }));
        await expect(editor.getByRole("region", { name: "Changes from original" })).toContainText(
          "Bring a notebook.",
        );
        await capture("editable-draft-comparison", editor, "actual-browser", "element");
        await activate(editor.getByRole("button", { name: "Apply draft" }));
        await expect(editor.getByRole("status")).toHaveText("Draft applied in this tab.");
        await draft.fill("Unapplied edit");
        await activate(editor.getByRole("button", { name: "Discard changes" }));
        await expect(draft).toHaveValue(original + "\nBring a notebook.");
        await activate(main.getByRole("button", { name: "Pause visual effects" }));
        await expect(main).toHaveAttribute("data-overview-motion", "off");
        await expect(main.locator(".overview-atmosphere > div").first()).toHaveCSS(
          "animation-name",
          "none",
        );
        await activate(main.getByRole("button", { name: "Resume visual effects" }));
        const actions = main.locator("a.public-action");
        const hrefs = await actions.evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLAnchorElement).getAttribute("href") ?? ""),
        );
        expect(hrefs).toHaveLength(48);
        const gallery = main.getByRole("region", { name: "More KovaGPT products" });
        const chapterButtons = main.locator(".public-gallery-chapters button");
        await expect(chapterButtons).toHaveCount(4);
        await expect(main.getByRole("button", { name: "Previous", exact: true })).toBeDisabled();
        for (let i = 0; i < 4; i++) {
          await activate(chapterButtons.nth(i));
          await expect(chapterButtons.nth(i)).toHaveAttribute("aria-pressed", "true");
          await expect(main.locator(".public-gallery-counter")).toHaveText(i + 1 + " / 4");
          await capture("chapter-" + (i + 1), gallery);
        }
        await expect(main.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
        await activate(main.getByRole("button", { name: "Previous", exact: true }));
        await expect(chapterButtons.nth(2)).toHaveAttribute("aria-pressed", "true");
        await activate(chapterButtons.first());
        await expect(chapterButtons.first()).toHaveAttribute("aria-pressed", "true");
        await expect(
          main.locator(".public-product-story .public-product-preview").first(),
        ).toHaveCSS("animation-name", "none");
        const products = main.locator(".public-product-card");
        await expect(products).toHaveCount(8);
        for (const product of await products.all()) {
          const name = await product.getAttribute("data-product");
          await openDemo(name!);
          await expect(product.locator("[data-overview-demo]").first()).toBeVisible();
          await capture("product-" + name, product, "actual-browser", "element");
        }
        await capture(
          "organization-suite",
          main.locator(".public-organization-suite"),
          "actual-browser",
          "element",
        );
        for (const [index, href] of hrefs.entries()) {
          expect(href.startsWith("/") && !href.startsWith("//")).toBe(true);
          const target = actions.nth(index);
          if (await target.evaluate((node) => Boolean(node.closest("details:not([open])")))) {
            await activate(main.locator(".overview-example-disclosure > summary"));
          }
          await expect(target).toBeVisible();
          if (width === 1440) await captureHover(page, "action-" + index, target, capture);
          await activate(target);
          await expect.poll(() => new URL(page.url()).pathname).toBe(href);
          await waitForKovaHydration(page);
          await expect(page.locator("main").first()).toBeVisible();
          await capture("action-" + index + "-destination");
          await open();
        }
        const footer = await assertPublicFooter(page);
        const nav = footer.getByRole("navigation", { name: "Footer navigation" });
        await expect(nav.getByRole("link", { includeHidden: true })).toHaveCount(63);
        if (width === 390) {
          for (const name of [
            "Products",
            "Developers",
            "Resources",
            "Security and legal",
            "Company",
            "Connections",
          ]) {
            const toggle = nav.getByRole("button", { name, exact: true });
            await activate(toggle);
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await expect(toggle.locator("svg")).toBeHidden();
            await capture("footer-" + name + "-expanded", footer, "actual-browser", "element");
            await activate(toggle);
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
          }
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let y = 0; y < scrollHeight; y += Math.floor(height * 0.8)) {
          await page.evaluate((top) => window.scrollTo(0, top), y);
          await capture("scroll-" + String(y).padStart(5, "0"));
        }
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await capture("scroll-bottom");
        await sharedNavigationEvidence(page, width, capture);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("Page 009 About company editorial " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(240_000);
      const folder = "artifacts/public-design/page-009/about-" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        await context.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          if (url.origin === "http://127.0.0.1:4189") await route.continue();
          else await route.abort();
        });
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/about");
        const main = page.locator("main.public-about");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("About");
        await expect(main.locator(".about-lead")).toContainText("long-term benefit of humanity");
        await expect(main.getByRole("heading", { name: "Safety by design" })).toBeVisible();
        await expect(main.getByRole("heading", { name: "Privacy and user control" })).toBeVisible();
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        await expect(main.getByRole("heading", { level: 1 })).toHaveCSS(
          "font-family",
          /Kova DM Sans/,
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        await captureFullPage(page, { path: folder + "/full.png" });
        const links = main.locator("a");
        await expect(links).toHaveCount(16);
        const destinations = await links.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("href")!),
        );
        for (const [index, destination] of destinations.entries()) {
          expect(destination.startsWith("/") && !destination.startsWith("//")).toBe(true);
          const link = links.nth(index);
          await link.focus();
          await expect(link).toBeFocused();
          if (width === 390) await link.tap();
          else await link.click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
          await waitForKovaHydration(page);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
          await expect(page.getByRole("main")).not.toContainText("Page not found");
          await page.screenshot({ path: folder + "/destination-" + (index + 1) + ".png" });
          await openReviewedPage(page, "/about");
        }
        await page.goto("/company");
        await expect.poll(() => new URL(page.url()).pathname).toBe("/about");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("About");
        await assertPublicFooter(page);
        if (width === 390) {
          const menu = page.getByRole("button", { name: "Open navigation" });
          await menu.click();
          const about = page
            .getByRole("navigation", { name: "Mobile public navigation" })
            .getByRole("link", { name: "About", exact: true });
          await expect(about).toHaveAttribute("href", "/about");
          await page.keyboard.press("Escape");
          await expect(menu).toHaveAttribute("aria-expanded", "false");
        } else {
          await expect(
            page
              .locator(".kova-public-desktop-links")
              .getByRole("link", { name: "About", exact: true }),
          ).toHaveAttribute("aria-current", "page");
        }
        await main.getByRole("link", { name: "Products", exact: true }).click();
        await expect(page.locator("main.public-overview")).toBeVisible();
        await expect(page.locator("main.public-overview a.public-action")).toHaveCount(48);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("Page 011 feature directory " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(240_000);
      const folder = "artifacts/public-design/page-011/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        await context.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          if (url.origin === "http://127.0.0.1:4189") await route.continue();
          else await route.abort();
        });
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        const open = () => openReviewedPage(page, "/features");
        const activate = (target: Locator) => (width === 390 ? target.tap() : target.click());
        await open();
        const main = page.locator("main.public-features");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Features");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        await expect(main.getByRole("heading", { level: 1 })).toHaveCSS(
          "font-family",
          /Kova DM Sans/,
        );
        const art = main.locator("img.feature-artwork");
        await expect(art).toHaveCount(3);
        for (const [index, name, imageWidth] of [
          [0, "ink-circle", 640],
          [1, "ideas-in-motion", 1400],
          [2, "pigment-bloom", 640],
        ] as const) {
          const image = art.nth(index);
          await expect(image).toHaveAttribute("src", "/images/features/" + name + ".avif");
          await expect(image).toBeVisible();
          await expect
            .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
            .toBe(imageWidth);
        }
        const entries = main.locator(".feature-entry");
        await expect(entries).toHaveCount(20);
        await expect(main.locator(".feature-group")).toHaveCount(5);
        const statementColor = await main
          .locator(".about-statement")
          .evaluate((node) => getComputedStyle(node).backgroundColor);
        for (const group of await main.locator(".feature-group").all()) {
          await expect(group).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
          await expect(group).toHaveCSS("padding", "0px");
          await expect(group).toHaveCSS("border-radius", "0px");
          await expect(group).toHaveCSS("border-width", "0px");
        }
        for (const card of await entries.all()) {
          await expect(card).toHaveCSS("border-radius", "14px");
          await expect(card).toHaveCSS("border-width", "0px");
          await expect(card).toHaveCSS("background-color", statementColor);
        }
        const heroArt = await art.first().boundingBox();
        expect(heroArt).not.toBeNull();
        expect(heroArt!.width / heroArt!.height).toBeCloseTo(1.5, 2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        await page.evaluate(() => document.fonts.ready);
        if (width === 1440) {
          const groups = main.locator(".feature-group");
          for (const [left, right] of [
            [0, 1],
            [2, 3],
          ] as const) {
            const a = await groups.nth(left).locator(".feature-entry").last().boundingBox();
            const b = await groups.nth(right).locator(".feature-entry").last().boundingBox();
            expect(Math.abs(a!.y + a!.height - (b!.y + b!.height))).toBeLessThan(2);
          }
          const lines = await groups
            .first()
            .locator(".feature-entry span")
            .evaluateAll((nodes) =>
              nodes.map((node) =>
                Math.round(
                  node.getBoundingClientRect().height /
                    parseFloat(getComputedStyle(node).lineHeight),
                ),
              ),
            );
          await expect(groups.first().locator(".feature-entry strong")).toHaveText([
            "Chat",
            "Thinking",
            "Search the web",
            "Research",
          ]);
          expect(lines).toEqual([2, 2, 1, 2]);
          const library = groups.nth(2).locator('a[href="/features/library"] span');
          expect(
            await library.evaluate((node) =>
              Math.round(
                node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
              ),
            ),
          ).toBe(2);
        }
        await captureFullPage(page, { path: folder + "/full.png" });
        const introTitle = main.locator(".about-intro h1");
        await expect(introTitle).toHaveCSS("animation-name", "none");
        for (const image of await art.all()) {
          await expect(image).toHaveCSS("animation-name", "none");
        }
        const statementArt = art.nth(1);
        const measureStatement = () =>
          statementArt.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return {
              left: box.left + window.scrollX,
              top: box.top + window.scrollY,
              width: box.width,
              height: box.height,
              src: new URL((node as HTMLImageElement).currentSrc).pathname,
              position: style.objectPosition,
              fit: style.objectFit,
              opacity: style.opacity,
              clip: style.clipPath,
              transform: style.transform,
              animations: node.getAnimations().length,
            };
          });
        const statementLayout = await measureStatement();
        const expectStaticArt = async () => {
          const { left, top, width, height, ...paint } = await measureStatement();
          expect(paint).toEqual({
            src: "/images/features/ideas-in-motion.avif",
            position: "50% 50%",
            fit: "cover",
            opacity: "1",
            clip: "none",
            transform: "none",
            animations: 0,
          });
          const box = { left, top, width, height };
          for (const key of ["left", "top", "width", "height"] as const) {
            expect(Math.abs(box[key] - statementLayout[key]), key).toBeLessThan(1);
          }
        };
        await expectStaticArt();
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await expect(introTitle).toHaveCSS("animation-name", "kova-features-editorial-enter");
        await expect(entries.first()).toHaveCSS("transition-property", "background-color");
        const scrollEffects = await page.evaluate(() => CSS.supports("animation-timeline: view()"));
        for (const [index, name] of [
          [0, "kova-features-art-reveal"],
          [1, "none"],
          [2, "kova-features-art-reverse"],
        ] as const) {
          await expect(art.nth(index)).toHaveCSS("animation-name", scrollEffects ? name : "none");
        }
        // Sample the same entrance, full view and return in every engine.
        // Only the other illustrations animate. Scrolling the page should
        // change the viewport coordinates but never the artwork's document box.
        const scrollStatement = async (fraction: number) => {
          const target = await page.evaluate(
            ({ top, height, fraction }) => {
              const target = Math.round(top - window.innerHeight + height * fraction);
              window.scrollTo({ top: target, behavior: "instant" });
              return target;
            },
            { top: statementLayout.top, height: statementLayout.height, fraction },
          );
          await expect
            .poll(() => page.evaluate((target) => Math.abs(window.scrollY - target), target))
            .toBeLessThanOrEqual(1);
          await expectStaticArt();
        };
        await scrollStatement(0.2);
        await page.screenshot({ path: folder + "/scroll-reveal-early.png" });
        await scrollStatement(0.98);
        await page.screenshot({ path: folder + "/scroll-reveal-late.png" });
        await scrollStatement(0.2);
        if (scrollEffects) {
          await expect(entries.first()).toHaveCSS("animation-name", "kova-features-card-reveal");
          await expect(main.locator(".about-editorial-copy").first()).toHaveCSS(
            "animation-name",
            "kova-features-copy-reveal",
          );
          await art.last().evaluate((node) => node.scrollIntoView({ block: "center" }));
          await expect(art.last()).toHaveCSS("opacity", "1");
          await page.screenshot({ path: folder + "/editorial-reveal.png" });
        }
        if (width === 1440) {
          const first = entries.first();
          await first.hover();
          await expect(first.locator("strong")).toHaveCSS("text-decoration-line", "underline");
          await expect(first).not.toHaveCSS("background-color", statementColor);
          await page.screenshot({ path: folder + "/editorial-hover.png" });
          await page.mouse.move(0, 0);
          await expect(first).toHaveCSS("background-color", statementColor);
          await first.focus();
          await page.keyboard.press("Tab");
          await expect(entries.nth(1)).toBeFocused();
          await expect(entries.nth(1).locator("strong")).toHaveCSS(
            "text-decoration-line",
            "underline",
          );
          await page.screenshot({ path: folder + "/editorial-keyboard-focus.png" });
        }
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(introTitle).toHaveCSS("animation-name", "none");
        for (const image of await art.all()) {
          await expect(image).toHaveCSS("animation-name", "none");
        }
        const story = main.locator(".about-statement");
        const previous = story.getByRole("button", { name: "Previous chapter", exact: true });
        const next = story.getByRole("button", { name: "Next chapter", exact: true });
        const counter = story.locator("[data-chapter-count]");
        const chapters = story.locator(".feature-story-tabs");
        await expect(chapters.getByRole("button")).toHaveCount(4);
        expect(
          await chapters.evaluate((rail) =>
            Array.from(rail.querySelectorAll("button")).every((button) => {
              const box = button.getBoundingClientRect();
              const bounds = rail.getBoundingClientRect();
              return (
                box.left >= bounds.left - 1 &&
                box.right <= bounds.right + 1 &&
                button.scrollWidth <= button.clientWidth + 1
              );
            }),
          ),
        ).toBe(true);
        await expect(previous).toBeDisabled();
        await expect(counter).toHaveText("1 / 4");
        await activate(next);
        await expect(counter).toHaveText("2 / 4");
        await expect(story.getByRole("heading")).toHaveText("Make the unfamiliar feel clearer.");
        await expectStaticArt();
        await expect(story.locator(".feature-story-content")).toHaveCSS("animation-name", "none");
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await activate(next);
        await expect(story.getByRole("heading")).toHaveText("Give your ideas somewhere to grow.");
        await expectStaticArt();
        await expect(story.locator(".feature-story-content")).toHaveCSS(
          "animation-name",
          "kova-feature-chapter-next",
        );
        await story.screenshot({ path: folder + "/chapter-create.png", animations: "disabled" });
        await page.emulateMedia({ reducedMotion: "reduce" });
        if (width === 1440) {
          const artwork = story.locator(".feature-story-art");
          await artwork.scrollIntoViewIfNeeded();
          const box = await artwork.boundingBox();
          expect(box).not.toBeNull();
          const x = box!.x + box!.width * 0.75;
          const y = box!.y + box!.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x - 100, y, { steps: 6 });
          await page.mouse.up();
        } else {
          const artwork = story.locator(".feature-story-art");
          await artwork.scrollIntoViewIfNeeded();
          const box = await artwork.boundingBox();
          expect(box).not.toBeNull();
          const x = box!.x + box!.width * 0.75;
          const y = box!.y + box!.height / 2;
          const session = await context.newCDPSession(page);
          await session.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          await session.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: x - 100, y }],
          });
          await session.send("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
          });
          await session.detach();
        }
        await expect(counter).toHaveText("4 / 4");
        await expectStaticArt();
        await expect(next).toBeDisabled();
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await expect(previous).toBeEnabled();
        await previous.scrollIntoViewIfNeeded();
        await activate(previous);
        await expect(counter).toHaveText("3 / 4");
        await expectStaticArt();
        await expect(story.locator(".feature-story-content")).toHaveCSS(
          "animation-name",
          "kova-feature-chapter-prev",
        );
        await page.emulateMedia({ reducedMotion: "reduce" });
        await activate(story.getByRole("link", { name: "Browse this chapter", exact: true }));
        const filters = main.getByRole("group", { name: "Filter features by category" });
        await expect(
          filters.getByRole("button", { name: "Create and communicate" }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(entries).toHaveCount(4);
        await expect(main.locator(".feature-group")).toHaveAttribute(
          "aria-label",
          "Create and communicate",
        );
        const categorySearch = main.getByRole("searchbox", { name: "Search features" });
        await categorySearch.fill("Code");
        await expect(entries).toHaveCount(1);
        await expect(entries.first()).toContainText("Code");
        await categorySearch.press("Escape");
        await expect(entries).toHaveCount(4);
        await activate(filters.getByRole("button", { name: "Work and automation" }));
        await expect(main.locator(".feature-group")).toHaveAttribute(
          "aria-label",
          "Work and automation",
        );
        await page.screenshot({ path: folder + "/category-filter.png" });
        await activate(filters.getByRole("button", { name: "All", exact: true }));
        await expect(entries).toHaveCount(20);
        await activate(story.getByRole("button", { name: "Explore", exact: true }));
        await expect(counter).toHaveText("1 / 4");
        await expect(story.getByRole("heading")).toHaveText(
          "Intelligence that moves ideas forward.",
        );
        await expectStaticArt();
        for (const chapter of ["Understand", "Create", "Keep going", "Explore"]) {
          const tab = story
            .locator(".feature-story-tabs")
            .getByRole("button", { name: chapter, exact: true });
          await activate(tab);
          await expect(tab).toHaveAttribute("aria-pressed", "true");
          await expect(story.getByRole("heading")).toHaveCount(1);
          await expectStaticArt();
        }
        await expect(story.locator(".feature-story-content")).toHaveCSS("animation-name", "none");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        await page.evaluate(() => window.scrollTo(0, 0));
        await activate(main.getByRole("link", { name: "Explore all features", exact: true }));
        await expect.poll(() => new URL(page.url()).hash).toBe("#feature-directory");
        const search = main.getByRole("searchbox", { name: "Search features" });
        await search.focus();
        await expect(search).toBeFocused();
        await page.screenshot({ path: folder + "/search-focus.png" });
        await search.fill("Cloud Browser");
        await expect(entries).toHaveCount(1);
        await expect(entries.first()).toContainText("Cloud Browser");
        await expect(main.getByRole("status")).toHaveText("1 feature");
        await page.screenshot({ path: folder + "/search-result.png" });
        await search.press("Escape");
        await expect(entries).toHaveCount(20);
        await search.fill("zz-no-kova-feature-zz");
        await expect(entries).toHaveCount(0);
        await expect(main.getByRole("heading", { name: "No matching features" })).toBeVisible();
        await page.screenshot({ path: folder + "/search-empty.png" });
        await activate(main.getByRole("button", { name: "Clear search", exact: true }));
        await expect(search).toBeFocused();
        await expect(entries).toHaveCount(20);
        await search.fill("images");
        await activate(main.getByRole("button", { name: "Clear feature search" }));
        await expect(entries).toHaveCount(20);
        await page.screenshot({ path: folder + "/search-cleared.png" });
        const destinations = await entries.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("href")!),
        );
        expect(new Set(destinations).size).toBe(20);
        for (const [index, destination] of destinations.entries()) {
          expect(destination.startsWith("/features/")).toBe(true);
          const link = entries.nth(index);
          await link.focus();
          await expect(link).toBeFocused();
          if (width === 1440) {
            await link.hover();
            await page.screenshot({ path: folder + "/hover-" + index + ".png" });
          }
          await activate(link);
          await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
          await waitForKovaHydration(page);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
          await page.screenshot({ path: folder + "/destination-" + index + ".png" });
          await open();
        }
        await assertPublicFooter(page);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 844],
    [768, 900],
  ] as const) {
    test("Page 012 pricing " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-012/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 768,
        isMobile: width < 768,
      });
      try {
        await context.route("**/*", (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin === "http://127.0.0.1:4189" && request.method() === "GET")
            return route.continue();
          return route.abort();
        });
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/pricing");
        const main = page.locator("main.pricing-review");
        const activate = (target: Locator) => (width < 768 ? target.tap() : target.click());
        const checkOverflow = async () => {
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width + 1);
        };
        const checkTextLayout = async () => {
          const text = await main
            .locator(
              "h1, h2, h3, h4, p, li, summary, dt, dd, .pricing-price-value, .pricing-seat-box strong",
            )
            .evaluateAll(async (nodes) => {
              await document.fonts.ready;
              return nodes
                .filter((node) => node.getClientRects().length > 0)
                .map((node) => {
                  const style = getComputedStyle(node);
                  const tracking = Number.parseFloat(style.letterSpacing) || 0;
                  return {
                    text: node.textContent?.trim().slice(0, 100),
                    tracking,
                    compressed: tracking < -0.01,
                    overflow: node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 2,
                  };
                });
            });
          expect(text.filter((item) => item.compressed || item.overflow)).toEqual([]);
        };
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Upgrade your plan");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        await expect(main.getByRole("heading", { level: 1 })).toHaveCSS(
          "font-family",
          /Kova DM Sans/,
        );
        const cards = main.locator("[data-pricing-plan]");
        await expect(cards).toHaveCount(3);
        const loadedFont = await main.getByRole("heading", { level: 1 }).evaluate(async (node) => {
          const style = getComputedStyle(node);
          const font = style.fontWeight + " " + style.fontSize + ' "Kova DM Sans"';
          const faces = await document.fonts.load(font, node.textContent ?? "");
          return faces.some((face) => face.status === "loaded");
        });
        expect(loadedFont).toBe(true);
        await checkTextLayout();
        if (width < 1024) {
          const cardBoxes = await cards.evaluateAll((nodes) =>
            nodes.map((node) => {
              const box = node.getBoundingClientRect();
              return { left: box.left, top: box.top, bottom: box.bottom };
            }),
          );
          expect(cardBoxes[1].left).toBeCloseTo(cardBoxes[0].left, 0);
          expect(cardBoxes[1].top).toBeGreaterThanOrEqual(cardBoxes[0].bottom);
          expect(cardBoxes[2].top).toBeGreaterThanOrEqual(cardBoxes[1].bottom);
        }
        if (width < 768) {
          const comparisons = main.locator(".public-phone-plan-row dl > div");
          await expect(comparisons.first()).toHaveCSS("display", "grid");
          await expect(comparisons.first().locator("dd")).toHaveCSS("font-size", "14px");
        }
        for (const [index, price] of ["$0", "$16", "$80"].entries()) {
          await expect(cards.nth(index).locator(".pricing-price-value")).toHaveText(price);
          await expect(cards.nth(index)).toHaveCSS("border-width", "0px");
        }
        await expect(main.getByRole("button", { name: "Free plan", exact: true })).toBeDisabled();
        await expect(main.getByRole("region", { name: "Plan comparison" })).toBeVisible();
        await checkOverflow();
        await assertPublicFooter(page);
        await captureFullPage(page, { path: folder + "/individual.png" });
        const details = main.locator(".pricing-detailed-comparison");
        const summary = details.locator("summary");
        const detailContent = details.locator(".pricing-detail-content");
        const features = details.locator(".pricing-detail-feature");
        const search = details.getByRole("searchbox", { name: "Find a feature" });
        const differences = details.getByRole("checkbox", { name: "Show only differences" });
        const cardSizes = () =>
          cards.evaluateAll((nodes) =>
            nodes.map((node) => ({
              width: node.getBoundingClientRect().width,
              height: node.getBoundingClientRect().height,
            })),
          );
        const originalSizes = await cardSizes();
        await expect(detailContent).toBeHidden();
        await activate(summary);
        await expect(details).toHaveAttribute("open", "");
        await expect(features).toHaveCount(16);
        await expect(details.getByRole("status")).toHaveText("16 features");
        expect(await cardSizes()).toEqual(originalSizes);
        await checkOverflow();
        await checkTextLayout();
        if (width < 768) {
          const cell = features.first().getByRole("cell").first();
          await expect(cell).toHaveCSS("display", "grid");
          await expect(cell).toHaveCSS("font-size", "14px");
        }
        // Reproduce the scrolled, expanded comparison before collecting a
        // top-origin screenshot; the live navigation must remain sticky.
        const pricingHeader = page.locator("[data-public-shell] > .kova-public-header");
        await expect(pricingHeader).toHaveCSS("position", "sticky");
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        await captureFullPage(page, { path: folder + "/detailed-comparison.png" });
        await search.fill("memory");
        await expect(features).toHaveCount(2);
        await search.fill("");
        await differences.check();
        if (PUBLISH_TASK_INTERVALS) {
          await expect(features).toHaveCount(4);
          await search.fill("scheduled tasks");
          await expect(features).toHaveCount(1);
          const taskCells = features.getByRole("cell");
          for (const [index, label] of [
            "Free: 2 task slots · every hour",
            "Plus: 5 task slots · every 30 minutes",
            "Pro: No plan-based slot limit · every 15 minutes",
          ].entries()) {
            await expect(taskCells.nth(index)).toHaveAccessibleName(label);
            await expect(taskCells.nth(index)).toBeVisible();
          }
        } else {
          await expect(features).toHaveCount(3);
          await search.fill("scheduled");
          await expect(features).toHaveCount(0);
          await differences.uncheck();
          await expect(features).toHaveCount(1);
          await expect(features).toContainText(
            "Unavailable until an approved scheduler is connected",
          );
          await expect(details).not.toContainText("every 15 minutes");
        }
        await search.clear();
        await differences.uncheck();
        await search.fill("zz-no-such-feature-zz");
        await expect(features).toHaveCount(0);
        await expect(details.getByText("No matching features.")).toBeVisible();
        await activate(details.getByRole("button", { name: "Clear filters" }));
        await expect(search).toBeFocused();
        await expect(features).toHaveCount(16);
        await summary.focus();
        await summary.press("Enter");
        await expect(detailContent).toBeHidden();
        expect(await cardSizes()).toEqual(originalSizes);
        const organizations = main.getByRole("button", {
          name: "Business & Enterprise",
          exact: true,
        });
        await activate(organizations);
        await expect(organizations).toHaveAttribute("aria-pressed", "true");
        await expect(cards).toHaveCount(0);
        await expect(main.getByRole("heading", { name: "Business", exact: true })).toBeVisible();
        await expect(main.getByRole("heading", { name: "Enterprise", exact: true })).toBeVisible();
        await expect(main.getByText("1+ members (planned)", { exact: true })).toBeVisible();
        await expect(main.getByText("1+ members", { exact: true })).toBeVisible();
        await expect(main).toContainText("Current self-service checkout supports 2–150 seats.");
        await expect(main.getByRole("heading", { name: "Planned capabilities" })).toHaveCount(2);
        await expect(main.getByText("subject to verification")).toHaveCount(0);
        const business = main.getByRole("link", { name: "Get Business", exact: true });
        await expect(business).toHaveAttribute("href", "/team");
        await checkOverflow();
        await checkTextLayout();
        if (width < 480) {
          const seats = main.locator(".pricing-seat-grid .pricing-seat-box");
          const boxes = await seats.evaluateAll((nodes) =>
            nodes.map((node) => {
              const box = node.getBoundingClientRect();
              return { top: box.top, bottom: box.bottom };
            }),
          );
          expect(boxes).toHaveLength(2);
          expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom);
        }
        await captureFullPage(page, { path: folder + "/organizations.png" });
        const contact = main.getByRole("button", { name: "Contact sales about Enterprise" });
        await activate(contact);
        const dialog = page.getByRole("dialog", { name: "Build your Kova Enterprise workspace" });
        await expect(dialog).toBeVisible();
        expect(
          await dialog.locator("form").evaluate((form: HTMLFormElement) => form.checkValidity()),
        ).toBe(false);
        const teamSize = dialog.getByRole("textbox", { name: "Team size", exact: true });
        await expect(teamSize).toHaveAttribute("inputmode", "numeric");
        await expect(teamSize).toHaveAttribute("type", "text");
        await expect(teamSize).toHaveValue("");
        await activate(teamSize);
        await expect(teamSize).toBeFocused();
        await expect(page.getByRole("listbox")).toHaveCount(0);
        await page.screenshot({ path: folder + "/enterprise-team-size-focused.png" });
        for (const size of ["0", "-1", "1.5", "abc", ""]) {
          await teamSize.fill(size);
          expect(await teamSize.evaluate((node: HTMLInputElement) => node.checkValidity())).toBe(
            false,
          );
        }
        for (const size of ["1", "37", "1250"]) {
          await teamSize.fill(size);
          await expect(teamSize).toHaveValue(size);
          expect(await teamSize.evaluate((node: HTMLInputElement) => node.checkValidity())).toBe(
            true,
          );
        }
        await teamSize.fill("37");
        await page.screenshot({ path: folder + "/enterprise-team-size-filled.png" });
        await expect(dialog).toHaveAttribute("data-pricing-enterprise-dialog", "");
        if (width < 768) {
          await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "20px");
          await expect(dialog.getByRole("heading")).toHaveCSS("line-height", "26px");
        }
        const submit = dialog.getByRole("button", { name: "Contact sales", exact: true });
        const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
        await dialog.evaluate((node) => {
          node.scrollTop = 0;
        });
        await page.screenshot({ path: folder + "/enterprise-contact.png" });
        await submit.scrollIntoViewIfNeeded();
        await expect(submit).toBeInViewport({ ratio: 1 });
        await cancel.scrollIntoViewIfNeeded();
        await expect(cancel).toBeInViewport({ ratio: 1 });
        await expect(submit).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: folder + "/enterprise-contact-actions.png" });
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(contact).toBeFocused();
        for (const item of await main.locator(".pricing-faq-item").all()) {
          const summary = item.locator("summary");
          await activate(summary);
          await expect(item).toHaveAttribute("open", "");
          await expect(item.locator("p")).toBeVisible();
          await checkTextLayout();
          await summary.press("Enter");
          await expect(item).not.toHaveAttribute("open", "");
        }
        await activate(business);
        await expect(page).toHaveURL(/\/team$/);
        await waitForKovaHydration(page);
        await expect(
          page.getByRole("heading", { name: "KovaGPT Business", level: 1 }),
        ).toBeVisible();
        await openReviewedPage(page, "/pricing");
        for (const [name, key] of [
          ["Plus", "plus_monthly"],
          ["Pro", "pro_monthly"],
        ] as const) {
          await activate(main.getByRole("button", { name: "Upgrade to " + name, exact: true }));
          await expect(page).toHaveURL(new RegExp("/subscribe\\?plan=" + key + "$"));
          await expect(page.getByRole("heading", { name: "Opening checkout…" })).toBeVisible();
          await activate(page.getByRole("link", { name: "Back to plans", exact: true }));
          await expect(page).toHaveURL(/\/pricing$/);
          await waitForKovaHydration(page);
        }
        await activate(organizations);
        await activate(main.getByRole("button", { name: "Individual", exact: true }));
        await expect(cards).toHaveCount(3);
        await checkOverflow();
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("Page 014 download " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-014/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        await context.route("**/*", (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin === "http://127.0.0.1:4189" && request.method() === "GET")
            return route.continue();
          return route.abort();
        });
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/download");
        const main = page.locator("main.download-review");
        const capture = async (name: string) => {
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width + 1);
          await captureFullPage(page, { path: folder + "/" + name + ".png" });
        };
        const activate = (target: Locator) => (width === 390 ? target.tap() : target.click());
        const devices = main.locator("[data-platform]");
        const guide = main.locator(".download-guide");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("KovaGPT on your devices");
        await expect(devices).toHaveCount(4);
        await expect(main.getByRole("link", { name: "Open installed native app" })).toHaveAttribute(
          "href",
          "kovagpt://open",
        );
        await expect(main.getByRole("button", { name: "Install KovaGPT" })).toHaveCount(0);
        await activate(main.getByRole("link", { name: "Installation instructions" }));
        await expect.poll(() => new URL(page.url()).hash).toBe("#platforms");
        for (const [id, name] of [
          ["mac", "Mac"],
          ["windows", "Windows"],
          ["ios", "iPhone & iPad"],
          ["android", "Android"],
        ] as const) {
          const device = devices.and(main.locator('[data-platform="' + id + '"]'));
          if (width === 1440) {
            await device.hover();
            await page.screenshot({ path: folder + "/" + id + "-hover.png" });
          }
          await device.focus();
          await expect(device).toBeFocused();
          await page.screenshot({ path: folder + "/" + id + "-focus.png" });
          await device.press("Enter");
          await expect(device).toHaveAttribute("aria-pressed", "true");
          await expect(devices.and(main.locator('[aria-pressed="true"]'))).toHaveCount(1);
          await expect(device).toHaveCSS(
            "background-color",
            theme === "light" ? "rgb(212, 212, 212)" : "rgb(244, 244, 244)",
          );
          await expect(guide.getByRole("heading", { level: 2 })).toHaveText("Install on " + name);
          await expect(guide.locator(".download-step")).toHaveCount(3);
          await activate(device);
          await capture(id);
          await guide.scrollIntoViewIfNeeded();
          await page.screenshot({ path: folder + "/" + id + "-guide.png" });
        }
        const faq = main.locator(".download-faq details");
        await expect(faq).toHaveCount(4);
        for (let mask = 0; mask < 16; mask++) {
          for (let index = 0; index < 4; index++) {
            const item = faq.nth(index);
            const open = (mask & (1 << index)) !== 0;
            if (((await item.getAttribute("open")) !== null) !== open) {
              await activate(item.locator("summary"));
            }
            if (open) await expect(item.locator("p")).toBeVisible();
            else await expect(item.locator("p")).toBeHidden();
          }
          await capture("faq-" + mask);
        }
        // Synthetic browser prompt events exercise the real install store without
        // opening the OS installer, creating an installed app or invoking a provider.
        const installButton = main.getByRole("button", { name: "Install KovaGPT" });
        for (const outcome of ["accepted", "dismissed", "error"] as const) {
          await page.evaluate((result) => {
            const event = new Event("beforeinstallprompt", { cancelable: true });
            const prompt = () => {
              document.documentElement.dataset.reviewInstallPrompt = result;
              if (result === "error") return Promise.reject(new Error("controlled failure"));
              return new Promise<void>((resolve) =>
                window.addEventListener("review-install-finish", () => resolve(), { once: true }),
              );
            };
            Object.defineProperties(event, {
              prompt: { value: prompt },
              userChoice: { value: Promise.resolve({ outcome: result }) },
            });
            window.dispatchEvent(event);
          }, outcome);
          await expect(installButton).toBeVisible();
          await capture("install-" + outcome + "-available");
          await activate(installButton);
          await expect(installButton).toHaveCount(0);
          await expect(page.locator("html")).toHaveAttribute("data-review-install-prompt", outcome);
          if (outcome === "error") {
            await expect(main.getByRole("status")).toHaveText(
              "Use your browser’s install command to install KovaGPT.",
            );
          } else {
            await capture("install-" + outcome + "-pending");
            await page.evaluate(() => window.dispatchEvent(new Event("review-install-finish")));
            if (outcome === "accepted") {
              await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
            }
          }
          await capture("install-" + outcome + "-complete");
        }
        if (width === 390) {
          const toggle = page.getByRole("button", { name: "Open navigation" });
          await activate(toggle);
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await page.screenshot({ path: folder + "/mobile-navigation.png" });
          await page.keyboard.press("Escape");
          await expect(toggle).toBeFocused();
        }
        await assertPublicFooter(page);
        await activate(main.getByRole("link", { name: "Visit the Help Center" }));
        await expect(page).toHaveURL(/\/help$/);
        await waitForKovaHydration(page);
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      } finally {
        await context.close();
      }
    });
  }
}

async function assertStarterPromptSelector(categories: Locator) {
  await expect(categories).toHaveCSS("border-width", "0px");
  await expect(categories).toHaveCSS("padding", "4px");
  await expect(categories).toHaveCSS("box-shadow", "none");
  await expect(categories.getByRole("button")).toHaveCount(5);
  await expect(categories.locator('[aria-pressed="true"]')).toHaveCount(1);
  const layout = await categories.evaluate((node) => {
    const group = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const buttons = Array.from(node.querySelectorAll("button"));
    return {
      group: { left: group.left, right: group.right, top: group.top, bottom: group.bottom },
      background: style.backgroundColor,
      viewportWidth: window.innerWidth,
      buttons: buttons.map((button) => {
        const box = button.getBoundingClientRect();
        const computed = getComputedStyle(button);
        const text = document.createRange();
        text.selectNodeContents(button);
        const content = text.getBoundingClientRect();
        return {
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          height: box.height,
          textLeft: content.left,
          textRight: content.right,
          background: computed.backgroundColor,
          border: computed.borderTopWidth,
          radius: computed.borderTopLeftRadius,
          pressed: button.getAttribute("aria-pressed") === "true",
        };
      }),
    };
  });
  expect(layout.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(layout.group.left).toBeGreaterThanOrEqual(0);
  expect(layout.group.right).toBeLessThanOrEqual(layout.viewportWidth + 1);
  for (const button of layout.buttons) {
    expect(button.left).toBeGreaterThanOrEqual(layout.group.left + 3);
    expect(button.right).toBeLessThanOrEqual(layout.group.right - 3);
    expect(button.top).toBeGreaterThanOrEqual(layout.group.top + 3);
    expect(button.bottom).toBeLessThanOrEqual(layout.group.bottom - 3);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.textLeft).toBeGreaterThanOrEqual(button.left);
    expect(button.textRight).toBeLessThanOrEqual(button.right);
    expect(button.border).toBe("0px");
    expect(button.radius).toBe("999px");
    if (button.pressed) {
      expect(button.background).not.toBe("rgba(0, 0, 0, 0)");
      expect(button.background).not.toBe(layout.background);
    }
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("Page 015 getting started " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-015/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
        permissions: ["clipboard-read", "clipboard-write"],
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/getting-started");
        const main = page.locator("main.getting-started-review");
        const activate = (target: Locator) => (width === 390 ? target.tap() : target.click());
        const capture = async (name: string, target?: Locator) => {
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth).toBeLessThanOrEqual(width + 1);
          if (target) {
            await target.screenshot({
              path: folder + "/" + name + ".png",
              style: sectionCaptureStyle,
            });
          } else {
            await captureFullPage(page, { path: folder + "/" + name + ".png" });
          }
        };
        const heading = main.getByRole("heading", { level: 1 });
        await expect(heading).toHaveText("Get started with KovaGPT");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        const guide = main.locator("#guide");
        const steps = guide.getByRole("group", { name: "Onboarding steps" });
        const detail = guide.locator(".gs-detail");
        const prev = guide.getByRole("button", { name: "Previous step" });
        const next = guide.getByRole("button", { name: "Next step" });
        await expect(steps.getByRole("button")).toHaveCount(6);
        await expect(prev).toBeDisabled();
        await capture("default");
        await activate(main.getByRole("link", { name: "Explore the guide" }));
        await expect.poll(() => new URL(page.url()).hash).toBe("#guide");
        const stepDestinations = [
          ["Start a chat", "/"],
          ["Choose a mode", "/modes"],
          ["Save your work", "/login"],
          ["Create images", "/ai-image-generator"],
          ["Check your usage", "/pricing"],
          ["Get help", "/help"],
        ] as const;
        for (const [index, [name, destination]] of stepDestinations.entries()) {
          const control = steps.getByRole("button", { name, exact: true });
          if (width === 1440) {
            await control.hover();
            await capture("step-" + index + "-hover", guide);
          }
          await control.focus();
          await expect(control).toBeFocused();
          await capture("step-" + index + "-focus", guide);
          await control.press("Enter");
          await expect(control).toHaveAttribute("aria-pressed", "true");
          await expect(steps.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(control).toHaveCSS(
            "background-color",
            theme === "light" ? "rgb(212, 212, 212)" : "rgb(244, 244, 244)",
          );
          await expect(detail.getByRole("heading", { level: 2 })).toHaveText(name);
          await expect(detail.getByRole("link")).toHaveAttribute("href", destination);
          await expect(guide.locator("small")).toHaveText("Step " + (index + 1) + " of 6");
          await activate(control);
          await capture("step-" + index, guide);
        }
        await expect(next).toBeDisabled();
        for (let index = 4; index >= 0; index--) {
          await activate(prev);
          const title = detail.getByRole("heading", { level: 2 });
          await expect(title).toHaveText(stepDestinations[index][0]);
        }
        await expect(prev).toBeDisabled();
        for (let index = 1; index < 6; index++) {
          await activate(next);
          const title = detail.getByRole("heading", { level: 2 });
          await expect(title).toHaveText(stepDestinations[index][0]);
        }
        await expect(next).toBeDisabled();
        const prompts = main.locator("#prompts");
        const categories = prompts.getByRole("group", { name: "Starter prompt categories" });
        const destinations = [
          ["Writing", "/ai-writer"],
          ["Learning", "/study-assistant"],
          ["Coding", "/code-helper"],
          ["Research", "/research-assistant"],
          ["Images", "/"],
        ] as const;
        const status = prompts.getByRole("status");
        await assertStarterPromptSelector(categories);
        for (const [index, [name, destination]] of destinations.entries()) {
          const category = categories.getByRole("button", { name, exact: true });
          if (width === 1440) {
            await category.hover();
            await capture("prompt-" + index + "-hover", prompts);
          }
          await category.focus();
          await expect(category).toBeFocused();
          await capture("prompt-" + index + "-focus", prompts);
          await category.press("Enter");
          await activate(category);
          await expect(category).toHaveAttribute("aria-pressed", "true");
          await expect(categories.locator('[aria-pressed="true"]')).toHaveCount(1);
          const promptLink = prompts.getByRole("heading", { level: 3 }).getByRole("link");
          await expect(promptLink).toHaveAttribute("href", destination);
          await expect(status).toBeEmpty();
          await assertStarterPromptSelector(categories);
          await capture("prompt-" + index, prompts);
          await capture("prompt-" + index + "-full");
          const promptText = await prompts.locator("blockquote").innerText();
          await activate(prompts.getByRole("button", { name: "Copy prompt" }));
          await expect(status).toHaveText("Copied to clipboard");
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(promptText);
          await capture("copy-" + index + "-success", prompts);
        }
        await page.evaluate(() => {
          Object.defineProperty(navigator.clipboard, "writeText", {
            configurable: true,
            value: () => Promise.reject(new Error("controlled clipboard failure")),
          });
        });
        await activate(categories.getByRole("button", { name: "Writing", exact: true }));
        await activate(prompts.getByRole("button", { name: "Copy prompt" }));
        await expect(status).toHaveText("Could not copy. Select the prompt manually.");
        await expect(prompts.getByRole("button", { name: "Try again" })).toBeVisible();
        await capture("copy-error-controlled", prompts);
        await page.reload();
        await waitForKovaHydration(page);
        await expect(status).toBeEmpty();
        if (width === 390) {
          const toggle = page.getByRole("button", { name: "Open navigation" });
          await activate(toggle);
          const navigation = page.getByRole("navigation", { name: "Mobile public navigation" });
          await expect(navigation).toBeVisible();
          await page.screenshot({ path: folder + "/mobile-navigation.png" });
          await page.keyboard.press("Escape");
          await expect(toggle).toBeFocused();
        }
        await assertPublicFooter(page);
        for (const [name, destination] of [
          ["Help Center", "/help"],
          ["Contact support", "/contact-support"],
        ] as const) {
          await openReviewedPage(page, "/getting-started");
          await activate(main.locator(".gs-support").getByRole("link", { name, exact: true }));
          await expect(page).toHaveURL(new RegExp(destination + "$"));
          await waitForKovaHydration(page);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
          await capture("destination-" + destination.slice(1));
        }
        await writeFile(
          folder + "/manifest.json",
          JSON.stringify(
            {
              theme,
              width,
              height,
              route: "/getting-started",
              clipboardSuccess: "actual-browser-clipboard",
              clipboardError: "controlled-browser-failure",
            },
            null,
            2,
          ),
        );
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [320, 720],
    [768, 1024],
  ] as const) {
    test("Page 015 narrow prompt selector " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-015/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 320,
        isMobile: width === 320,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/getting-started");
        const categories = page.getByRole("group", { name: "Starter prompt categories" });
        await assertStarterPromptSelector(categories);
        await captureFullPage(page, { path: folder + "/default.png" });
        for (const name of ["Writing", "Learning", "Coding", "Research", "Images"]) {
          const control = categories.getByRole("button", { name, exact: true });
          await control.click();
          await expect(control).toHaveAttribute("aria-pressed", "true");
          await assertStarterPromptSelector(categories);
          await captureFullPage(page, { path: folder + "/" + name.toLowerCase() + ".png" });
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("shared edge-aligned public header " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(240_000);
      const folder = "artifacts/public-design/shared-header/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        for (const route of [
          "/contact-support",
          "/help",
          "/status",
          "/privacy",
          "/terms",
          "/refund",
          "/legal",
          "/about",
          "/overview",
          "/features",
          "/pricing",
          "/download",
          "/getting-started",
          "/use-cases",
          "/developers",
          "/security",
          "/ai-writer",
        ]) {
          await openReviewedPage(page, route);
          const header = page.locator(".kova-public-header");
          const nav = header.getByRole("navigation", { name: "Public navigation" });
          const brand = nav.locator("a").first();
          const logo = brand.locator("img[src='/kova-logo.png']");
          const wordmark = brand.getByText("KovaGPT", { exact: true });
          const launch = nav.locator(".kova-public-launch");
          await expect(logo).toBeVisible();
          await expect
            .poll(() => logo.evaluate((node) => (node as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(0);
          await expect(wordmark).toBeVisible();
          await expect(launch).toBeVisible();
          await expect(launch).toHaveAttribute("href", "/");
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          const brandBounds = (await brand.boundingBox())!;
          const logoBounds = (await logo.boundingBox())!;
          const wordmarkBounds = (await wordmark.boundingBox())!;
          const launchBounds = (await launch.boundingBox())!;
          expect(brandBounds.x).toBeCloseTo(width === 1440 ? 24 : 16, 0);
          expect(logoBounds.width).toBeCloseTo(24, 0);
          expect(logoBounds.height).toBeCloseTo(24, 0);
          expect(wordmarkBounds.x).toBeGreaterThan(logoBounds.x + logoBounds.width);
          if (width === 1440) {
            const desktop = nav.locator(".kova-public-desktop-links");
            await expect(desktop).toBeVisible();
            await expect(launch.locator(".kova-public-launch-desktop")).toBeVisible();
            const links = (await desktop.boundingBox())!;
            expect(width - launchBounds.x - launchBounds.width).toBeCloseTo(24, 0);
            expect(links.x + links.width / 2).toBeCloseTo(width / 2, 0);
            expect(brandBounds.x + brandBounds.width).toBeLessThanOrEqual(links.x);
            expect(links.x + links.width).toBeLessThanOrEqual(launchBounds.x);
          } else {
            const menu = nav.getByRole("button", { name: "Open navigation" });
            const menuBounds = (await menu.boundingBox())!;
            await expect(launch.locator(".kova-public-launch-phone")).toBeVisible();
            await expect(launch).toHaveCSS("height", "34px");
            await expect(launch).toHaveCSS("min-width", "112px");
            expect(brandBounds.x + brandBounds.width).toBeLessThanOrEqual(launchBounds.x);
            expect(launchBounds.x + launchBounds.width).toBeLessThanOrEqual(menuBounds.x + 1);
            expect(menuBounds.x - launchBounds.x - launchBounds.width).toBeLessThanOrEqual(16);
            expect(width - menuBounds.x - menuBounds.width).toBeLessThanOrEqual(24);
          }
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth).toBeLessThanOrEqual(width + 1);
          await header.screenshot({ path: folder + "/" + route.slice(1) + ".png" });
        }
      } finally {
        await context.close();
      }
    });
  }
}

async function assertCenteredLearnHero(hero: Locator, width: number) {
  await expect(hero).toHaveCSS("text-align", "center");
  await expect(hero.locator("img, .hero-art")).toHaveCount(0);
  const bounds = (await hero.boundingBox())!;
  expect(Math.abs(bounds.x + bounds.width / 2 - width / 2)).toBeLessThanOrEqual(2);
}

async function assertLearnCategoryCounts(filters: Locator) {
  for (const [name, count] of [
    ["All", "18"],
    ["Work", "6"],
    ["Learning", "6"],
    ["Everyday", "6"],
  ] as const) {
    const button = filters.getByRole("button", { name, exact: true });
    await expect(button.locator(".filter-count")).toHaveText(count);
  }
}

function initialLearnCount(width: number) {
  return width >= 768 && width < 1024 ? 8 : 9;
}

async function assertLearnInitialMix(cards: Locator, width: number) {
  const count = initialLearnCount(width);
  const categories = await cards.locator(".card-category").allTextContents();
  expect(categories).toHaveLength(count);
  for (const group of ["Work", "Learning", "Everyday"]) {
    expect(categories.filter((name) => name === group)).toHaveLength(
      count === 8 && group === "Everyday" ? 2 : 3,
    );
  }
}

async function assertLearnArtwork(cards: Locator, count: number) {
  await expect(cards).toHaveCount(count);
  const art = cards.locator(".card-art img");
  await expect(art).toHaveCount(count);
  await expect
    .poll(() =>
      art.evaluateAll((nodes) =>
        nodes.every((node) => (node as HTMLImageElement).naturalWidth > 0),
      ),
    )
    .toBe(true);
  const geometry = await cards.evaluateAll((nodes) =>
    nodes.map((card) => {
      const image = card.querySelector<HTMLImageElement>(".card-art img")!;
      const cardBox = card.getBoundingClientRect();
      const artBox = image.getBoundingClientRect();
      const body = card.querySelector<HTMLElement>(".card-body")!;
      const bodyBox = body.getBoundingClientRect();
      const textFits = Array.from(body.querySelectorAll("h3,p")).every(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      );
      return {
        source: image.getAttribute("src"),
        border: getComputedStyle(card).borderTopWidth,
        fits: cardBox.left >= -1 && cardBox.right <= innerWidth + 1,
        artWidth: artBox.width,
        artHeight: artBox.height,
        separated: artBox.bottom <= bodyBox.top + 1 || artBox.right <= bodyBox.left + 1,
        textFits,
      };
    }),
  );
  expect(new Set(geometry.map((item) => item.source)).size).toBe(count);
  for (const item of geometry) {
    expect(item.source).toMatch(/^\/artwork\/learn-card-[a-z]+\.svg$/);
    expect(item.border).toBe("0px");
    expect(item.fits).toBe(true);
    expect(item.artWidth).toBeGreaterThan(80);
    expect(item.artHeight).toBeGreaterThan(80);
    expect(item.separated).toBe(true);
    expect(item.textFits).toBe(true);
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [320, 720],
  ] as const) {
    test("Page 016 Learn " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-016/" + theme + "-" + width;
      const initialCount = initialLearnCount(width);
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width < 768,
        permissions: ["clipboard-read", "clipboard-write"],
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/use-cases");
        const main = page.locator("main.learn-review");
        const activate = (target: Locator) => (width < 1024 ? target.tap() : target.click());
        const capture = async (name: string) => {
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth).toBeLessThanOrEqual(width + 1);
          await captureFullPage(page, { path: folder + "/" + name + ".png" });
        };
        const hero = main.locator(".hero");
        const title = hero.getByRole("heading", { level: 1 });
        await expect(title).toHaveText("Discover what you can do.");
        await assertCenteredLearnHero(hero, width);
        const cards = main.locator(".use-card");
        const filters = main.getByRole("group", { name: "Use case categories" });
        await assertLearnCategoryCounts(filters);
        await assertLearnArtwork(cards, initialCount);
        await assertLearnInitialMix(cards, width);
        await expect(main.locator(".count")).toHaveText(`Showing ${initialCount} of 18 use cases`);
        const directory = (await main.locator("#directory").boundingBox())!;
        const demo = (await main.locator(".demo").boundingBox())!;
        expect(directory.y + directory.height).toBeLessThan(demo.y);
        await capture("default");
        const showAll = main.getByRole("button", { name: "Show all", exact: true });
        await expect(showAll).toHaveAttribute("aria-expanded", "false");
        await showAll.focus();
        await showAll.press("Enter");
        await assertLearnArtwork(cards, 18);
        await expect(main.locator(".count")).toHaveText("18 use cases");
        const showLess = main.getByRole("button", { name: "Show less", exact: true });
        await expect(showLess).toHaveAttribute("aria-expanded", "true");
        await expect(showLess).toBeFocused();
        await capture("show-all");
        await activate(showLess);
        await assertLearnArtwork(cards, initialCount);
        await assertLearnInitialMix(cards, width);
        await capture("show-less");
        const tabs = main.getByRole("group", { name: "Example workflows" });
        const status = main.locator(".copy-status");
        for (const name of ["Writing", "Learning", "Coding", "Research", "Planning"]) {
          const tab = tabs.getByRole("button", { name, exact: true });
          await tab.focus();
          await expect(tab).toBeFocused();
          await tab.press("Enter");
          await activate(tab);
          await expect(tab).toHaveAttribute("aria-pressed", "true");
          await expect(tabs.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".approach li")).toHaveCount(3);
          await expect(status).toBeEmpty();
          await capture("example-" + name.toLowerCase());
          const prompt = await main.locator("#ex-prompt").innerText();
          await activate(main.getByRole("button", { name: "Copy prompt" }));
          await expect(status).toHaveText("Copied to clipboard");
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);
          await capture("copied-" + name.toLowerCase());
        }
        await page.evaluate(() => {
          Object.defineProperty(navigator.clipboard, "writeText", {
            configurable: true,
            value: () => Promise.reject(new Error("controlled clipboard failure")),
          });
        });
        await activate(tabs.getByRole("button", { name: "Writing", exact: true }));
        await activate(main.getByRole("button", { name: "Copy prompt" }));
        await expect(status).toHaveText("Could not copy. Select the prompt manually.");
        await capture("copy-error");
        await page.evaluate(() => Reflect.deleteProperty(navigator.clipboard, "writeText"));
        await activate(main.getByRole("button", { name: "Try again", exact: true }));
        await expect(status).toHaveText("Copied to clipboard");
        await capture("copy-retry");
        for (const [name, count] of [
          ["All", initialCount],
          ["Work", 6],
          ["Learning", 6],
          ["Everyday", 6],
        ] as const) {
          await activate(filters.getByRole("button", { name, exact: true }));
          await assertLearnArtwork(cards, count);
          if (name !== "All") {
            await expect(showAll).toHaveCount(0);
            await expect(main.locator(".count")).toHaveText("6 use cases");
            for (const label of await cards.locator(".card-category").all()) {
              await expect(label).toHaveText(name);
            }
          }
          await capture("filter-" + name.toLowerCase());
        }
        const search = main.getByRole("textbox", { name: "Search use cases" });
        await search.fill("coding");
        await expect(cards).toHaveCount(0);
        await expect(main.getByRole("heading", { name: "No matching use cases" })).toBeVisible();
        await capture("search-empty");
        await activate(main.getByRole("button", { name: "Reset filters" }));
        await assertLearnArtwork(cards, initialCount);
        await expect(showAll).toBeVisible();
        await expect(filters.getByRole("button", { name: "All", exact: true })).toBeFocused();
        await capture("search-reset");
        await search.fill("coding");
        await assertLearnArtwork(cards, 1);
        await expect(cards.first()).toHaveAttribute("href", "/code-helper");
        await capture("search-result");
        await activate(main.getByRole("button", { name: "Clear search" }));
        await expect(search).toBeFocused();
        await assertLearnArtwork(cards, initialCount);
        await capture("search-cleared");
        await activate(showAll);
        await assertLearnArtwork(cards, 18);
        await activate(filters.getByRole("button", { name: "Work", exact: true }));
        await assertLearnArtwork(cards, 6);
        await activate(filters.getByRole("button", { name: "All", exact: true }));
        await assertLearnArtwork(cards, initialCount);
        const footer = await assertPublicFooter(page);
        await footer.screenshot({
          path: folder + "/footer-default.png",
          style: sectionCaptureStyle,
        });
        const groups = footer.getByRole("button");
        for (const group of await groups.all()) {
          if (!(await group.isVisible())) continue;
          const name = (await group.innerText()).trim().toLowerCase().replaceAll(" ", "-");
          await activate(group);
          await expect(group).toHaveAttribute("aria-expanded", "true");
          await footer.screenshot({
            path: folder + "/footer-" + name + "-expanded.png",
            style: sectionCaptureStyle,
          });
          await activate(group);
          await expect(group).toHaveAttribute("aria-expanded", "false");
        }
        await activate(main.locator(".end").getByRole("link", { name: "Getting started" }));
        await expect(page).toHaveURL(/\/getting-started$/);
        await waitForKovaHydration(page);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await capture("destination-getting-started");
        await openReviewedPage(page, "/use-cases");
        await activate(main.getByRole("link", { name: "Explore use cases" }));
        await expect(page).toHaveURL(/#directory$/);
        await expect(main.locator("#directory")).toBeInViewport();
        await page.screenshot({ path: folder + "/hero-directory-anchor.png" });
        await openReviewedPage(page, "/use-cases");
        const header = page.locator(".kova-public-header");
        await header.screenshot({ path: folder + "/header-default.png" });
        const menu = header.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await activate(menu);
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await page.screenshot({ path: folder + "/header-menu-open.png" });
          await page.keyboard.press("Escape");
          await expect(menu).toBeFocused();
          await page.screenshot({ path: folder + "/header-menu-closed.png" });
        }
      } finally {
        await context.close();
      }
    });
  }
}

// Resize the live directory across both column breakpoints. Expansion and
// search state must survive, and the count must always match the visible cards.
test("Page 016 live responsive card limit", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4189",
    viewport: { width: 768, height: 1024 },
  });
  try {
    const page = await context.newPage();
    await openReviewedPage(page, "/use-cases");
    const main = page.locator("main.learn-review");
    const cards = main.locator(".use-card");
    const showAll = main.getByRole("button", { name: "Show all", exact: true });
    for (const width of [768, 1023, 1024, 767, 768]) {
      await page.setViewportSize({ width, height: 1024 });
      const count = initialLearnCount(width);
      await expect(cards).toHaveCount(count);
      await expect(main.locator(".count")).toHaveText(`Showing ${count} of 18 use cases`);
    }
    await showAll.click();
    await page.setViewportSize({ width: 1024, height: 1024 });
    await expect(cards).toHaveCount(18);
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(cards).toHaveCount(18);
    await main.getByRole("button", { name: "Show less", exact: true }).click();
    await expect(cards).toHaveCount(8);
    const search = main.getByRole("textbox", { name: "Search use cases" });
    await search.fill("coding");
    await page.setViewportSize({ width: 1024, height: 1024 });
    await expect(search).toHaveValue("coding");
    await expect(cards).toHaveCount(1);
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(cards).toHaveCount(1);
    await main.getByRole("button", { name: "Clear search", exact: true }).click();
    await expect(cards).toHaveCount(8);
  } finally {
    await context.close();
  }
});

const learnDestinations = [
  "/ai-writer",
  "/use-cases/students",
  "/use-cases/recipes-cooking",
  "/code-helper",
  "/use-cases/teachers",
  "/use-cases/travel-and-exploration",
  "/research-assistant",
  "/use-cases/university-educators",
  "/use-cases/fitness-wellness-and-health",
  "/use-cases/chat-with-presentations",
  "/use-cases/science-medicine",
  "/use-cases/money-and-finances",
  "/use-cases/chat-with-spreadsheets",
  "/study-assistant",
  "/use-cases/veterans",
  "/features/files",
  "/academy",
  "/ai-image-generator",
] as const;

// Assert the actual destination, not merely the requested URL or any heading.
// In particular the signed-out account landing page is not an article.
const learnDestinationTitles: Record<(typeof learnDestinations)[number], string> = {
  "/ai-writer": "Draft and revise writing with KovaGPT",
  "/use-cases/students": "KovaGPT for students",
  "/use-cases/recipes-cooking": "Recipes and cooking",
  "/code-helper": "AI Code Helper for Debugging and Drafting",
  "/use-cases/teachers": "KovaGPT for teachers",
  "/use-cases/travel-and-exploration": "Travel and exploration",
  "/research-assistant": "AI Research Assistant for Organizing Sources and Drafting Insights",
  "/use-cases/university-educators": "KovaGPT for university educators",
  "/use-cases/fitness-wellness-and-health": "Fitness, wellness, and health",
  "/use-cases/chat-with-presentations": "Work with presentations",
  "/use-cases/science-medicine": "Science and medicine",
  "/use-cases/money-and-finances": "Money and finances",
  "/use-cases/chat-with-spreadsheets": "Work with spreadsheets",
  "/study-assistant": "AI Study Assistant for Explanations and Practice",
  "/use-cases/veterans": "KovaGPT for veterans",
  "/features/files": "Work with files",
  "/academy": "KovaGPT Academy",
  "/ai-image-generator": "AI Image Generator: Text to Image",
};

// Local candidate navigation budget, not a production/network performance claim.
const LEARN_READY_BUDGET_MS = 10_000;

async function assertLearnDestination(page: Page, route: (typeof learnDestinations)[number]) {
  const main = page.locator("[data-public-shell] main#main-content");
  const title = main.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(learnDestinationTitles[route]);
  await expect(title).toBeVisible();
  await waitForKovaHydration(page);
  await expect(page.locator("[data-kova-account-entry], .kova-session-shell")).toHaveCount(0);
  await expect(page.locator(".kova-route-loading")).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const layout = await title.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return {
      fits: bounds.left >= -1 && bounds.right <= innerWidth + 1,
      wraps: node.scrollWidth <= node.clientWidth + 1,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      brokenImages: Array.from(document.images).filter(
        (image) => image.complete && image.naturalWidth === 0 && image.getClientRects().length,
      ).length,
    };
  });
  expect(layout, route).toEqual({ fits: true, wraps: true, overflow: false, brokenImages: 0 });
  return title;
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [320, 720],
  ] as const) {
    test("Page 016 linked article review " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(360_000);
      const folder = "artifacts/public-design/page-016/" + theme + "-" + width + "/destinations";
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width < 768,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        const main = page.getByRole("main");
        const activate = (target: Locator) => (width < 1024 ? target.tap() : target.click());
        const manifest: { route: string; title: string; readyMs: number; files: string[] }[] = [];
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        for (const [index, route] of learnDestinations.entries()) {
          await openReviewedPage(page, "/use-cases");
          await activate(main.getByRole("button", { name: "Show all", exact: true }));
          const cards = main.locator(".use-card");
          await expect(cards).toHaveCount(18);
          const links = await cards.evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute("href")),
          );
          expect(links).toEqual([...learnDestinations]);
          const started = Date.now();
          await activate(main.locator('.use-card[href="' + route + '"]'));
          await expect.poll(() => new URL(page.url()).pathname).toBe(route);
          const title = await assertLearnDestination(page, route);
          const readyMs = Date.now() - started;
          expect(readyMs, route).toBeLessThanOrEqual(LEARN_READY_BUDGET_MS);
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          const number = String(index + 1).padStart(2, "0");
          const slug = number + "-" + route.slice(1).replaceAll("/", "-");
          const evidence = {
            route,
            title: await title.innerText(),
            readyMs,
            files: [] as string[],
          };
          const capture = async (state: string) => {
            const file = slug + "-" + state + ".png";
            await captureFullPage(page, { path: folder + "/" + file });
            evidence.files.push(file);
          };
          await capture("default");
          for (const [detailIndex, detail] of (await main.locator("details").all()).entries()) {
            const summary = detail.locator(":scope > summary");
            if (!(await summary.isVisible())) continue;
            if ((await detail.getAttribute("open")) !== null) continue;
            await activate(summary);
            await expect(detail).toHaveAttribute("open", "");
            await capture("expanded-" + (detailIndex + 1));
            await activate(summary);
            await expect(detail).not.toHaveAttribute("open", "");
          }
          manifest.push(evidence);
          await writeFile(folder + "/manifest.json", JSON.stringify(manifest, null, 2));
        }
        // These five example links reuse the same destination pages. Verify each
        // link separately rather than inferring navigation from the directory.
        for (const [name, route] of [
          ["Writing", "/ai-writer"],
          ["Learning", "/study-assistant"],
          ["Coding", "/code-helper"],
          ["Research", "/research-assistant"],
          ["Planning", "/use-cases/travel-and-exploration"],
        ] as const) {
          await openReviewedPage(page, "/use-cases");
          await activate(
            main.getByRole("group", { name: "Example workflows" }).getByRole("button", {
              name,
              exact: true,
            }),
          );
          await activate(main.locator(".example-link"));
          await expect.poll(() => new URL(page.url()).pathname).toBe(route);
          await assertLearnDestination(page, route);
        }
        await expect(manifest).toHaveLength(18);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
}

// A new browser context per route avoids counting a warm application bundle
// as a cold visit. Use normal motion and a real signed-out candidate.
for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test("Page 016 cold article loading " + width, async ({ browser }) => {
    test.setTimeout(360_000);
    const folder = "artifacts/public-design/page-016/performance";
    await mkdir(folder, { recursive: true });
    const results: { route: string; readyMs: number }[] = [];
    for (const route of learnDestinations) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: "light",
        reducedMotion: "no-preference",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const started = Date.now();
        const response = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(response?.ok(), route).toBe(true);
        await assertLearnDestination(page, route);
        const readyMs = Date.now() - started;
        results.push({ route, readyMs });
        await writeFile(folder + "/cold-" + width + ".json", JSON.stringify(results, null, 2));
        expect(readyMs, route).toBeLessThanOrEqual(LEARN_READY_BUDGET_MS);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }
    expect(results).toHaveLength(18);
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
  ] as const) {
    test("Page 017 article archive " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(480_000);
      const folder = "artifacts/public-design/page-017/" + theme + "-" + width;
      await mkdir(folder + "/readers", { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/changelog");
        const archive = page.locator("main.editorial-archive");
        const cards = archive.locator(".editorial-card");
        const pages = archive.getByRole("navigation", { name: "Article pages" });
        const filters = archive.getByRole("group", { name: "Article categories" });
        const activate = (target: Locator) => (width < 1024 ? target.tap() : target.click());
        await expect(cards).toHaveCount(9);
        await expect(archive.getByRole("heading", { level: 1 })).toHaveText("What’s new");
        await expect(archive.getByRole("status")).toHaveText("100 articles");
        for (const model of ["argon", "neon", "xenon"]) {
          const cover = archive.locator('[data-cover-treatment="' + model + '"]');
          await expect(cover).toBeVisible();
          await expect(cover.locator(".editorial-model")).toHaveCSS("color", "rgb(255, 255, 255)");
        }
        const lock = archive.locator(".editorial-shackle");
        await expect(lock).toBeVisible();
        await expect(lock).toHaveCSS("animation-name", "none");
        const grid = archive.locator(".editorial-grid");
        const columns = await grid.evaluate((node) =>
          getComputedStyle(node).gridTemplateColumns.split(" "),
        );
        expect(columns).toHaveLength(width === 1440 ? 3 : width === 768 ? 2 : 1);
        const seen = new Set<string>();
        const seenArt = new Set<string>();
        const seenCompositions = new Set<string>();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        for (let index = 1; index <= 12; index++) {
          await activate(pages.getByRole("button", { name: "Page " + index, exact: true }));
          const currentPage = pages.getByRole("button", { name: "Page " + index, exact: true });
          await expect(currentPage).toHaveAttribute("aria-current", "page");
          await expect(cards).toHaveCount(index === 12 ? 1 : 9);
          for (const card of await cards.all()) {
            const href = (await card.getAttribute("href"))!;
            expect(href).toMatch(/^\/changelog\/[a-z0-9-]+$/);
            expect(seen.has(href)).toBe(false);
            seen.add(href);
            const art = card.locator(".editorial-cover-art");
            await expect(art).toBeVisible();
            await expect(art.locator("g path")).toHaveCount(8);
            const artId = (await art.getAttribute("data-cover-art"))!;
            expect(artId).toMatch(/^\d+$/);
            expect(seenArt.has(artId)).toBe(false);
            seenArt.add(artId);
            const pattern = await art.getAttribute("data-cover-pattern");
            const transform = await art.locator("g").first().getAttribute("transform");
            const composition = pattern + ":" + transform;
            expect(seenCompositions.has(composition)).toBe(false);
            seenCompositions.add(composition);
          }
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth).toBeLessThanOrEqual(width + 1);
          await captureFullPage(page, { path: folder + "/archive-" + index + ".png" });
          const count = await cards.count();
          for (let cardIndex = 0; cardIndex < count; cardIndex++) {
            const card = cards.nth(cardIndex);
            const href = (await card.getAttribute("href"))!;
            const title = await card.locator("h2").innerText();
            const artId = (await card
              .locator(".editorial-cover-art")
              .getAttribute("data-cover-art"))!;
            if (index === 1 && cardIndex === 0) {
              await card.focus();
              await expect(card).toBeFocused();
              await card.press("Enter");
            } else {
              await activate(card);
            }
            await expect.poll(() => new URL(page.url()).pathname).toBe(href);
            const reader = archive.locator(".editorial-reader");
            await expect(reader.getByRole("heading", { level: 1 })).toHaveText(title);
            await expect(reader.locator(".editorial-cover-art")).toHaveAttribute(
              "data-cover-art",
              artId,
            );
            await expect(reader.locator(".editorial-meta")).toContainText("Unpublished draft");
            await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
              "content",
              "noindex, nofollow",
            );
            await expect(reader.locator(".editorial-body p").first()).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            const readerWidth = await page.evaluate(() => document.documentElement.scrollWidth);
            expect(readerWidth).toBeLessThanOrEqual(width + 1);
            const slug = href.split("/").pop()!;
            await captureFullPage(page, { path: folder + "/readers/" + slug + ".png" });
            if (index === 1 && cardIndex === 0) {
              await expect(reader.locator(".editorial-body p")).toHaveCount(3);
              await captureFullPage(page, { path: folder + "/reader.png" });
            }
            await activate(reader.getByRole("link", { name: "Back to what’s new" }));
            await expect(cards).toHaveCount(count);
            await expect(currentPage).toHaveAttribute("aria-current", "page");
          }
        }
        expect(seen.size).toBe(100);
        expect(seenArt.size).toBe(100);
        expect(seenCompositions.size).toBe(100);
        await expect(pages.getByRole("button", { name: "Next page" })).toBeDisabled();
        for (const category of [
          "Company",
          "Product",
          "Models",
          "Privacy",
          "Security",
          "Design",
          "Engineering",
          "Research",
          "Learning",
          "Connections",
          "Safety",
          "Guides",
        ]) {
          const filter = filters.getByRole("button", { name: category, exact: true });
          await activate(filter);
          await expect(filter).toHaveAttribute("aria-pressed", "true");
          await expect(pages.getByRole("button", { name: "Page 1", exact: true })).toHaveAttribute(
            "aria-current",
            "page",
          );
          const count = Number.parseInt(await archive.getByRole("status").innerText(), 10);
          expect(count).toBeGreaterThan(0);
          for (let index = 1; index <= Math.ceil(count / 9); index++) {
            const currentPage = pages.getByRole("button", { name: "Page " + index, exact: true });
            await activate(currentPage);
            await expect(currentPage).toHaveAttribute("aria-current", "page");
            await expect(cards).toHaveCount(Math.min(9, count - (index - 1) * 9));
            for (const card of await cards.all()) {
              await expect(card.locator(".editorial-meta")).toContainText(category);
            }
            await captureFullPage(page, {
              path: folder + "/filter-" + category.toLowerCase() + "-" + index + ".png",
            });
          }
        }
        await activate(filters.getByRole("button", { name: "All", exact: true }));
        await expect(cards).toHaveCount(9);
        expect(errors).toEqual([]);
        await assertPublicFooter(page);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test("Page 018 searchable FAQ " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(120_000);
      const folder = "artifacts/public-design/page-018/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/resources/faq");
        const main = page.locator("main.kova-faq-main");
        const rows = main.locator(".kova-faq-row");
        const topics = main.getByRole("group", { name: "Question categories" });
        const search = main.getByRole("searchbox", { name: "Search frequently asked questions" });
        const expand = main.getByRole("button", { name: "Expand all" });
        const collapse = main.getByRole("button", { name: "Collapse all" });
        const count = main.getByRole("status");
        const activate = (target: Locator) => (width === 390 ? target.tap() : target.click());
        const capture = async (name: string) => {
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth).toBeLessThanOrEqual(width + 1);
          await captureFullPage(page, { path: folder + "/" + name + ".png" });
        };
        await expect(rows).toHaveCount(23);
        await expect(count).toHaveText("23 questions");
        await expect(collapse).toBeDisabled();
        await expect(topics.locator('[aria-pressed="true"]')).toHaveCSS("border-radius", "999px");
        await capture("collapsed");
        for (const row of await rows.all()) {
          const summary = row.locator("summary");
          const answer = row.locator(".kova-faq-answer");
          await summary.focus();
          await summary.press("Enter");
          await expect(answer).toBeVisible();
          await expect(answer.getByRole("link")).toHaveAttribute("href", /^\//);
          await activate(summary);
          await expect(answer).toBeHidden();
        }
        await activate(rows.first().locator("summary"));
        await expect(rows.first().locator(".kova-faq-answer")).toBeVisible();
        await capture("expanded");
        await activate(expand);
        await expect(main.locator("details[open]")).toHaveCount(23);
        await expect(expand).toBeDisabled();
        await capture("all-expanded");
        await activate(collapse);
        await expect(main.locator("details[open]")).toHaveCount(0);
        for (const [index, expected] of [23, 5, 5, 5, 4, 4].entries()) {
          await activate(topics.getByRole("button").nth(index));
          await expect(rows).toHaveCount(expected);
          await expect(topics.locator('[aria-pressed="true"]')).toHaveCount(1);
          await capture("category-" + index);
        }
        await activate(topics.getByRole("button").first());
        await search.fill("multi-factor authentication");
        await expect(rows).toHaveCount(1);
        await expect(count).toHaveText("1 question");
        await capture("search");
        await search.fill("no-such-question-123");
        await expect(rows).toHaveCount(0);
        await expect(expand).toBeDisabled();
        await expect(collapse).toBeDisabled();
        await capture("empty");
        await activate(main.getByRole("button", { name: "Clear filters" }));
        await expect(search).toHaveValue("");
        await expect(search).toBeFocused();
        await expect(rows).toHaveCount(23);
        await search.fill("cancel");
        await activate(main.getByRole("button", { name: "Clear search" }));
        await expect(rows).toHaveCount(23);
        await expect(search).toBeFocused();
        await assertPublicFooter(page);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [320, 720],
  ] as const) {
    test("Page 019 country directory " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-019/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width < 768,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/resources/supported-countries");
        const main = page.locator("main.countries-main");
        const search = main.getByRole("searchbox", { name: "Search countries and regions" });
        const choices = main.locator(".country-option");
        const activate = (target: Locator) => (width < 1024 ? target.tap() : target.click());
        const assertBorderless = async (choice: Locator) => {
          await expect(choice).toHaveAttribute("aria-pressed", "true");
          await expect(choice).toHaveCSS("border-radius", "999px");
          await expect(choice).toHaveCSS("border-top-width", "0px");
          await expect(choice).toHaveCSS("outline-style", "none");
          await expect(choice).toHaveCSS("box-shadow", "none");
          await expect(choice).toHaveCSS(
            "background-color",
            theme === "dark" ? "rgb(244, 244, 244)" : "rgb(212, 212, 212)",
          );
          await expect(main.locator('.country-option[aria-pressed="true"]')).toHaveCount(1);
        };
        await expect(choices).toHaveCount(249);
        await expect(main.getByRole("status")).toHaveText("249 results");
        await captureFullPage(page, { path: folder + "/default.png" });
        await search.fill("USA");
        await search.press("ArrowDown");
        await expect(choices.first()).toBeFocused();
        await choices.first().press("Enter");
        await expect(main.locator(".countries-result h2")).toHaveText("United States");
        await expect(main.locator(".countries-result")).toContainText("not yet been confirmed");
        await assertBorderless(choices.first());
        await expect(choices.first()).toBeFocused();
        await expect(choices.first().locator("span").first()).toHaveCSS(
          "text-decoration-line",
          "underline",
        );
        await captureFullPage(page, { path: folder + "/selected-keyboard.png" });

        await search.fill("Canada");
        await expect(choices.first()).toContainText("Canada");
        await activate(choices.first());
        await expect(main.locator(".countries-result h2")).toHaveText("Canada");
        await assertBorderless(choices.first());
        await search.fill("USA");
        await activate(choices.first());
        await expect(main.locator(".countries-result h2")).toHaveText("United States");
        await assertBorderless(choices.first());
        await captureFullPage(page, { path: folder + "/selected.png" });
        await search.fill("no-such-country-123");
        await expect(main.getByRole("heading", { name: "No matching countries" })).toBeVisible();
        await captureFullPage(page, { path: folder + "/empty.png" });
        await search.press("Escape");
        await expect(choices).toHaveCount(249);
        await expect(search).toBeFocused();
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(scrollWidth).toBeLessThanOrEqual(width + 1);
        await assertPublicFooter(page);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [320, 720],
  ] as const) {
    test("Page 020 website language directory " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(240_000);
      const folder = "artifacts/public-design/page-020/" + theme + "-" + width;
      await mkdir(folder + "/destinations", { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width < 768,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/resources/supported-languages");
        const main = page.locator("main.lang-main");
        const search = main.getByRole("searchbox", { name: "Search languages" });
        const choices = main.locator(".lang-option");
        const localized = main.locator("#lang-localized");
        const activate = (target: Locator) => (width < 1024 ? target.tap() : target.click());
        const capture = async (name: string) => {
          await page.evaluate(() => document.fonts.ready);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width + 1);
          await captureFullPage(page, { path: folder + "/" + name + ".png" });
        };
        const assertFont = async (target: Locator, code: string) => {
          const family = code === "ja" ? "Kova Website Japanese" : "Kova Website Korean";
          const loaded = await target.evaluate(async (node, font) => {
            const text = node.textContent ?? "";
            const faces = await document.fonts.load('500 24px "' + font + '"', text);
            await document.fonts.ready;
            return {
              family: getComputedStyle(node).fontFamily,
              loaded: faces.some((face) => face.status === "loaded"),
            };
          }, family);
          expect(loaded.family).toContain(family);
          expect(loaded.loaded).toBe(true);
        };
        const assertBorderless = async (choice: Locator) => {
          await expect(choice).toHaveAttribute("aria-pressed", "true");
          await expect(choice).toHaveCSS("border-radius", "999px");
          await expect(choice).toHaveCSS("outline-style", "none");
          await expect(choice).toHaveCSS("box-shadow", "none");
          await expect(choice).toHaveCSS("border-top-width", "0px");
          await expect(main.locator('.lang-option[aria-pressed="true"]')).toHaveCount(1);
        };
        await expect(choices).toHaveCount(8);
        await expect(main.getByRole("status")).toHaveText("8 languages");
        const paths = ["/", "/es-ES", "/fr-FR", "/de-DE", "/pt-BR", "/ja-JP", "/ko-KR", "/ar"];
        const codes = ["en", "es", "fr", "de", "pt-BR", "ja", "ko", "ar"];
        for (const [index, code] of codes.entries()) {
          const choice = choices.nth(index);
          await activate(choice);
          await assertBorderless(choice);
          await expect(localized).toHaveAttribute("lang", code);
          await expect(localized).toHaveAttribute("dir", code === "ar" ? "rtl" : "ltr");
          await expect(localized.getByRole("link")).toHaveAttribute("href", paths[index]);
          if (code === "ja" || code === "ko") {
            await assertFont(choice.locator(".lang-native"), code);
            await assertFont(main.locator(".lang-art span"), code);
            await assertFont(localized.getByRole("heading"), code);
            await assertFont(localized.locator("p"), code);
            await assertFont(localized.getByRole("link"), code);
          }
          await capture(code);
          await search.focus();
          for (let step = 0; step <= index; step++) await page.keyboard.press("Tab");
          await expect(choice).toBeFocused();
          await choice.press("Enter");
          await assertBorderless(choice);
          await expect(choice.locator("span").first()).toHaveCSS(
            "text-decoration-line",
            "underline",
          );
          await capture(code + "-keyboard");
        }
        await search.fill("japanese");
        await expect(choices).toHaveCount(1);
        await capture("search");
        await search.press("ArrowDown");
        await expect(choices.first()).toBeFocused();
        await choices.first().press("Enter");
        await expect(localized).toHaveAttribute("lang", "ja");
        await search.fill("no-such-language-123");
        await expect(main.getByRole("heading", { name: "No matching languages" })).toBeVisible();
        await capture("empty");
        await activate(main.locator(".lang-empty button"));
        await expect(choices).toHaveCount(8);
        await search.fill("Español");
        await expect(choices).toHaveCount(1);
        await activate(main.getByRole("button", { name: "Clear search" }));
        await expect(choices).toHaveCount(8);
        await search.fill("no-such-language-123");
        await search.press("Escape");
        await expect(choices).toHaveCount(8);
        await expect(search).toBeFocused();
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(scrollWidth).toBeLessThanOrEqual(width + 1);
        await assertPublicFooter(page);
        await capture("cleared");
        for (const [index, code] of codes.entries()) {
          await openReviewedPage(page, "/resources/supported-languages");
          await activate(choices.nth(index));
          const link = localized.getByRole("link");
          await expect(link).toHaveAttribute("href", paths[index]);
          const title = await localized.getByRole("heading").innerText();
          await activate(link);
          await expect.poll(() => new URL(page.url()).pathname).toBe(paths[index]);
          await waitForKovaHydration(page);
          const destination = page.getByRole("main").getByRole("heading", { level: 1 });
          await expect(destination).toBeVisible();
          if (code !== "en") await expect(destination).toHaveText(title);
          if (code === "ja" || code === "ko") await assertFont(destination, code);
          await capture("destinations/" + code);
        }
        for (const href of ["/resources/faq", "/use-cases", "/contact-support"]) {
          await openReviewedPage(page, "/resources/supported-languages");
          await activate(main.locator('.lang-info a[href="' + href + '"]'));
          await expect.poll(() => new URL(page.url()).pathname).toBe(href);
          await waitForKovaHydration(page);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
          await capture("destinations/" + href.slice(1).replaceAll("/", "-"));
        }
      } finally {
        await context.close();
      }
    });
  }
}

const approvedPublicRoutes = [
  "/",
  "/contact-support",
  "/help",
  "/status",
  "/privacy",
  "/terms",
  "/refund",
  "/legal",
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
];

for (const theme of ["light", "dark"] as const) {
  test(
    "shared mobile branding remains stable with expanded footer " + theme,
    async ({ browser }) => {
      test.setTimeout(240_000);
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width: 390, height: 844 },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: true,
        isMobile: true,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        for (const route of approvedPublicRoutes) {
          await openReviewedPage(page, route);
          const footer = page.locator(".kova-public-footer");
          await assertSharedPublicBranding(page, footer);
          const header = page.locator(".kova-public-header, .public-website-header").first();
          const logo = header.locator('img[src="/kova-logo.png"]').first();
          const initialHeader = (await header.boundingBox())!;
          const initialLogo = (await logo.boundingBox())!;
          const toggle = footer.getByRole("button", { name: "Resources", exact: true });
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const expandedHeader = (await header.boundingBox())!;
          const expandedLogo = (await logo.boundingBox())!;
          expect(expandedHeader.height).toBeCloseTo(initialHeader.height, 0);
          expect(expandedHeader.width).toBeCloseTo(initialHeader.width, 0);
          expect(expandedLogo.height).toBeCloseTo(initialLogo.height, 0);
          expect(expandedLogo.width).toBeCloseTo(initialLogo.width, 0);
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          const collapsed = (await header.boundingBox())!;
          expect(collapsed.height).toBeCloseTo(initialHeader.height, 0);
        }
      } finally {
        await context.close();
      }
    },
  );

  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test("Page 021 contact directory " + theme + " " + width, async ({ browser }) => {
      const folder = "artifacts/public-design/page-021/" + theme + "-" + width;
      await mkdir(folder, { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width < 1024,
        isMobile: width === 390,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/contact");
        const main = page.locator("main.contact-directory");
        await expect(main.locator(".contact-card")).toHaveCount(4);
        const links = main.locator(".contact-link");
        const destinations = [
          "/contact-support",
          "/business/enterprise",
          "/company/press",
          "/security/vulnerability-reporting",
        ];
        for (const [index, href] of destinations.entries()) {
          await expect(links.nth(index)).toHaveAttribute("href", href);
        }
        await expect(main.locator('a[href="mailto:support@kovagpt.com"]')).toHaveCount(2);
        await expect(main.locator(".contact-resources a")).toHaveCount(3);
        const footer = await assertPublicFooter(page);
        const header = page.locator(".kova-public-header");
        await captureFullPage(page, { path: folder + "/full.png" });
        await header.screenshot({ path: folder + "/header.png" });
        await footer.screenshot({ path: folder + "/footer.png", style: sectionCaptureStyle });
        if (width === 390) {
          const toggle = footer.getByRole("button", { name: "Resources", exact: true });
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          await footer.screenshot({
            path: folder + "/footer-expanded.png",
            style: sectionCaptureStyle,
          });
        }
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(scrollWidth).toBeLessThanOrEqual(width + 1);
      } finally {
        await context.close();
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [320, 720],
  ] as const) {
    test("Page 022 academy article sequence " + theme + " " + width, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = "artifacts/public-design/page-022/" + theme + "-" + width;
      await mkdir(folder + "/articles", { recursive: true });
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:4189",
        viewport: { width, height },
        colorScheme: theme,
        reducedMotion: "no-preference",
        hasTouch: width < 1024,
        isMobile: width < 768,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
        await openReviewedPage(page, "/academy");
        const main = page.locator("main.academy-landing");
        const sequence = main.locator(".academy-sequence");
        const panel = main.locator(".academy-panel");
        const rail = main.locator(".academy-rail");
        const links = rail.locator("[data-academy-article]");
        const next = main.getByRole("button", { name: "Next articles" });
        const previous = main.getByRole("button", { name: "Previous articles" });
        const footer = await assertPublicFooter(page);
        const allLinks = main.locator("[data-academy-article]");
        const more = main.getByRole("button", { name: "View more" });
        await expect(links).toHaveCount(15);
        await expect(allLinks).toHaveCount(15);
        await expect(more).toHaveAttribute("aria-expanded", "false");
        await more.click();
        await expect(allLinks).toHaveCount(37);
        await expect(main.locator(".academy-more-grid [data-academy-article]")).toHaveCount(22);
        await expect(allLinks.locator(".editorial-cover-art")).toHaveCount(0);
        const backgrounds = await allLinks
          .locator(".academy-cover")
          .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundImage));
        expect(backgrounds.every((background) => background.startsWith("url("))).toBe(true);
        expect(new Set(backgrounds).size).toBe(37);
        const coverSizes = await allLinks.locator(".academy-cover").evaluateAll((nodes) =>
          nodes.map((node) => {
            const { width, height } = node.getBoundingClientRect();
            return { width, height };
          }),
        );
        expect(coverSizes).toHaveLength(37);
        for (const size of coverSizes) {
          expect(size.width).toBeGreaterThan(0);
          expect(Math.abs(size.width - size.height)).toBeLessThanOrEqual(1);
        }
        await page.screenshot({ path: folder + "/expanded.png", fullPage: true });
        await main.getByRole("button", { name: "View fewer" }).click();
        await expect(allLinks).toHaveCount(15);
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(previous).toBeDisabled();
        await expect(next).toBeEnabled();
        const scrollLeft = () => rail.evaluate((node) => node.scrollLeft);
        const maxLeft = await rail.evaluate((node) => node.scrollWidth - node.clientWidth);
        expect(maxLeft).toBeGreaterThan(0);
        const pinned = width >= 768;
        await expect(sequence).toHaveAttribute("data-pinned", String(pinned));
        // The initial viewport must contain the first guide's actual cover and title.
        await expect(links.first().locator(".academy-cover")).toBeInViewport({ ratio: 0.95 });
        await expect(links.first().getByRole("heading")).toBeInViewport({ ratio: 0.95 });
        const controls = await main.locator(".academy-controls").boundingBox();
        expect(controls).not.toBeNull();
        expect(width - (controls!.x + controls!.width)).toBeLessThanOrEqual(25);
        await page.screenshot({ path: folder + "/intro.png" });
        const start = await sequence.evaluate((node) => {
          const header = document.querySelector(".kova-public-header")!;
          return (
            window.scrollY +
            node.getBoundingClientRect().top -
            header.getBoundingClientRect().height
          );
        });
        const scrollTo = async (offset: number) => {
          if (pinned) {
            await page.evaluate((top) => window.scrollTo(0, top), Math.ceil(start + offset / 2));
          } else {
            await rail.evaluate((node, left) => {
              node.scrollLeft = left;
            }, offset);
          }
          await expect.poll(scrollLeft).toBeGreaterThanOrEqual(Math.max(0, offset - 3));
        };
        await scrollTo(0);
        await expect.poll(scrollLeft).toBeLessThanOrEqual(3);
        await page.screenshot({ path: folder + "/first.png" });
        const initialTop = (await panel.boundingBox())!.y;
        const principles = main.locator(".academy-principles");
        const lowerTop = (await principles.boundingBox())!.y;
        const footerTop = (await footer.boundingBox())!.y;
        if (pinned) {
          await page.mouse.move(width / 2, height / 2);
          await page.mouse.wheel(0, 240);
          await expect.poll(scrollLeft).toBeGreaterThan(300);
          await expect
            .poll(async () => Math.abs((await panel.boundingBox())!.y - initialTop))
            .toBeLessThanOrEqual(2);
        }
        for (const [fraction, name] of [
          [0.25, "quarter"],
          [0.5, "middle"],
          [0.75, "three-quarter"],
        ] as const) {
          await scrollTo(maxLeft * fraction);
          if (pinned) {
            await expect
              .poll(async () => Math.abs((await principles.boundingBox())!.y - lowerTop))
              .toBeLessThanOrEqual(2);
            await expect
              .poll(async () => Math.abs((await footer.boundingBox())!.y - footerTop))
              .toBeLessThanOrEqual(2);
          }
          await page.screenshot({ path: folder + "/" + name + ".png" });
        }
        await scrollTo(maxLeft);
        await expect(next).toBeDisabled();
        await page.screenshot({ path: folder + "/last.png" });
        await page.mouse.wheel(0, 500);
        await expect.poll(async () => (await panel.boundingBox())!.y).toBeLessThan(initialTop - 50);
        await page.screenshot({ path: folder + "/after.png" });
        await scrollTo(0);
        await expect.poll(scrollLeft).toBeLessThanOrEqual(3);
        await next.click();
        await expect.poll(scrollLeft).toBeGreaterThan(10);
        await previous.click();
        await expect.poll(scrollLeft).toBeLessThanOrEqual(3);
        for (let index = 0; index < 37; index++) {
          if (index >= 15) await more.click();
          const link = allLinks.nth(index);
          const title = await link.getByRole("heading").innerText();
          const href = (await link.getAttribute("href"))!;
          const cover = link.locator(".academy-cover");
          const background = await cover.evaluate((node) => getComputedStyle(node).backgroundImage);
          await link.focus();
          await expect(link).toBeFocused();
          await link.screenshot({ path: folder + "/articles/" + index + ".png" });
          await link.press("Enter");
          await expect.poll(() => new URL(page.url()).pathname).toBe(href);
          await waitForKovaHydration(page);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(title);
          const readerCover = page.locator(".academy-reader-cover .academy-cover");
          await expect(readerCover.locator(".editorial-cover-art")).toHaveCount(0);
          await expect(readerCover).toHaveCSS("background-image", background);
          await captureFullPage(page, { path: folder + "/articles/" + index + "-reader.png" });
          await openReviewedPage(page, "/academy");
        }
        await main.getByRole("link", { name: "Skip articles" }).click();
        await expect(page.locator("#academy-principles")).toBeInViewport();
        await footer.screenshot({ path: folder + "/footer.png", style: sectionCaptureStyle });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(sequence).toHaveAttribute("data-pinned", "false");
        await openReviewedPage(page, "/academy");
        await captureFullPage(page, { path: folder + "/reduced-motion.png" });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
      } finally {
        await context.close();
      }
    });
  }
}
