import { expect, test } from "@playwright/test";

import {
  PUBLIC_BUSINESS_PATHS,
  PUBLIC_ECOSYSTEM_PATHS,
  PUBLIC_FORM_PATHS,
  PUBLIC_GLOBAL_AFFAIRS_PATHS,
  PUBLIC_POLICY_PATHS,
  PUBLIC_SITEMAP_ENTRIES,
} from "../../src/lib/seo-policy.mjs";
import { waitForKovaHydration } from "./hydration";

const allDetailRoutes = [
  "/features/plugins",
  "/features/study-mode",
  "/features/chat-with-pdfs",
  "/features/voice",
  "/features/voice-with-video",
  "/plans/free",
  "/plans/plus",
  "/plans/pro",
  "/plans/go",
  "/plans/k12-teachers",
  "/use-cases/chat-with-presentations",
  "/use-cases/chat-with-spreadsheets",
  "/use-cases/fitness-wellness-and-health",
  "/use-cases/money-and-finances",
  "/use-cases/recipes-cooking",
  "/use-cases/science-medicine",
  "/use-cases/students",
  "/use-cases/teachers",
  "/use-cases/travel-and-exploration",
  "/use-cases/university-educators",
  "/use-cases/veterans",
  "/business/ai-for-data-science-analytics",
  "/business/ai-for-engineering",
  "/business/ai-for-finance",
  "/business/ai-for-product-management",
  "/business/ai-for-sales-marketing",
  "/business/education",
  "/business/enterprise",
  "/apps/google-drive",
  "/apps/gmail",
  "/apps/google-calendar",
  "/apps/github",
  "/apps/canva",
  "/apps/powerpoint",
  "/apps/spotify",
  "/codex/enterprise",
  "/codex/pricing",
  "/students/2026",
  // Application-style writing and translation workspaces have dedicated specs;
  // this list only covers routes rendered with the public detail-page template.
  ...PUBLIC_SITEMAP_ENTRIES.map(({ path }) => path).filter((path) => path.startsWith("/academy/")),
  ...PUBLIC_POLICY_PATHS,
  ...PUBLIC_BUSINESS_PATHS,
  ...PUBLIC_ECOSYSTEM_PATHS,
  ...PUBLIC_FORM_PATHS,
  ...PUBLIC_GLOBAL_AFFAIRS_PATHS,
];

const responsiveRoutes = [
  "/features/plugins",
  "/plans/pro",
  "/use-cases/chat-with-spreadsheets",
  "/business/ai-for-engineering",
  "/apps/google-drive",
  "/academy/ai-fundamentals",
  "/academy/chatgpt-work/how-data-science-teams-use-codex",
  "/policies/privacy-policy/california-privacy-rights-reporting",
  "/business/solutions/finance/workflows",
  "/business/plugins/google-drive",
  "/business/partners/accenture",
  "/form/model-behavior-feedback",
  "/global-affairs/a-primer-on-the-eu-ai-act",
  "/global-affairs/the-washington-post-partners-with-openai",
] as const;

// Limit each parallel case even as the public catalog grows.
const detailGroupCount = Math.ceil(allDetailRoutes.length / 16);
const detailRouteGroups = Array.from({ length: detailGroupCount }, (_, groupIndex) =>
  allDetailRoutes.filter((_, routeIndex) => routeIndex % detailGroupCount === groupIndex),
);

test.describe.parallel("complete public detail content", () => {
  detailRouteGroups.forEach((routes, groupIndex) => {
    test(`detail group ${groupIndex + 1} has complete content and metadata`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-1440x900");
      test.setTimeout(180_000);

      for (const route of routes) {
        await test.step(route, async () => {
          const response = await page.goto(route, {
            waitUntil: "domcontentloaded",
            timeout: 15_000,
          });
          expect(response?.status(), route).toBe(200);
          await waitForKovaHydration(page);

          await expect(page.locator("main#main-content"), route).toHaveCount(1);
          await expect(page.getByRole("heading", { level: 1 }), route).toHaveCount(1);
          await expect(page.getByRole("navigation", { name: "Breadcrumb" }), route).toBeVisible();
          if (await page.locator("main.public-website-article").count()) {
            await expect(page.getByRole("complementary", { name: "On this page" })).toBeVisible();
            await expect(page.locator(".public-article-body section")).toHaveCount(2);
          } else {
            await expect(
              page.getByRole("region", { name: "Page highlights" }),
              route,
            ).toBeVisible();
            await expect(page.locator("main article"), route).toHaveCount(2);
          }
          const primaryAction = page.locator("[data-public-primary]");
          await expect(primaryAction, route).toHaveCount(1);
          if (route === "/plans/free") await expect(primaryAction).toHaveAttribute("href", "/");
          if (["/plans/plus", "/plans/pro", "/plans/go", "/plans/k12-teachers"].includes(route)) {
            await expect(primaryAction).toHaveAttribute("href", "/pricing");
          }
          const description = await page
            .locator('meta[name="description"]')
            .getAttribute("content");
          expect(description?.trim().length, `${route} description length`).toBeGreaterThanOrEqual(
            30,
          );
          await expect(page.locator('link[rel="canonical"]'), route).toHaveAttribute(
            "href",
            `https://kovagpt.com${route}`,
          );
          await expect(page.getByRole("contentinfo"), route).toBeVisible();
        });
      }
    });
  });
});

test("representative detail families remain responsive in light and dark modes", async ({
  page,
}, testInfo) => {
  const projects = new Set(["phone-390x844", "tablet-1024x768", "desktop-1440x900"]);
  test.skip(!projects.has(testInfo.project.name));
  test.setTimeout(300_000);

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const route of responsiveRoutes) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const viewport = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(viewport.scroll, `${route} ${colorScheme}`).toBeLessThanOrEqual(viewport.width + 1);

      const primary = page.locator("main a.min-h-11").first();
      const box = await primary.boundingBox();
      expect(box, `${route} ${colorScheme} primary action`).not.toBeNull();
      expect(box!.height, `${route} ${colorScheme} primary action`).toBeGreaterThanOrEqual(44);
    }
  }
});

test("Academy and research landings expose populated destinations", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1440x900");

  await page.goto("/academy", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(page.locator('[data-public-primary="true"]')).toHaveAttribute(
    "href",
    "/academy/ai-fundamentals",
  );
  const academyPaths = PUBLIC_SITEMAP_ENTRIES.map(({ path }) => path).filter((path) =>
    path.startsWith("/academy/"),
  );
  // The approved landing initially shows a 15-guide rail; remaining guides
  // are mounted only after the visitor expands the directory.
  const viewMore = page.getByRole("button", { name: "View more", exact: true });
  await expect(viewMore).toHaveAttribute("aria-expanded", "false");
  await viewMore.click();
  await expect(page.getByRole("button", { name: "View fewer", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  // Require every active guide plus the separately verified hero link. Compare
  // destinations, not an obsolete count that includes a retired product guide.
  await expect
    .poll(() =>
      page
        .locator('main a[href^="/academy/"]')
        .evaluateAll((links) => links.map((link) => link.getAttribute("href")).sort()),
    )
    .toEqual([...academyPaths, "/academy/ai-fundamentals"].sort());

  await page.goto("/economic-research-exchange", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const researchAction = page.locator('[data-public-primary="true"]');
  await expect(researchAction).toHaveAttribute("href", "/research-assistant");
  await researchAction.click();
  await expect(page).toHaveURL(/\/research-assistant$/u);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
