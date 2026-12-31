import { expect, test, type Page } from "@playwright/test";
import { PUBLIC_REVIEW_PATHS } from "../../src/lib/seo-policy.mjs";
import { coreFixture } from "../e2e/core-app-fixture";
import { fixture } from "../e2e/actual-app-fixture";
import { waitForKovaHydration } from "../e2e/hydration";

// Exercise real routed surfaces; only account/service data is synthetic.
const scope = process.env.KOVA_INTERFACE_AUDIT_SCOPE ?? "workspace";
test.describe.configure({ mode: "parallel" });
const workspaceRoutes = [
  "/",
  "/images",
  "/library",
  "/projects",
  "/apps",
  "/scheduled-tasks",
  ...[
    "profile",
    "appearance",
    "responses",
    "notifications",
    "connections",
    "cloud-browser",
    "privacy",
    "usage",
    "billing",
    "memory",
    "security",
    "storage",
    "shortcuts",
    "email",
    "parental",
    "report",
    "help",
    "about",
    "location",
    "family",
  ].map((section) => `/settings/${section}`),
];

function watchErrors(page: Page) {
  const errors: string[] = [];
  // WebKit reports this benign layout notification as a page error; it is not a
  // script exception and fires at random during resizes.
  page.on("pageerror", (error) => {
    if (
      /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(
        error.message,
      )
    )
      return;
    errors.push(error.message);
  });
  return errors;
}

async function expectContained(page: Page, route: string) {
  const main = page.locator("main#main-content");
  await expect(main, `${route}: one main landmark`).toHaveCount(1);
  await expect(main).toBeVisible();
  if (scope === "workspace" && route === "/") {
    await expect(main.locator("[data-chat-transcript]")).toBeVisible();
    await expect(
      main.getByRole("article", { name: "KovaGPT response", exact: true }),
    ).toBeVisible();
    await expect(main.getByRole("button", { name: "Activity", exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Share chat", exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "More chat actions", exact: true })).toHaveCount(
      0,
    );
  }
  await page.evaluate(() => document.fonts.ready);
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(layout.scroll, `${route}: page must not pan sideways`).toBeLessThanOrEqual(
    layout.width + 1,
  );
  // Native controls must not depend on clipping at the page edge. Local table/menu
  // scrollers are allowed and are exercised by their own interaction tests.
  const controls = main.locator("button:visible, input:visible, textarea:visible, select:visible");
  const outside = await controls.evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (!box.width || !box.height || style.visibility !== "visible") return [];
      // The support form's non-focusable, hidden anti-spam field is intentional.
      if (node.getAttribute("aria-hidden") === "true" && node.getAttribute("tabindex") === "-1")
        return [];
      let ancestor = node.parentElement;
      while (ancestor && ancestor !== document.body) {
        const parentStyle = getComputedStyle(ancestor);
        const parentBox = ancestor.getBoundingClientRect();
        if (
          /^(auto|scroll)$/.test(parentStyle.overflowX) &&
          ancestor.scrollWidth > ancestor.clientWidth + 1 &&
          parentBox.left >= -1 &&
          parentBox.right <= document.documentElement.clientWidth + 1
        )
          return [];
        ancestor = ancestor.parentElement;
      }
      return box.left < -1 || box.right > document.documentElement.clientWidth + 1
        ? [
            {
              name: node.getAttribute("aria-label") || node.textContent?.trim().slice(0, 70),
              left: box.left,
              right: box.right,
            },
          ]
        : [];
    }),
  );
  expect(outside, `${route}: native controls outside the screen`).toEqual([]);
}

if (scope === "public") {
  for (const route of PUBLIC_REVIEW_PATHS) {
    test(`public page fits: ${route}`, async ({ page }) => {
      const errors = watchErrors(page);
      const response = await page.goto(route, {
        waitUntil: "domcontentloaded",
      });
      expect(response?.status(), route).toBe(200);
      await waitForKovaHydration(page);
      await expectContained(page, route);
      expect(errors, `${route}: client exceptions`).toEqual([]);
    });
  }
} else {
  for (const theme of ["light", "dark"] as const) {
    test(`signed-out header keeps sign-in accessible without Explore on phones in ${theme}`, async ({
      page,
    }) => {
      const errors = watchErrors(page);
      // Keep this layout test independent of external OAuth configuration.
      await page.route("**/auth/v1/settings", (route) =>
        route.fulfill({ json: { external: { google: false, github: false, email: true } } }),
      );
      await page.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      const header = page.locator(".public-website-header");
      const home = header.getByRole("link", { name: "KovaGPT home" });
      const launch = header.getByRole("link", { name: "Open KovaGPT" });
      const explore = header.getByRole("link", { name: "Explore KovaGPT" });
      const viewport = page.viewportSize()!;
      await page.evaluate(() => document.fonts.ready);
      for (const contrast of ["more", "no-preference"] as const) {
        for (const reducedMotion of ["reduce", "no-preference"] as const) {
          await page.emulateMedia({ contrast, reducedMotion });
          // Simulate browser zoom through the available CSS viewport down to 320px.
          for (const zoom of [0.8, 1.25, 1.5, 2, 4, 1]) {
            const size = {
              width: Math.max(320, Math.round(viewport.width / zoom)),
              height: Math.max(256, Math.round(viewport.height / zoom)),
            };
            await page.setViewportSize(size);

            // WebKit may reserve scrollbar width inside a 768px viewport.
            // Check the layout breakpoint the engine actually has available.
            const phone = await page.evaluate(
              () =>
                !matchMedia("(min-width: 768px)").matches ||
                (matchMedia("(max-width: 1023px) and (max-height: 500px)").matches &&
                  matchMedia("(pointer: coarse)").matches),
            );
            await expect(home).toBeVisible();
            await expect(launch).toBeVisible();
            if (phone) {
              await expect(header.locator(".public-phone-discover")).toBeHidden();
              await expect(explore).toHaveCount(0);
            } else {
              await expect(explore).toBeVisible();
              await expect(explore).toHaveAttribute("href", "/overview");
            }

            const brand = (await home.boundingBox())!;
            const action = (await launch.boundingBox())!;
            expect(brand.x + brand.width).toBeLessThanOrEqual(action.x + 1);
            expect(action.x + action.width).toBeLessThanOrEqual(size.width + 1);
            expect(
              Math.abs(brand.y + brand.height / 2 - action.y - action.height / 2),
            ).toBeLessThan(2);
          }
        }
      }
      await launch.click();
      await expect(page.locator("#public-sign-in-email")).toBeFocused();
      expect(errors).toEqual([]);
    });
  }

  test("every response action fits without horizontal toolbar scrolling", async ({
    page,
  }, info) => {
    await coreFixture(page, "dark", "plus");
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const toolbar = page.getByRole("toolbar", { name: "Response actions", exact: true }).last();
    await toolbar.scrollIntoViewIfNeeded();
    const dimensions = await toolbar.evaluate((element) => ({
      visible: element.clientWidth,
      content: element.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.visible + 1);
    const bounds = await toolbar.boundingBox();
    expect(bounds).not.toBeNull();
    for (const button of await toolbar.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x - 1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
    }
    await page.screenshot({ path: info.outputPath("response-actions.png") });
    await page.route("**/api/speech", (route) =>
      route.fulfill({
        status: 403,
        json: { error: "speech_model_not_eligible" },
      }),
    );
    await toolbar.getByRole("button", { name: "Read aloud", exact: true }).click();
    await expect(toolbar.getByRole("status")).toHaveText(
      "Read aloud is unavailable for this reply. Try a newly generated reply.",
    );
    await expectContained(page, "response speech error");
    expect(
      await toolbar.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: info.outputPath("response-actions-error.png"),
    });
  });

  test("critical chat sync recovery controls stay inside their notice", async ({ page }, info) => {
    await coreFixture(page, "dark", "plus");
    // Authentication failures require visible recovery; ordinary 503 retries remain unobtrusive.
    await page.route("**/api/chat/history**", (route) =>
      route.fulfill({ status: 401, json: { error: "Synthetic expired session" } }),
    );
    // Firefox can show the recovery UI while Playwright is still waiting for
    // its load notification. Check the document's own completed event instead.
    // The migration notice can appear before the first history request. Start
    // the visibility check only after the expired session has been delivered.
    const [history] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === "/api/chat/history"),
      page.goto("/", { waitUntil: "commit" }),
    ]);
    expect(history.status()).toBe(401);
    await page.waitForFunction(() =>
      performance
        .getEntriesByType("navigation")
        .some((entry) => (entry as PerformanceNavigationTiming).domContentLoadedEventEnd > 0),
    );
    await waitForKovaHydration(page);
    const notice = page.getByLabel("Chat history synchronization", {
      exact: true,
    });
    await expect(notice).toBeVisible();
    await expect(
      notice.getByRole("button", { name: "Retry chat sync", exact: true }),
    ).toBeVisible();
    // Measure recovery controls and their scroll reach in one rendered snapshot.
    await expect(async () => {
      const layout = await page.evaluate(() => {
        const element = document.querySelector<HTMLElement>(
          '[aria-label="Chat history synchronization"]',
        )!;
        const bounds = element.getBoundingClientRect();
        const buttons = [...element.querySelectorAll("button")];
        const originalScroll = element.scrollTop;
        element.scrollTop = element.scrollHeight;
        const lastButton = buttons.at(-1)?.getBoundingClientRect();
        const reachesLastButton = Boolean(
          lastButton && lastButton.top >= bounds.top - 1 && lastButton.bottom <= bounds.bottom + 1,
        );
        element.scrollTop = originalScroll;
        return {
          height: bounds.height,
          left: bounds.left,
          right: bounds.right,
          overflow: getComputedStyle(element).overflowY,
          reachesLastButton,
          buttons: buttons.map((button) => {
            const box = button.getBoundingClientRect();
            return {
              name: button.textContent?.trim(),
              left: box.left,
              right: box.right,
            };
          }),
        };
      });
      expect(layout.height).toBeLessThanOrEqual(
        Math.min(page.viewportSize()!.height * 0.3, 256) + 1,
      );
      expect(layout.overflow).toBe("auto");
      expect(layout.reachesLastButton).toBe(true);
      expect(layout.buttons.map((button) => button.name)).toEqual([
        "Save existing chats to my account",
        "Retry chat sync",
      ]);
      for (const button of layout.buttons) {
        expect(button.left).toBeGreaterThanOrEqual(layout.left);
        expect(button.right).toBeLessThanOrEqual(layout.right);
      }
    }).toPass({ timeout: 5_000 });
    await page.screenshot({ path: info.outputPath("sync-recovery.png") });
  });

  test("transient sync retries stay unobtrusive and do not move the composer", async ({ page }) => {
    // No legacy chats: background retries have no migration decision to show.
    // The pressed-control regression separately covers a pending migration.
    await fixture(page, "dark", true, false, "plus");
    let requests = 0;
    let hold = false;
    let heldRequests = 0;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/chat/history**", async (route) => {
      requests++;
      if (hold) {
        heldRequests++;
        await pending;
      }
      await route.fulfill({
        status: 503,
        json: { error: "Synthetic offline history" },
      });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.evaluate(() => document.fonts.ready);
    const notice = page.getByLabel("Chat history synchronization", { exact: true });
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    const composer = page.locator(".spec400-composer").filter({ has: input });
    await expect(input).toBeEnabled();
    // The first history request establishes that the hosted owner is initialized.
    await expect.poll(() => requests, { timeout: 10_000 }).toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    await expect(notice).toHaveCount(0);
    const beforeTop = (await composer.boundingBox())!.y;
    hold = true;
    try {
      await expect.poll(() => heldRequests, { timeout: 10_000 }).toBeGreaterThan(0);
      await expect(notice).toHaveCount(0);
      const duringTop = (await composer.boundingBox())!.y;
      expect(Math.abs(duringTop - beforeTop)).toBeLessThanOrEqual(1);
    } finally {
      release();
    }
    await expect(notice).toHaveCount(0);
    expect(Math.abs((await composer.boundingBox())!.y - beforeTop)).toBeLessThanOrEqual(1);
  });

  test("conversation loading keeps composer at the bottom", async ({ page }, info) => {
    await coreFixture(page, "dark", "plus");
    let release!: () => void;
    let heldModules = 0;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/assets/ActiveChatTranscript-*.js", async (route) => {
      heldModules++;
      await pending;
      await route.continue();
    });
    const dock = page.locator(".spec400-composer-dock");
    let loadingBottom!: number;
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      await expect.poll(() => heldModules).toBeGreaterThan(0);
      await expect(page.locator("[data-chat-transcript-loading]:visible").first()).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Message KovaGPT", exact: true }),
      ).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      loadingBottom = await dock.evaluate((node) => node.getBoundingClientRect().bottom);
      await page.screenshot({ path: info.outputPath("chat-loading.png") });
    } finally {
      release();
    }
    await expect(page.locator("[data-chat-transcript-loading]")).toHaveCount(0);
    await expectContained(page, "/");
    const loadedBottom = await dock.evaluate((node) => node.getBoundingClientRect().bottom);
    expect(loadedBottom).toBeGreaterThanOrEqual(page.viewportSize()!.height - 24);
    expect(Math.abs(loadingBottom - loadedBottom)).toBeLessThanOrEqual(1);
  });

  for (const theme of ["dark", "light"] as const) {
    for (const route of workspaceRoutes) {
      test(`${theme} workspace fits: ${route}`, async ({ page }, info) => {
        const errors = watchErrors(page);
        await coreFixture(page, theme, "plus");
        const url = route.startsWith("/settings/")
          ? `/?settings=${route.slice("/settings/".length)}`
          : route;
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await waitForKovaHydration(page);
        if (url !== route) {
          await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
        }
        await expectContained(page, route);
        expect(errors, `${route}: client exceptions`).toEqual([]);
        if (["/", "/library", "/settings/appearance"].includes(route)) {
          await page.screenshot({
            path: info.outputPath(`${theme}-${route.replaceAll("/", "-") || "home"}.png`),
          });
        }
      });
    }
  }

  test("opening a select keeps the page where it was scrolled", async ({ page }) => {
    await coreFixture(page, "dark", "plus");
    await page.goto("/developers/console", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    // coreFixture returns 503 for the console. Wait for the banner above the
    // form before measuring, so scroll anchoring isn't mistaken for a menu jump.
    await expect(
      page.getByRole("alert").filter({ hasText: "Could not load your developer workspace." }),
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const trigger = page.locator("#developer-console-account");
    await trigger.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(trigger).toBeInViewport({ ratio: 1 });
    const scrollTop = () => page.evaluate(() => document.scrollingElement!.scrollTop);
    const before = await scrollTop();
    await trigger.click();
    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    // The scroll lock used to move the page back to the top on phones and
    // tablets, which left a docked list below the bottom of the screen. The
    // trigger itself may still move a little where hiding a classic scrollbar
    // widens the page past a breakpoint, so compare the scroll position.
    expect(Math.abs((await scrollTop()) - before)).toBeLessThanOrEqual(1);
    await expect
      .poll(() =>
        listbox.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return box.top >= -1 && box.bottom <= innerHeight + 1;
        }),
      )
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(listbox).toHaveCount(0);
    expect(Math.abs((await scrollTop()) - before)).toBeLessThanOrEqual(1);
  });

  test("a chosen language reaches settings text and labels that wrap a name", async ({ page }) => {
    await coreFixture(page, "dark", "plus");
    await page.addInitScript(() =>
      localStorage.setItem("kova:localization:v1", JSON.stringify({ language: "es" })),
    );
    await page.goto("/images", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
    await expect(page.locator("main")).toBeVisible();
    await page.goto("/library", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    // A person's own title stays as they wrote it.
    await expect(
      page.locator('[aria-label="Acciones para Composer review chat"]').first(),
    ).toBeAttached();
    for (const name of ["Research $& Notes", "Watercolor"]) {
      await page.evaluate((title) => {
        const button = document.createElement("button");
        button.id = "translation-title-regression";
        button.setAttribute("aria-label", `Actions for ${title}`);
        document.body.append(button);
      }, name);
      const action = page.locator("#translation-title-regression");
      await expect(action).toHaveAttribute("aria-label", `Acciones para ${name}`);
      await action.evaluate((element) => element.remove());
    }
    await page.goto("/?settings=general", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(
      page.getByText("Elige un ajuste predefinido y ajusta cinco rasgos de respuesta."),
    ).toBeVisible();
  });

  test("the Attach menu stays inside the screen and centered on phones", async ({ page }) => {
    await coreFixture(page, "dark", "plus");
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.getByRole("button", { name: "Attach", exact: true }).click();
    const menu = page.getByRole("dialog", { name: "Attach files and tools", exact: true });
    await expect(menu).toBeVisible();
    await expect
      .poll(() =>
        menu.evaluate((node) => {
          const box = node.getBoundingClientRect();
          const frame = node.parentElement!.getBoundingClientRect();
          const phone = innerWidth < 768;
          return (
            box.left >= frame.left - 0.5 &&
            box.right <= frame.right + 0.5 &&
            box.left >= -0.5 &&
            box.right <= innerWidth + 0.5 &&
            (!phone || Math.abs(box.left + box.width / 2 - innerWidth / 2) <= 1)
          );
        }),
      )
      .toBe(true);
  });

  test("appearance controls reach both endpoints without clipped controls at enlarged UI size", async ({
    page,
  }, info) => {
    await coreFixture(page, "dark", "plus");
    await page.goto("/?settings=appearance", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const size = page.getByRole("slider", {
      name: "Interface size",
      exact: true,
    });
    const navigation = page.getByRole("slider", {
      name: "Settings sidebar width",
      exact: true,
    });
    const compactSettings = await page.evaluate(
      () =>
        matchMedia(
          "(max-width: 767px), (max-width: 1023px) and (max-height: 500px) and (pointer: coarse)",
        ).matches,
    );
    const controls = compactSettings
      ? ([[size, "85", "125"]] as const)
      : ([
          [size, "85", "125"],
          [navigation, "200", "440"],
        ] as const);
    if (compactSettings) await expect(navigation).toBeHidden();
    for (const [slider, min, max] of controls) {
      await slider.scrollIntoViewIfNeeded();
      await slider.press("Home");
      await expect(slider).toHaveAttribute("aria-valuenow", min);
      await slider.press("End");
      await expect(slider).toHaveAttribute("aria-valuenow", max);
      await slider.scrollIntoViewIfNeeded();
      const box = (await slider.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
    await expectContained(page, "/settings/appearance at 125%");
    await page
      .getByRole("button", { name: "Reset appearance", exact: true })
      .scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Reset appearance", exact: true }).click();
    await expect(size).toHaveAttribute("aria-valuenow", "100");
    if (!compactSettings) await expect(navigation).toHaveAttribute("aria-valuenow", "280");
    await page.screenshot({ path: info.outputPath("appearance-reset.png") });
  });
}
