import { expect, test, type Browser, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { requiresAppAccount } from "../../src/lib/app-access-policy.mjs";
import { waitForKovaHydration } from "./hydration";
import { installAuthenticatedFixture } from "./authenticated-fixture";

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

async function openPage(
  browser: Browser,
  theme: "light" | "dark",
  width: number,
  height: number,
  deviceScaleFactor = 1,
) {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4189",
    viewport: { width, height },
    deviceScaleFactor,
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

async function settlePublicRoute(page: Page, route: string) {
  await waitForKovaHydration(page);
  if (route === "/") {
    // Hydration readiness can precede the lazy guest landing module.
    // Do not inspect the homepage startup surface as completed page evidence.
    await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("[data-kova-home-startup]")).toHaveCount(0);
  }
  await settle(page);
}

async function typographyReview(page: Page) {
  return page.evaluate(() => {
    const measure = (element: Element) => {
      const style = getComputedStyle(element);
      const fontSize = Number.parseFloat(style.fontSize);
      const tracking = Number.parseFloat(style.letterSpacing) || 0;
      return {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        letterSpacing: style.letterSpacing,
        letterSpacingEm: fontSize > 0 ? tracking / fontSize : 0,
        wordSpacing: style.wordSpacing,
        lineHeight: style.lineHeight,
        fontKerning: style.fontKerning,
        fontStretch: style.fontStretch,
      };
    };
    const visible = (element: Element) =>
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === "visible" &&
      !element.closest('[aria-hidden="true"], .sr-only, svg');
    const headings = Array.from(
      document.querySelectorAll<HTMLElement>("main :is(h1,h2,h3,h4,h5,h6)"),
    )
      .filter(visible)
      .map((element) => ({
        text: element.textContent?.trim().replace(/\s+/g, " ") ?? "",
        tag: element.tagName.toLowerCase(),
        sharedEditorial: element.matches(".public-about :is(h1, h2, h3)"),
        ...measure(element),
        horizontalOverflow: element.scrollWidth > element.clientWidth + 1,
      }));
    const styles = new Map<
      string,
      { sample: string; count: number; metrics: ReturnType<typeof measure> }
    >();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const element = node.parentElement;
      const sample = node.textContent?.trim().replace(/\s+/g, " ");
      if (!sample || !element || !visible(element)) continue;
      if (element.closest("script, style, noscript, svg")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if (!range.getClientRects().length) continue;
      const metrics = measure(element);
      const key = JSON.stringify(metrics);
      const existing = styles.get(key);
      if (existing) existing.count++;
      else styles.set(key, { sample: sample.slice(0, 160), count: 1, metrics });
    }
    return {
      fontStatus: document.fonts.status,
      fontFaces: Array.from(document.fonts, (face) => ({
        family: face.family,
        status: face.status,
      })),
      headings,
      textStyles: Array.from(styles.values()),
      // These are inspection candidates, not automatic claims that text is defective.
      reviewCandidates: headings.filter(
        (heading) =>
          heading.letterSpacingEm < -0.035 ||
          heading.fontKerning === "none" ||
          heading.horizontalOverflow,
      ),
    };
  });
}

async function inventory(page: Page, state: string) {
  const typography = await typographyReview(page);
  const result = await page.evaluate(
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
  return { ...result, typography };
}

async function capture(page: Page, folder: string, state: string, fullPage = false) {
  const position = await page.evaluate(() => ({ left: window.scrollX, top: window.scrollY }));
  if (fullPage) {
    // Full-page content states must never inherit a previous pointer hover.
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo({ left: 0, top: 0, behavior: "instant" }));
    await expect
      .poll(() => page.evaluate(() => window.scrollX === 0 && window.scrollY === 0))
      .toBe(true);
  }
  try {
    await page.screenshot({
      path: `${folder}/${state}.png`,
      fullPage,
      // Keep the whole-document overview manageable; native-scale detail captures
      // are separate so high-DPI pages cannot exceed browser image size limits.
      scale: fullPage ? "css" : "device",
      animations: "disabled",
    });
  } finally {
    if (fullPage) {
      await page.evaluate(
        (previous) => window.scrollTo({ ...previous, behavior: "instant" }),
        position,
      );
    }
  }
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
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await target.evaluate((node) => node.scrollIntoView({ block: "center", inline: "nearest" }));
      await target.hover();
      await capture(page, folder, `${prefix}-hover`);
      results.push({ index, label, state: "hover", screenshot: `${prefix}-hover.png` });
    }
    // Establish keyboard modality before focusing an individual control.
    // This is focus-state evidence, not a claim of complete tab-order verification.
    await page.mouse.move(0, 0);
    await page.keyboard.press("Tab");
    await target.focus();
    await expect(target).toBeFocused();
    await capture(page, folder, `${prefix}-focus`);
    results.push({ index, label, state: "focus", screenshot: `${prefix}-focus.png` });
  }
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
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
        const purpose = page.locator(".public-kovas .about-vision");
        const copy = purpose.locator(".about-editorial-copy");
        const examples = purpose.locator(".kovas-example-list");
        const cards = examples.locator(".kovas-example");
        await expect(cards).toHaveCount(3);
        await expect(cards.locator("h3")).toHaveText([
          "Writing reviewer",
          "Study partner",
          "Coding helper",
        ]);
        await expect(examples.locator("p, .kovas-art-caption")).toHaveCount(0);
        await expect(examples).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        const geometry = await purpose.evaluate((section) => {
          const copy = section.querySelector(".about-editorial-copy")!;
          const examples = section.querySelector(".kovas-example-list")!;
          const textBounds = copy.getBoundingClientRect();
          const cardBounds = examples.getBoundingClientRect();
          const rows = Array.from(examples.querySelectorAll(".kovas-example"), (card) =>
            card.getBoundingClientRect(),
          );
          return {
            textTop: textBounds.top,
            textBottom: textBounds.bottom,
            cardsTop: cardBounds.top,
            cardsBottom: cardBounds.bottom,
            rowWidths: rows.map((row) => row.width),
            rowHeights: rows.map((row) => row.height),
          };
        });
        if (width >= 768) {
          expect(Math.abs(geometry.cardsTop - geometry.textTop)).toBeLessThanOrEqual(1);
          expect(Math.abs(geometry.cardsBottom - geometry.textBottom)).toBeLessThanOrEqual(1);
        } else {
          expect(geometry.cardsTop).toBeGreaterThan(geometry.textBottom);
        }
        expect(
          Math.max(...geometry.rowWidths) - Math.min(...geometry.rowWidths),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.max(...geometry.rowHeights) - Math.min(...geometry.rowHeights),
        ).toBeLessThanOrEqual(1);
        await expect(copy).toBeVisible();
        await purpose.screenshot({ path: `${folder}/purpose-examples.png` });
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
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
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
        // Exercise every main CTA, including repeated launch links at the end.
        const mainLinks = page.locator(".public-kovas a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => ({
            label: link.textContent?.trim() ?? "",
            requested: link.getAttribute("href") ?? "",
          })),
        );
        expect(destinations.map(({ requested }) => requested)).toEqual([
          "/assistants",
          "/kovas",
          "/kovas",
          "/assistants",
          "/pricing",
          "/privacy",
          "/assistants",
          "/kovas",
        ]);
        for (const [index, { label, requested }] of destinations.entries()) {
          await page.goto("/gpts");
          await settle(page);
          const link = mainLinks.nth(index);
          await expect(link).toHaveAttribute("href", requested);
          await link.click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          const prefix = `handoff-${index + 1}-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, `${prefix}-initial`, true);
          states.push(await inventory(page, `${prefix}-initial`));
          await settle(page);
          // The existing app policy requires an account for both Kova workspaces.
          // Verify the genuine guest gate, not a fixture or a bypass.
          const gated = requiresAppAccount(requested);
          const main = page.locator("main#main-content");
          if (gated) {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
            await expect(
              page.getByRole("textbox", { name: "Email address", exact: true }),
            ).toBeVisible();
            await expect(
              page.getByRole("button", { name: "Continue with email", exact: true }),
            ).toBeEnabled();
            await expect(
              page.getByRole("region", { name: "Assistant directory", exact: true }),
            ).toHaveCount(0);
            await expect(
              page.getByRole("heading", { name: "Custom Kovas", exact: true }),
            ).toHaveCount(0);
          } else {
            await expect(page.locator("[data-kova-account-entry]")).toHaveCount(0);
            await expect(main.locator("h1")).toBeVisible();
            if (requested === "/pricing") {
              await expect(main.locator("[data-pricing-plan]")).toHaveCount(3);
            } else {
              await expect(main.locator("h1")).toHaveText("Privacy Policy");
            }
          }
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const state = `${prefix}-${gated ? "guest-gate" : "public-page"}-not-approved`;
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
          authenticatedDestinationReview: "not exercised; pending separate signed-in verification",
          status: captureStatus,
          states,
          interactions,
        };
        await writeFile(`${folder}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
        await context.close();
      }
    });

    for (const route of batchOne) {
      test(`Batch 1 discover destination controls ${route} ${theme} ${width}`, async ({
        browser,
      }) => {
        const slug = route === "/" ? "home" : route.slice(1).replaceAll("/", "-");
        const folder = `${root}/batch-1/${slug}/${theme}-${width}`;
        await mkdir(folder, { recursive: true });
        const { context, page } = await openPage(browser, theme, width, height);
        const states: Awaited<ReturnType<typeof inventory>>[] = [];
        try {
          await page.goto(route);
          await settlePublicRoute(page, route);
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

// Audit actual decoded source pixels rather than screenshot resolution or HTML
// width/height hints. Oversized images, cropped atlases, and CSS backgrounds
// remain separately visible in the inventory. No automatic visual approval.
async function imageQuality(page: Page, state: string) {
  const images = await page.evaluate(async () => {
    const dpr = devicePixelRatio;
    const root = document.querySelector("main") ?? document.body;
    const visible = (node: Element) => {
      const bounds = node.getBoundingClientRect();
      return (
        bounds.width > 0 && bounds.height > 0 && getComputedStyle(node).visibility !== "hidden"
      );
    };
    const rows = [];
    for (const node of document.querySelectorAll<HTMLImageElement>("img")) {
      if (!visible(node)) continue;
      try {
        await node.decode();
      } catch {
        // Preserve the failure in the manifest.
      }
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const url = node.currentSrc || node.src;
      const vector = /\.svg(?:[?#]|$)/i.test(url) || url.startsWith("data:image/svg+xml");
      let pixelWidth = node.naturalWidth;
      let pixelHeight = node.naturalHeight;
      if (!vector && url && new URL(url, location.href).origin === location.origin) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw Error("Image request failed");
          const bitmap = await createImageBitmap(await response.blob());
          pixelWidth = bitmap.width;
          pixelHeight = bitmap.height;
          bitmap.close();
        } catch {
          // Intrinsic fallback is explicitly labeled below.
        }
      }
      const requiredWidth = Math.ceil(rect.width * dpr);
      const requiredHeight = Math.ceil(rect.height * dpr);
      const widthRatio = pixelWidth / Math.max(1, requiredWidth);
      const heightRatio = pixelHeight / Math.max(1, requiredHeight);
      const ratio =
        style.objectFit === "contain" || style.objectFit === "scale-down"
          ? Math.max(widthRatio, heightRatio)
          : Math.min(widthRatio, heightRatio);
      rows.push({
        type: "img",
        url,
        alt: node.alt,
        loaded: node.complete && node.naturalWidth > 0,
        pixelWidth,
        pixelHeight,
        renderedWidth: Math.round(rect.width),
        renderedHeight: Math.round(rect.height),
        requiredWidth,
        requiredHeight,
        dpr,
        vector,
        objectFit: style.objectFit,
        scaleRatio: vector ? null : Number(ratio.toFixed(3)),
        quality: vector ? "vector-visual-review" : ratio >= 1 ? "density-pass" : "under-resolution",
        filter: style.filter,
        imageRendering: style.imageRendering,
      });
    }
    // Raster backgrounds can use cover, atlases, layers or repeated tiles.
    // Do not pretend a box width is the actual crop geometry: flag these for
    // native-resolution visual inspection instead.
    const backgrounds = Array.from(root.querySelectorAll<HTMLElement>("*"))
      .filter(visible)
      .flatMap((node) => {
        const style = getComputedStyle(node);
        if (!style.backgroundImage.includes("url(")) return [];
        const rect = node.getBoundingClientRect();
        return [
          {
            type: "css-background",
            image: style.backgroundImage,
            size: style.backgroundSize,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            dpr,
            quality: "manual-crop-review",
          },
        ];
      });
    return { rows, backgrounds };
  });
  return { state, ...images };
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, height, dpr] of [
    [1440, 900, 1],
    [1440, 900, 2],
    [820, 1180, 2],
    [390, 844, 3],
  ] as const) {
    for (const route of batchOne) {
      test(`Image quality Batch 1 ${route} ${theme} ${width} dpr${dpr}`, async ({ browser }) => {
        const slug = route === "/" ? "home" : route.slice(1).replaceAll("/", "-");
        const folder = `${root}/image-quality/${slug}/${theme}-${width}-dpr${dpr}`;
        await mkdir(folder, { recursive: true });
        const { context, page } = await openPage(browser, theme, width, height, dpr);
        const states: Awaited<ReturnType<typeof imageQuality>>[] = [];
        try {
          await page.goto(route);
          await settlePublicRoute(page, route);
          // Lazy image decoding is forced only for evidence collection, not in production.
          await page.locator("img").evaluateAll((nodes) => {
            for (const node of nodes) (node as HTMLImageElement).loading = "eager";
          });
          states.push(await imageQuality(page, "default"));
          await page.evaluate(() => window.scrollTo(0, 0));
          await capture(page, folder, "full-page", true);
          const visibleArtwork = page.locator("main img");
          for (let index = 0; index < (await visibleArtwork.count()); index++) {
            const artwork = visibleArtwork.nth(index);
            if (!(await artwork.isVisible())) continue;
            // Capture the cropped atlas container, not its overflowing source image.
            const isAtlas = await artwork.evaluate((node) =>
              Boolean(node.closest(".overview-artwork")),
            );
            const target = isAtlas ? artwork.locator("..") : artwork;
            await target.screenshot({
              path: `${folder}/image-${index + 1}-native.png`,
              animations: "disabled",
              scale: "device",
            });
          }
          // Include images revealed by actual native disclosure controls. Other
          // carousel, filter, account and dynamic states remain in the review queue.
          const details = page.locator("main details > summary");
          for (let index = 0; index < (await details.count()); index++) {
            const summary = details.nth(index);
            if (!(await summary.isVisible())) continue;
            const wasOpen = await summary.evaluate(
              (node) => (node.parentElement as HTMLDetailsElement).open,
            );
            if (!wasOpen) await summary.click();
            const state = `disclosure-${index + 1}`;
            const quality = await imageQuality(page, state);
            states.push(quality);
            if (quality.rows.some((row) => row.url && !row.url.endsWith("/kova-logo.png"))) {
              await capture(page, folder, state);
            }
            if (!wasOpen) await summary.click();
          }
        } finally {
          await writeFile(
            `${folder}/manifest.json`,
            JSON.stringify(
              {
                sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
                route,
                theme,
                width,
                height,
                dpr,
                review:
                  "Image density is not proof of artistic sharpness. Unseen states and manual findings remain pending.",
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 027 Thinking actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-027/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/reasoning");
        await settle(page);
        const main = page.locator("main.public-thinking");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Thinking");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const selector = main.getByRole("group", { name: "Response effort" });
        const composer = main.locator(".public-try-kova");
        const prompt = composer.getByRole("textbox");
        const send = composer.getByRole("button", { name: "Send prompt to KovaGPT" });
        await expect(selector.getByRole("button", { name: "Medium", exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await expect(send).toBeDisabled();
        await expect(composer.locator("h2, .public-try-brand")).toHaveCount(0);
        await expect(composer.locator(".public-try-chat-pane")).toHaveCSS(
          "background-color",
          "rgba(0, 0, 0, 0)",
        );
        await expect(main.locator(".thinking-plan-grid article p")).toHaveText([
          "Fast and quick thinking that best suits light, non-repetitive work.",
          "For regular users who want a broad variety of powerful models.",
          "For users who want to go above and beyond with the most advanced and powerful models Kova has to offer.",
        ]);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));

        const labels = ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"];
        await expect(selector.getByRole("button")).toHaveCount(labels.length);
        for (const [index, label] of labels.entries()) {
          const option = selector.getByRole("button", { name: label, exact: true });
          await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(main.locator(".thinking-selection h3")).toHaveText(label);
          await expect(composer.locator(".public-try-effort")).toHaveText(label);
          const state = `effort-${index + 1}-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }

        await selector.getByRole("button", { name: "Medium", exact: true }).click();
        await composer.getByRole("button", { name: "Insert example prompt" }).click();
        await expect(prompt).toHaveValue(/Compare two approaches/);
        await expect(send).toBeEnabled();
        await composer.screenshot({ path: `${folder}/example-prompt.png` });
        states.push(await inventory(page, "example-prompt"));
        await prompt.fill("Compare two approaches to a project.");
        await expect(send).toBeEnabled();
        await composer.screenshot({ path: `${folder}/edited-prompt.png` });
        states.push(await inventory(page, "edited-prompt"));
        // This is a guest context, not an authorized inference test.
        await send.click();
        await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
        await settle(page);
        const returnTo = new URL(page.url()).searchParams.get("return_to");
        expect(returnTo).toMatch(/^\/features\/reasoning\?public_launch=[0-9a-f-]+$/);
        expect(page.url()).not.toContain(
          encodeURIComponent("Compare two approaches to a project."),
        );
        await expect(
          page.getByRole("textbox", { name: "Email address", exact: true }),
        ).toBeVisible();
        const pending = await page.evaluate(() =>
          sessionStorage.getItem("kova-public-thinking-auth:v2:guest"),
        );
        expect(JSON.parse(pending ?? "{}").payload).toMatchObject({
          returnTo,
          launch: {
            prompt: "Compare two approaches to a project.",
            modeId: "thinking",
          },
        });
        await capture(page, folder, "guest-send-login-not-approved", true);
        states.push(await inventory(page, "guest-send-login-not-approved"));
        await page.goto("/features/reasoning");
        await settle(page);

        const summaries = main.locator(".thinking-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }

        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }

        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/modes",
          "/pricing",
          "/pricing",
          "/help/plans",
          "/",
          "/help",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/reasoning");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          await expect(page.locator("body")).toBeVisible();
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/reasoning",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              signedInInference: "not exercised",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

test("Page 027 signed-in Send and post-auth resume reach one actual chat request boundary", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  for (const guestFirst of [false, true]) {
    const { context, page } = await openPage(browser, "light", 1440, 900);
    const requests: Record<string, unknown>[] = [];
    try {
      if (!guestFirst) {
        await installAuthenticatedFixture(page, { tier: "free", preserveStorageOnReload: true });
      }
      await page.route("**/api/chat", async (route) => {
        requests.push(route.request().postDataJSON());
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'data: {"choices":[{"delta":{"content":"Thinking launch fixture response"}}]}\n\ndata: [DONE]\n\n',
        });
      });
      await page.route("**/api/title", (route) =>
        route.fulfill({ json: { title: "Thinking launch" } }),
      );
      await page.goto("/features/reasoning");
      await settle(page);
      const prompt = "Compare two ways to plan this project.";
      await page.locator(".public-thinking .public-try-composer textarea").fill(prompt);
      await page.getByRole("button", { name: "Send prompt to KovaGPT" }).click();
      if (guestFirst) {
        await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
        expect(requests).toHaveLength(0);
        const returnTo = new URL(page.url()).searchParams.get("return_to");
        expect(returnTo).toMatch(/^\/features\/reasoning\?public_launch=[0-9a-f-]+$/);
        // Fixture substitutes the completed authentication boundary, not the
        // real signup provider, credential verification or model response.
        await installAuthenticatedFixture(page, { tier: "free", preserveStorageOnReload: true });
        await page.goto(returnTo!);
      }
      await expect.poll(() => requests.length, { timeout: 30_000 }).toBe(1);
      expect(requests[0].mode).toBe("thinking");
      expect(requests[0].hostedModel).toBe("kova-argon-4.6");
      expect(JSON.stringify(requests[0])).toContain(prompt);
      await expect(
        page.getByText("Thinking launch fixture response", { exact: true }),
      ).toBeVisible();
      await page.reload();
      await settle(page);
      expect(requests).toHaveLength(1);
      expect(
        await page.evaluate(() => sessionStorage.getItem("kova-public-thinking-auth:v2:guest")),
      ).toBe(null);
    } finally {
      await context.close();
    }
  }
});

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 028 Create images actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-028/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.goto("/features/images");
        await settle(page);
        const main = page.locator("main.public-create-images");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Create images");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const header = page.locator(".kova-public-header");
        const wordmark = header.locator("nav:first-child > a:first-child span");
        await expect(wordmark).toHaveText("KovaGPT");
        await expect(wordmark).toHaveCSS("font-weight", "600");
        if (width >= 1024) {
          const links = header.locator(".kova-public-desktop-links > a");
          const pills = () =>
            links.evaluateAll((nodes) =>
              nodes.map((node) => getComputedStyle(node, "::before").backgroundColor),
            );
          const transparent = "rgba(0, 0, 0, 0)";
          const features = links.filter({ hasText: /^Features$/ });
          const about = links.filter({ hasText: /^About$/ });
          await expect(features).toHaveAttribute("data-current-section", "true");
          await expect(
            header.locator(".kova-public-desktop-links > a[data-current-section]"),
          ).toHaveCount(1);
          await page.mouse.move(0, 0);
          const activeColor = () =>
            features.evaluate((node) => getComputedStyle(node, "::before").backgroundColor);
          await expect.poll(activeColor).not.toBe(transparent);
          const selectedColor = await activeColor();
          const hrefs = await links.evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute("href")),
          );
          expect(hrefs).toContain("/features");
          expect(hrefs).toContain("/about");
          const resting = hrefs.map((href) => (href === "/features" ? selectedColor : transparent));
          await expect.poll(pills).toEqual(resting);
          await header.screenshot({ path: `${folder}/header-resting.png` });
          await features.hover();
          await expect.poll(pills).toEqual(resting);
          await header.screenshot({ path: `${folder}/header-features-hover.png` });
          await about.hover();
          const hovering = hrefs.map((href, index) =>
            href === "/about" ? selectedColor : resting[index],
          );
          await expect.poll(pills).toEqual(hovering);
          await page.mouse.move(0, 0);
          await expect.poll(pills).toEqual(resting);
        }
        const gallery = main.getByRole("group", { name: "Image style examples" });
        const options = gallery.getByRole("button");
        const labels = [
          "Cinematic",
          "3D illustration",
          "Watercolor",
          "Interior design",
          "Comic book",
        ];
        await expect(options).toHaveCount(labels.length);
        const raster = await gallery.locator("img").evaluateAll(async (images) => {
          return Promise.all(
            images.map(async (node) => {
              const image = node as HTMLImageElement;
              await image.decode();
              const bounds = image.getBoundingClientRect();
              return {
                width: bounds.width,
                height: bounds.height,
                sourceWidth: image.naturalWidth,
                sourceHeight: image.naturalHeight,
              };
            }),
          );
        });
        for (const image of raster) {
          const targetDpr = width === 390 ? 3 : 2;
          expect(image.sourceWidth + 1).toBeGreaterThanOrEqual(image.width * targetDpr);
          expect(image.sourceHeight + 1).toBeGreaterThanOrEqual(image.height * targetDpr);
        }
        await expect(main.locator(".create-images-plan-grid article h3")).toHaveText([
          "Free",
          "Plus",
          "Pro",
        ]);
        await expect(main.locator(".create-images-plan-grid article p")).toHaveText([
          "Limited image generation",
          "Expanded image generation",
          "Expanded image generation",
        ]);
        await expect(gallery.locator("img")).toHaveCount(5);
        await page.mouse.move(0, 0);
        const galleryGeometry = () =>
          gallery.locator("img").evaluateAll((images) =>
            images.map((image) => {
              const bounds = image.getBoundingClientRect();
              return { top: bounds.top + window.scrollY, width: bounds.width };
            }),
          );
        const highlighted = () =>
          gallery
            .locator("img")
            .evaluateAll((images) =>
              images.map((image) => getComputedStyle(image).boxShadow !== "none"),
            );
        const baseline = await galleryGeometry();
        expect(await highlighted()).toEqual(labels.map(() => false));
        if (width >= 1024) {
          const tops = baseline.map((image) => image.top);
          expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
        }
        await capture(page, folder, "default-full", true);
        await gallery.screenshot({ path: `${folder}/gallery-native.png` });
        if (width >= 1024) {
          for (const [index, label] of labels.entries()) {
            const option = gallery.getByRole("button", { name: label, exact: true });
            await option.hover();
            await expect.poll(highlighted).toEqual(labels.map((_, other) => other === index));
            const lifted = await galleryGeometry();
            for (const [otherIndex, original] of baseline.entries()) {
              const expectedTop = original.top - (otherIndex === index ? 32 : 0);
              expect(Math.abs(lifted[otherIndex].top - expectedTop)).toBeLessThanOrEqual(1);
              expect(Math.abs(lifted[otherIndex].width - original.width)).toBeLessThanOrEqual(1);
            }
            await gallery.screenshot({ path: `${folder}/gallery-hover-${index + 1}.png` });
            states.push(await inventory(page, `gallery-hover-${index + 1}`));
            await page.mouse.move(0, 0);
            await expect.poll(highlighted).toEqual(labels.map(() => false));
            const restored = await galleryGeometry();
            expect(restored).toEqual(baseline);
          }
        }
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const [index, label] of labels.entries()) {
          const option = gallery.getByRole("button", { name: label, exact: true });
          if (width < 1024) {
            await option.tap();
          } else {
            await option.click();
            await page.mouse.move(0, 0);
          }
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect.poll(highlighted).toEqual(labels.map(() => false));
          await expect(gallery.locator('[aria-pressed="true"]')).toHaveCount(1);
          const panel = main.locator(".create-images-prompt");
          await expect(panel.locator("h3")).toHaveText(label);
          const prompt = await panel.locator(".create-images-prompt-text").innerText();
          const state = `style-${index + 1}`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          await panel.getByRole("button", { name: "Copy prompt" }).click();
          await expect(panel.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);
          await panel.screenshot({ path: `${folder}/${state}-copied.png` });
          states.push(await inventory(page, `${state}-copied`));
        }
        await expect(main.locator(".create-images-shape small")).toHaveText([
          "1:1",
          "3:2",
          "2:3",
          "16:9",
          "9:16",
        ]);
        const shapes = main.locator(".create-images-shapes");
        const shapeGeometry = await shapes.evaluate((container) => ({
          center:
            container.getBoundingClientRect().left + container.getBoundingClientRect().width / 2,
          cards: Array.from(container.children).map((card) => {
            const bounds = card.getBoundingClientRect();
            return {
              top: bounds.top,
              left: bounds.left,
              right: bounds.right,
              width: bounds.width,
              height: bounds.height,
            };
          }),
        }));
        const { cards, center } = shapeGeometry;
        const widths = cards.map((card) => card.width);
        const heights = cards.map((card) => card.height);
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
        expect(Math.abs(cards[0].top - cards[2].top)).toBeLessThanOrEqual(1);
        expect(Math.abs(cards[3].top - cards[4].top)).toBeLessThanOrEqual(1);
        expect(Math.abs((cards[3].left + cards[4].right) / 2 - center)).toBeLessThanOrEqual(1);
        await main.locator(".about-structure").screenshot({ path: `${folder}/aspect-ratios.png` });
        const summaries = main.locator(".create-images-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          const mobileLinks = header.locator("#public-mobile-navigation a[data-current-section]");
          await expect(mobileLinks).toHaveCount(1);
          await expect(mobileLinks).toHaveText("Features");
          await expect
            .poll(() => mobileLinks.evaluate((node) => getComputedStyle(node).backgroundColor))
            .not.toBe("rgba(0, 0, 0, 0)");
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/images",
          "/pricing",
          "/images",
          "/library",
          "/pricing",
          "/help/plans",
          "/images",
          "/help/plans",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/images");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          const gated = requiresAppAccount(requested);
          if (gated) {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
            await expect(
              page.getByRole("textbox", { name: "Email address", exact: true }),
            ).toBeVisible();
          } else {
            await expect(page.locator("main#main-content h1")).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/images",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              generation: "not exercised; five illustrative existing image presets",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 029 Work with files actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-029/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/files");
        await settle(page);
        const main = page.locator("main.public-files-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Work with files");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Example file types" });
        const labels = ["Document", "Spreadsheet", "Presentation"];
        const filenames = ["project-brief.pdf", "weekly-budget.xlsx", "project-overview.pptx"];
        const titles = ["Community garden", "Weekly project budget", "A better community garden"];
        await expect(options.getByRole("button")).toHaveCount(3);
        await expect(main.locator(".files-example")).toHaveCSS(
          "background-color",
          "rgba(0, 0, 0, 0)",
        );
        await expect(main.locator(".files-example")).toHaveCSS("padding", "0px");
        await expect(options).toHaveCSS("border-radius", "999px");
        const segmentLayout = await options.evaluate((track) => {
          const bounds = track.getBoundingClientRect();
          return Array.from(track.querySelectorAll("button")).map((button) => {
            const rect = button.getBoundingClientRect();
            return {
              top: rect.top,
              width: rect.width,
              contained: rect.left >= bounds.left && rect.right <= bounds.right,
              fits: button.scrollWidth <= button.clientWidth + 1,
            };
          });
        });
        expect(segmentLayout.every((segment) => segment.contained && segment.fits)).toBe(true);
        expect(new Set(segmentLayout.map((segment) => segment.top)).size).toBe(1);
        const segmentWidths = segmentLayout.map((segment) => segment.width);
        expect(Math.max(...segmentWidths) - Math.min(...segmentWidths)).toBeLessThanOrEqual(1);
        await expect(main.locator(".files-format-name")).toHaveText([
          "PDF",
          "DOCX",
          "XLSX",
          "PPTX",
          "CSV",
          "TXT",
        ]);
        await expect(main.locator(".files-plan-grid article h3")).toHaveText([
          "Free",
          "Plus",
          "Pro",
        ]);
        await expect(main.locator(".files-plan-grid article p")).toHaveText([
          "Limited file uploads",
          "Expanded file uploads",
          "Expanded file uploads",
        ]);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));

        for (const [index, label] of labels.entries()) {
          const option = options.getByRole("button", { name: label, exact: true });
          await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".files-example-filename")).toHaveText(filenames[index]);
          await expect(main.locator(".files-preview-sheet h3")).toHaveText(titles[index]);
          await page.mouse.move(0, 0);
          for (const [otherIndex, otherLabel] of labels.entries()) {
            if (otherIndex !== index) {
              await expect(options.getByRole("button", { name: otherLabel })).toHaveCSS(
                "background-color",
                "rgba(0, 0, 0, 0)",
              );
            }
          }
          if (theme === "dark") {
            const background = await main
              .locator(".files-preview-sheet")
              .evaluate((node) => getComputedStyle(node).backgroundColor);
            const channels = background
              .match(/\d+(?:\.\d+)?/g)
              ?.slice(0, 3)
              .map(Number);
            expect(channels).toHaveLength(3);
            expect(Math.max(...(channels ?? [255]))).toBeLessThan(100);
          }
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width + 1);
          if (index === 1) {
            await expect(
              main.getByRole("table", { name: "Sample project expenses" }),
            ).toBeVisible();
            await expect(main.locator(".files-preview-budget tfoot td")).toHaveText("$190");
          }
          const state = `example-${index + 1}-${label.toLowerCase()}`;
          await capture(page, folder, state, true);
          await main
            .locator(".files-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".files-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/",
          "/files",
          "/projects",
          "/library",
          "/pricing",
          "/help/plans",
          "/",
          "/help/files",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/files");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          const gated = requiresAppAccount(requested);
          if (gated) {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
            await expect(
              page.getByRole("textbox", { name: "Email address", exact: true }),
            ).toBeVisible();
          } else {
            await expect(page.locator("main#main-content h1")).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/files",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              fileAnalysis: "not exercised; interactive illustrative sample content only",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 030 Projects actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-030/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/projects");
        await settle(page);
        const main = page.locator("main.public-projects-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Projects");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Project example views" });
        const labels = ["Chats", "Files", "Instructions"];
        await expect(options.getByRole("button")).toHaveCount(3);
        await expect(options).toHaveCSS("border-radius", "999px");
        await expect(options.getByRole("button", { name: "Chats", exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        const bounds = await options.evaluate((track) => {
          const container = track.getBoundingClientRect();
          return Array.from(track.querySelectorAll("button")).map((button) => {
            const rect = button.getBoundingClientRect();
            return {
              width: rect.width,
              top: rect.top,
              fits: rect.left >= container.left && rect.right <= container.right,
            };
          });
        });
        expect(bounds.every((button) => button.fits)).toBe(true);
        expect(new Set(bounds.map((button) => button.top)).size).toBe(1);
        const widths = bounds.map((button) => button.width);
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
        await page.mouse.move(0, 0);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const [index, label] of labels.entries()) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".projects-example-preview h3")).toHaveText(label);
          if (label === "Instructions") {
            await expect(main.locator(".projects-instruction")).toContainText(
              "Project instructions",
            );
          } else {
            await expect(main.locator(".projects-example-list li")).toHaveCount(3);
          }
          await page.mouse.move(0, 0);
          const state = `example-${index + 1}-${label.toLowerCase()}`;
          await capture(page, folder, state, true);
          await main
            .locator(".projects-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".projects-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/projects",
          "/help/projects",
          "/features/files",
          "/pricing",
          "/help/plans",
          "/projects",
          "/help/projects",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/projects");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requiresAppAccount(requested)) {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main#main-content h1")).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/projects",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              projectOperation: "illustrative content only; no account project created",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 031 Library actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-031/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/library");
        await settle(page);
        const main = page.locator("main.library-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(
          "Your work, ready when you are.",
        );
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Example categories" });
        const layouts = main.getByRole("group", { name: "Example layout" });
        const labels = ["All", "Chats", "Images", "Files", "Text"];
        const names = [
          [
            "Weekend plans",
            "Garden inspiration",
            "Project brief.pdf",
            "Notes for the garden",
            "Study practice",
          ],
          ["Weekend plans", "Study practice", "Trip itinerary", "Writing feedback", "Meal ideas"],
          [
            "Garden inspiration",
            "City at dusk",
            "Botanical sketch",
            "Coastal landscape",
            "Interior concept",
          ],
          [
            "Project brief.pdf",
            "Weekly budget.xlsx",
            "Project overview.pptx",
            "Meeting notes.docx",
            "Plant list.csv",
          ],
          [
            "Notes for the garden",
            "Reading notes",
            "Article outline",
            "Brainstorm ideas",
            "Weekly checklist",
          ],
        ];
        await expect(options.getByRole("button")).toHaveCount(5);
        await expect(layouts.getByRole("button")).toHaveCount(2);
        await expect(options).toHaveCSS("border-radius", "999px");
        await expect(options.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await expect(layouts.getByRole("button", { name: "Grid view" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const layout of ["Grid", "List"]) {
          const layoutButton = layouts.getByRole("button", { name: `${layout} view` });
          if (width < 1024) await layoutButton.tap();
          else await layoutButton.click();
          await expect(layoutButton).toHaveAttribute("aria-pressed", "true");
          await expect(layouts.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".library-items")).toHaveClass(
            `library-items is-${layout.toLowerCase()}`,
          );
          for (const [index, label] of labels.entries()) {
            const option = options.getByRole("button", { name: label, exact: true });
            if (width < 1024) await option.tap();
            else await option.click();
            await expect(option).toHaveAttribute("aria-pressed", "true");
            await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
            await expect(main.locator(".library-items h3")).toHaveText(names[index]);
            const columns = layout === "List" ? 1 : width > 1100 ? 5 : width > 767 ? 3 : 2;
            const cardRows = await main
              .locator(".library-items article")
              .evaluateAll(
                (cards) => new Set(cards.map((card) => card.getBoundingClientRect().top)).size,
              );
            expect(cardRows).toBe(Math.ceil(names[index].length / columns));
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(width + 1);
            const captionGap = await main.locator(".library-sample").evaluate((sample) => {
              const items = sample.querySelector(".library-items");
              const note = sample.querySelector(".library-note");
              if (!items || !note) throw new Error("Library sample is incomplete");
              return note.getBoundingClientRect().top - items.getBoundingClientRect().bottom;
            });
            expect(captionGap).toBeGreaterThanOrEqual(20);
            const state = `example-${layout.toLowerCase()}-${label.toLowerCase()}`;
            await capture(page, folder, state, true);
            await main
              .locator(".library-sample")
              .screenshot({ path: `${folder}/${state}-detail.png` });
            states.push(await inventory(page, state));
          }
        }
        const summaries = main.locator(".library-faq details > summary");
        await expect(summaries).toHaveCount(3);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/library",
          "/features/files",
          "/features/files",
          "/features/projects",
          "/library",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/library");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requiresAppAccount(requested)) {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main#main-content h1")).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/library",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              libraryOperation: "illustrative content only; no account data accessed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 032 Memory actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-032/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/memory");
        await settle(page);
        const main = page.locator("main.memory-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(
          "Less repeating. More continuity.",
        );
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Example memory mode" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Memory on", "Memory off", "Temporary chat"]) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".memory-state")).toHaveText(
            label === "Memory on" ? "Available to this example" : "Not used in this example",
          );
          await expect(main.locator(".memory-answer")).toContainText(
            label === "Memory on" ? "30 cm planter" : "suitable containers",
          );
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".memory-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".memory-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual(["/memory", "/help", "/memory", "/privacy", "/memory"]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/memory");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requiresAppAccount(requested)) {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main#main-content h1")).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/memory",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              memoryOperation: "illustrative state only; no account data accessed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 033 Personalization actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-033/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/personalization");
        await settle(page);
        const main = page.locator("main.personalization-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Make KovaGPT yours.");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Example response style" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Concise", "Detailed", "Step by step"]) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".personalization-state")).toHaveText(label);
          await expect(main.locator(".personalization-answer")).not.toBeEmpty();
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".personalization-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".personalization-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/settings/general",
          "/help",
          "/features/memory",
          "/features/projects",
          "/settings/general",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/personalization");
          await settle(page);
          await mainLinks.nth(index).click();
          if (requested === "/settings/general") {
            // The existing Settings alias redirects to the app root with a section parameter.
            // The guest account gate owns the route until sign-in; it must not expose Settings.
            await expect
              .poll(() => {
                const url = new URL(page.url());
                return { pathname: url.pathname, section: url.searchParams.get("settings") };
              })
              .toEqual({ pathname: "/", section: "general" });
            await settle(page);
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
            await expect(page.locator('[data-settings-open="true"]')).toHaveCount(0);
          } else {
            await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
            await settle(page);
            await expect(page.locator("main#main-content h1")).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/personalization",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              personalizationOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 034 Security actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-034/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/security");
        await settle(page);
        const main = page.locator("main.security-controls-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Security controls");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Security topic" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Sign-in", "Sessions", "Apps"]) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".security-controls-state")).toHaveText(label);
          await expect(main.locator(".security-controls-answer")).not.toBeEmpty();
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".security-controls-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".security-controls-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/security",
          "/help",
          "/help/login",
          "/help/connections",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/security");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          await expect(page.locator("main h1").first()).toBeVisible();
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/security",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              securityOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 035 Mobile actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-035/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/features/mobile");
        await settle(page);
        const main = page.locator("main.mobile-web-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("KovaGPT on mobile");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Mobile activity" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Chat", "Files", "Voice"]) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".mobile-web-state")).toHaveText(label);
          await expect(main.locator(".mobile-web-answer")).not.toBeEmpty();
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".mobile-web-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".mobile-web-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/download",
          "/help",
          "/help/login",
          "/help/files",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/features/mobile");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          await expect(page.locator("main h1").first()).toBeVisible();
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/features/mobile",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              mobileOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 036 GitHub actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-036/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/github");
        await settle(page);
        const main = page.locator("main.github-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("GitHub connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "GitHub activity" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Repository", "Issues", "Pull requests"]) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".github-connection-state")).toHaveText(label);
          await expect(main.locator(".github-connection-answer")).not.toBeEmpty();
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".github-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".github-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/github");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/github",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              githubOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 037 Google Drive actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-037/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/google-drive");
        await settle(page);
        const main = page.locator("main.drive-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Google Drive connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Google Drive files" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Docs", "Sheets", "Slides"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".drive-connection-state")).toHaveText(label);
          await expect(main.locator(".drive-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".drive-file")).toHaveCount(3);
          const preview = {
            Docs: ".drive-paper",
            Sheets: ".drive-file table",
            Slides: ".drive-slide",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".drive-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".drive-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/google-drive");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/google-drive",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              driveOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 038 Gmail actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-038/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/gmail");
        await settle(page);
        const main = page.locator("main.gmail-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Gmail connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Gmail examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Search", "Threads", "Drafts"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".gmail-connection-state")).toHaveText(label);
          await expect(main.locator(".gmail-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".gmail-file")).toHaveCount(3);
          const preview = {
            Search: ".gmail-query",
            Threads: ".gmail-update",
            Drafts: ".gmail-recipient",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".gmail-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".gmail-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/gmail");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/gmail",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              gmailOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 039 Google Calendar actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-039/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/google-calendar");
        await settle(page);
        const main = page.locator("main.calendar-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(
          "Google Calendar connection",
        );
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Google Calendar examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Agenda", "Free time", "Conflicts"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".calendar-connection-state")).toHaveText(label);
          await expect(main.locator(".calendar-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".calendar-file")).toHaveCount(3);
          const preview = {
            Agenda: ".calendar-agenda",
            "Free time": ".calendar-gap",
            Conflicts: ".calendar-clash",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".calendar-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".calendar-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/google-calendar");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/google-calendar",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              calendarOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 040 Notion actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-040/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/notion");
        await settle(page);
        const main = page.locator("main.notion-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Notion connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Notion examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Pages", "Tasks", "Notes"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".notion-connection-state")).toHaveText(label);
          await expect(main.locator(".notion-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".notion-file")).toHaveCount(3);
          const preview = {
            Pages: ".notion-page",
            Tasks: ".notion-list",
            Notes: ".notion-notes",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".notion-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".notion-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/notion");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/notion",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              notionOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 041 Linear actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-041/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/linear");
        await settle(page);
        const main = page.locator("main.linear-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Linear connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Linear examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Issues", "Projects", "Cycles"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".linear-connection-state")).toHaveText(label);
          await expect(main.locator(".linear-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".linear-file")).toHaveCount(3);
          const preview = {
            Issues: ".linear-issue",
            Projects: ".linear-project",
            Cycles: ".linear-cycle",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".linear-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".linear-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/linear");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/linear",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              linearOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 042 Microsoft Teams actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-042/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/microsoft-teams");
        await settle(page);
        const main = page.locator("main.teams-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(
          "Microsoft Teams connection",
        );
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Microsoft Teams examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Chats", "Channels", "Meetings"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".teams-connection-state")).toHaveText(label);
          await expect(main.locator(".teams-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".teams-file")).toHaveCount(3);
          const preview = {
            Chats: ".teams-chat",
            Channels: ".teams-channel",
            Meetings: ".teams-meeting",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".teams-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".teams-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/microsoft-teams");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/microsoft-teams",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              teamsOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 043 SharePoint actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-043/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/sharepoint");
        await settle(page);
        const main = page.locator("main.sharepoint-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("SharePoint connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "SharePoint examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Files", "Sites", "Lists"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".sharepoint-connection-state")).toHaveText(label);
          await expect(main.locator(".sharepoint-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".sharepoint-file")).toHaveCount(3);
          const preview = {
            Files: ".sharepoint-doc",
            Sites: ".sharepoint-site",
            Lists: ".sharepoint-list",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".sharepoint-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".sharepoint-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/sharepoint");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/sharepoint",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              sharepointOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 044 Outlook actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-044/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/outlook");
        await settle(page);
        const main = page.locator("main.outlook-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Outlook connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Outlook examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Inbox", "Threads", "Drafts"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".outlook-connection-state")).toHaveText(label);
          await expect(main.locator(".outlook-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".outlook-file")).toHaveCount(3);
          const preview = {
            Inbox: ".outlook-inbox",
            Threads: ".outlook-thread",
            Drafts: ".outlook-draft",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".outlook-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".outlook-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/outlook");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/outlook",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              outlookOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 045 Outlook Calendar actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-045/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/outlook-calendar");
        await settle(page);
        const main = page.locator("main.outlook-calendar-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(
          "Outlook Calendar connection",
        );
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Outlook Calendar examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Agenda", "Gaps", "Conflicts"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".outlook-calendar-connection-state")).toHaveText(label);
          await expect(main.locator(".outlook-calendar-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".outlook-calendar-file")).toHaveCount(3);
          const preview = {
            Agenda: ".outlook-calendar-agenda",
            Gaps: ".outlook-calendar-gap",
            Conflicts: ".outlook-calendar-conflict",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".outlook-calendar-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".outlook-calendar-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/outlook-calendar");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/outlook-calendar",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              outlookCalendarOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 046 OneDrive actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-046/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/onedrive");
        await settle(page);
        const main = page.locator("main.onedrive-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("OneDrive connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "OneDrive examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Files", "Compare", "Plans"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".onedrive-connection-state")).toHaveText(label);
          await expect(main.locator(".onedrive-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".onedrive-file")).toHaveCount(3);
          const preview = {
            Files: ".onedrive-source",
            Compare: ".onedrive-compare",
            Plans: ".onedrive-plan",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".onedrive-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".onedrive-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/onedrive");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/onedrive",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              oneDriveOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 047 Slack actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-047/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/slack");
        await settle(page);
        const main = page.locator("main.slack-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Slack connection");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Slack examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Channels", "Threads", "DMs"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".slack-connection-state")).toHaveText(label);
          await expect(main.locator(".slack-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".slack-file")).toHaveCount(3);
          const preview = {
            Channels: ".slack-channel",
            Threads: ".slack-thread",
            DMs: ".slack-dm",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".slack-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".slack-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/slack");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/slack",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              slackOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 048 Android Health Connect actual browser evidence ${theme} ${width}`, async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-048/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/android-health-connect");
        await settle(page);
        const main = page.locator("main.android-health-connect-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Android Health Connect");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Android Health Connect examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Steps", "Sleep", "Heart rate"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".android-health-connect-connection-state")).toHaveText(label);
          await expect(main.locator(".android-health-connect-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".android-health-connect-file")).toHaveCount(3);
          const preview = {
            Steps: ".android-health-connect-steps",
            Sleep: ".android-health-connect-sleep",
            "Heart rate": ".android-health-connect-heart",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".android-health-connect-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".android-health-connect-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/android-health-connect");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/android-health-connect",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              healthOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 049 Apple Health actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-049/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/apple-health");
        await settle(page);
        const main = page.locator("main.apple-health-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("Apple Health");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "Apple Health examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Activity", "Sleep", "Trends"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".apple-health-connection-state")).toHaveText(label);
          await expect(main.locator(".apple-health-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".apple-health-file")).toHaveCount(3);
          if (label === "Activity") {
            const daily = await main.locator(".ap-columns b").allTextContents();
            expect(daily.filter((value) => value === "6")).toHaveLength(6);
            await expect(main.locator(".apple-health-connection-answer")).toContainText(
              "six of seven",
            );
          }
          const preview = {
            Activity: ".apple-health-activity",
            Sleep: ".apple-health-sleep",
            Trends: ".apple-health-trends",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".apple-health-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".apple-health-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/apple-health");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/apple-health",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              healthOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

for (const theme of ["light", "dark"] as const) {
  for (const [width, height] of [
    [1440, 900],
    [820, 1180],
    [390, 844],
  ] as const) {
    test(`Page 050 eToro actual browser evidence ${theme} ${width}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const folder = `${root}/page-050/${theme}-${width}`;
      await mkdir(folder, { recursive: true });
      const { context, page } = await openPage(browser, theme, width, height);
      const states: Awaited<ReturnType<typeof inventory>>[] = [];
      const interactions: Awaited<ReturnType<typeof reviewControls>> = [];
      let status = "incomplete";
      try {
        await page.goto("/connections/etoro");
        await settle(page);
        const main = page.locator("main.etoro-connection-showcase");
        await expect(main.getByRole("heading", { level: 1 })).toHaveText("eToro");
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        );
        const options = main.getByRole("group", { name: "eToro examples" });
        await expect(options.getByRole("button")).toHaveCount(3);
        await capture(page, folder, "default-full", true);
        states.push(await inventory(page, "default"));
        interactions.push(...(await reviewControls(page, folder, "default", width)));
        for (const label of ["Value", "Cash", "P&L"] as const) {
          const option = options.getByRole("button", { name: label, exact: true });
          if (width < 1024) await option.tap();
          else await option.click();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(options.locator('[aria-pressed="true"]')).toHaveCount(1);
          await expect(main.locator(".etoro-connection-state")).toHaveText(label);
          await expect(main.locator(".etoro-connection-answer")).not.toBeEmpty();
          await expect(main.locator(".etoro-file")).toHaveCount(3);
          if (label === "Value") {
            await expect(main.locator(".et-split span")).toHaveText(["80%", "20%"]);
            await expect(main.locator(".etoro-connection-answer")).toContainText("$10,000");
          }
          const preview = {
            Value: ".etoro-value",
            Cash: ".etoro-cash",
            "P&L": ".etoro-pl",
          }[label];
          await expect(main.locator(preview)).toHaveCount(3);
          const state = `example-${label.toLowerCase().replaceAll(" ", "-")}`;
          await capture(page, folder, state, true);
          await main
            .locator(".etoro-connection-example")
            .screenshot({ path: `${folder}/${state}-detail.png` });
          states.push(await inventory(page, state));
        }
        const summaries = main.locator(".etoro-connection-faq details > summary");
        await expect(summaries).toHaveCount(4);
        for (let index = 0; index < (await summaries.count()); index++) {
          const summary = summaries.nth(index);
          await summary.click();
          await expect(summary).toHaveCSS("box-shadow", "none");
          await expect(summary.locator("..")).toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-open`, true);
          states.push(await inventory(page, `faq-${index + 1}-open`));
          await summary.press("Tab");
          await page.keyboard.press("Shift+Tab");
          await expect(summary).toBeFocused();
          await expect(summary).toHaveCSS("outline-width", "1px");
          await expect(summary).toHaveCSS("outline-offset", "-1px");
          const foreground = await summary.evaluate((element) => getComputedStyle(element).color);
          await expect(summary).toHaveCSS("outline-color", foreground);
          await expect(summary).toHaveCSS("box-shadow", "none");
          await summary.press("Enter");
          await expect(summary.locator("..")).not.toHaveAttribute("open", "");
          await capture(page, folder, `faq-${index + 1}-closed`, true);
        }
        const menu = page.getByRole("button", { name: "Open navigation" });
        if (await menu.isVisible()) {
          await menu.click();
          await expect(
            page.getByRole("navigation", { name: "Mobile public navigation" }),
          ).toBeVisible();
          await capture(page, folder, "mobile-navigation-open", true);
          states.push(await inventory(page, "mobile-navigation-open"));
          interactions.push(
            ...(await reviewControls(page, folder, "mobile-navigation-open", width)),
          );
          await page.keyboard.press("Escape");
          await expect(menu).toBeVisible();
          await capture(page, folder, "mobile-navigation-closed", true);
        }
        const toggles = page.locator(".kova-footer-group-toggle");
        for (let index = 0; index < (await toggles.count()); index++) {
          const toggle = toggles.nth(index);
          if (!(await toggle.isVisible())) continue;
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const state = `footer-group-${index + 1}-open`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
          interactions.push(...(await reviewControls(page, folder, state, width)));
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await capture(page, folder, `footer-group-${index + 1}-closed`, true);
        }
        const mainLinks = main.locator("a[href]");
        const destinations = await mainLinks.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href") ?? ""),
        );
        expect(destinations).toEqual([
          "/apps",
          "/help/connections",
          "/help/login",
          "/features/security",
          "/contact-support",
        ]);
        for (const [index, requested] of destinations.entries()) {
          await page.goto("/connections/etoro");
          await settle(page);
          await mainLinks.nth(index).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(requested);
          await settle(page);
          if (requested === "/apps") {
            await expect(page.locator("[data-kova-account-entry]")).toBeVisible();
          } else {
            await expect(page.locator("main h1").first()).toBeVisible();
          }
          const state = `handoff-${index + 1}-not-approved`;
          await capture(page, folder, state, true);
          states.push(await inventory(page, state));
        }
        status = "passed";
      } finally {
        await writeFile(
          `${folder}/manifest.json`,
          JSON.stringify(
            {
              sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
              sourceRoute: "/connections/etoro",
              viewport: { width, height },
              theme,
              evidence: "built-browser",
              designApproval: "pending",
              etoroOperation: "illustrative state only; no account settings changed",
              destinationApprovals: "independent-and-pending",
              status,
              states,
              interactions,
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

const typographyRoutes = [
  ...batchOne,
  "/gpts",
  "/features/reasoning",
  "/features/images",
  "/features/files",
  "/features/projects",
  "/features/library",
  "/features/memory",
  "/features/personalization",
  "/features/security",
  "/features/mobile",
  "/connections/github",
  "/connections/google-drive",
  "/connections/gmail",
  "/connections/google-calendar",
  "/connections/notion",
  "/connections/linear",
  "/connections/microsoft-teams",
  "/connections/sharepoint",
  "/connections/outlook",
  "/connections/outlook-calendar",
  "/connections/onedrive",
  "/connections/slack",
  "/connections/android-health-connect",
  "/connections/apple-health",
  "/connections/etoro",
];

for (const route of typographyRoutes) {
  for (const theme of ["light", "dark"] as const) {
    for (const [width, height] of [
      [1440, 900],
      [820, 1180],
      [390, 844],
    ] as const) {
      test(`Typography review ${route} ${theme} ${width}`, async ({ browser }) => {
        const slug = route === "/" ? "home" : route.slice(1).replaceAll("/", "-");
        const folder = `${root}/typography/${slug}/${theme}-${width}`;
        await mkdir(folder, { recursive: true });
        const { context, page } = await openPage(browser, theme, width, height);
        try {
          const response = await page.goto(route);
          expect(response?.ok(), route).toBe(true);
          await settlePublicRoute(page, route);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width + 1);
          await expect(page.locator("body")).not.toHaveText("");
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          const report = await typographyReview(page);
          await capture(page, folder, "full-page", true);
          await writeFile(
            `${folder}/typography.json`,
            JSON.stringify(
              {
                sourceCommit: process.env.KOVA_BUILD_SHA ?? null,
                route,
                renderedRoute: new URL(page.url()).pathname,
                theme,
                viewport: { width, height },
                report,
                visualReview: "pending",
              },
              null,
              2,
            ) + "\n",
          );
          expect(report.fontStatus).toBe("loaded");
          expect(report.textStyles.length).toBeGreaterThan(0);
          for (const heading of report.headings.filter((item) => item.sharedEditorial)) {
            expect(heading.letterSpacingEm, heading.text).toBeGreaterThanOrEqual(-0.02);
            expect(heading.fontKerning, heading.text).toBe("normal");
            expect(heading.horizontalOverflow, heading.text).toBe(false);
          }
          // Page 013 shares the pricing route with Page 012.
          if (route === "/pricing") {
            const panel = page.locator("details.pricing-detailed-comparison");
            const summary = panel.locator("summary");
            await expect(panel).not.toHaveAttribute("open", "");
            await summary.click();
            const rows = panel.locator(".pricing-detail-feature");
            await expect(rows.first()).toBeVisible();
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(width + 1);
            await capture(page, folder, "page-013-expanded", true);
            const count = await rows.count();
            const search = panel.getByRole("searchbox", { name: "Find a feature" });
            const query = await rows.first().getByRole("rowheader").innerText();
            await search.fill(query);
            await expect.poll(() => rows.count()).toBeLessThan(count);
            await expect(rows.first()).toBeVisible();
            await search.clear();
            await expect(rows).toHaveCount(count);
            const differences = panel.getByRole("checkbox", { name: "Show only differences" });
            await differences.check();
            await expect(differences).toBeChecked();
            await capture(page, folder, "page-013-differences", true);
            await differences.uncheck();
            await expect(rows).toHaveCount(count);
            await summary.click();
            await expect(panel).not.toHaveAttribute("open", "");
          }
        } finally {
          await context.close();
        }
      });
    }
  }
}
