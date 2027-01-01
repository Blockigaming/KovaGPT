import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { fixture, owner } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";
import { resolveFixtureFunctionName } from "./server-function-fixture";

// These run against the built application. Only account/provider responses are
// fixtures; route chunks, auth gates, components and styles are the real build.
function barrier() {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  return { waiting, release };
}

async function holdAuth(page: Page) {
  const held = barrier();
  let requests = 0;
  await page.route("**/auth/v1/user", async (route) => {
    requests += 1;
    await held.waiting;
    await route.fallback();
  });
  return { ...held, requests: () => requests };
}

async function holdDestinationChunk(page: Page, path: string) {
  const held = barrier();
  let requests = 0;
  const chunk = new RegExp(`/assets/${path.slice(1)}-[A-Za-z0-9_-]{8}\\.js(?:\\?.*)?$`);
  const shell = /\/assets\/AppShell-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/;
  const handler = async (route: Route) => {
    if (chunk.test(route.request().url())) requests += 1;
    await held.waiting;
    await route.fallback();
  };
  await page.route(chunk, handler);
  await page.route(shell, handler);
  return {
    ...held,
    requests: () => requests,
    async cleanup() {
      held.release();
      await page.unroute(chunk, handler);
      await page.unroute(shell, handler);
    },
  };
}

function captureRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /hydration|server rendered html|did not match|uncaught|TypeError|ReferenceError|SyntaxError|#418/iu.test(
        message.text(),
      )
    )
      errors.push(message.text());
  });
  return errors;
}

async function box(locator: Locator) {
  await locator.evaluate(() => document.fonts.ready);
  await expect(locator).toBeVisible();
  const result = await locator.boundingBox();
  expect(result).not.toBeNull();
  return result!;
}

async function fileRowSurface(locator: Locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      radius: style.borderRadius,
      border: style.borderWidth,
      background: style.backgroundColor,
      padding: style.padding,
      minimumHeight: style.minHeight,
    };
  });
}

function sameBox(
  pending: Awaited<ReturnType<typeof box>>,
  ready: Awaited<ReturnType<typeof box>>,
  label: string,
  edges: readonly ("x" | "y" | "width" | "height")[] = ["x", "y", "width", "height"],
) {
  for (const edge of edges)
    expect(Math.abs(pending[edge] - ready[edge]), `${label} ${edge}`).toBeLessThanOrEqual(1);
}

async function settledShell(page: Page) {
  await expect(page.locator('dialog[aria-label="Checking account"][open]')).toHaveCount(0);
  await expect(page.locator("[data-kova-account-destination-loading]")).toHaveCount(0);
  await expect(page.locator("[data-kova-loading-destination]")).toHaveCount(0);
  await expect(page.locator("main#main-content")).toHaveCount(1);
  await expect(page.locator("#kova-primary-navigation")).toHaveCount(1);
  expect(
    await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
}

async function viewOrder(main: Locator) {
  return main.locator(".kova-file-view-toggle button").evaluateAll((buttons) =>
    buttons.map((button) => ({
      name: button.getAttribute("aria-label"),
      selected: button.getAttribute("aria-pressed"),
    })),
  );
}

for (const theme of ["light", "dark"] as const) {
  for (const path of ["/about", "/pricing", "/apps/gmail", "/apps/gmail/"] as const) {
    test(`${path} stays public while account validation is held (${theme})`, async ({ page }) => {
      await fixture(page, theme, true, true, "plus");
      const auth = await holdAuth(page);
      const runtimeErrors = captureRuntimeErrors(page);
      await page.addInitScript(() => {
        const flashes: string[] = [];
        Object.assign(window, { __kovaPublicLoadingFlashes: flashes });
        const selectors = [
          ".kova-startup-sidebar",
          ".kova-loading-sidebar",
          "#kova-primary-navigation",
          ".kova-auth-authority-loading[open]",
        ];
        const inspect = () => {
          for (const selector of selectors) {
            const visible = [...document.querySelectorAll(selector)].some(
              (element) =>
                element.getClientRects().length > 0 &&
                getComputedStyle(element).visibility !== "hidden",
            );
            if (visible && !flashes.includes(selector)) flashes.push(selector);
          }
        };
        new MutationObserver(inspect).observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["class", "style", "open", "hidden"],
        });
        const sample = () => {
          inspect();
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      try {
        await page.goto(path, { waitUntil: "domcontentloaded" });
        await expect.poll(auth.requests).toBeGreaterThan(0);
        await waitForKovaHydration(page);
        const main = page.locator("main#main-content");
        await expect(main).toHaveCount(1);
        await expect(main.locator("h1")).toBeVisible();
        await expect(page.getByRole("navigation", { name: "Public navigation" })).toBeVisible();
        await expect(page.locator('dialog[aria-label="Checking account"][open]')).toHaveCount(0);
        await expect(page.locator("#kova-primary-navigation")).toHaveCount(0);
        await expect(page.getByText("Composer review chat", { exact: true })).toHaveCount(0);
        const heading = await box(main.locator("h1"));
        const background = await main.evaluate(
          (element) =>
            getComputedStyle(element.closest(".kova-public-page") ?? document.body).backgroundColor,
        );
        const validated = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/auth/v1/user" && response.status() === 200,
        );
        auth.release();
        await (await validated).finished();
        // Sample the settled paint after the held validation response is applied.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        await expect(page.locator("html")).toHaveClass(
          theme === "dark" ? /dark/ : /^(?!.*\bdark\b)/,
        );
        await expect(page.locator("[data-kova-account-destination-loading]")).toHaveCount(0);
        await expect(main).toHaveCount(1);
        sameBox(heading, await box(main.locator("h1")), "public heading");
        expect(
          await main.evaluate(
            (element) =>
              getComputedStyle(element.closest(".kova-public-page") ?? document.body)
                .backgroundColor,
          ),
        ).toBe(background);
        expect(
          await page.evaluate(
            () =>
              (window as Window & { __kovaPublicLoadingFlashes?: string[] })
                .__kovaPublicLoadingFlashes,
          ),
        ).toEqual([]);
        expect(runtimeErrors).toEqual([]);
      } finally {
        auth.release();
      }
    });
  }

  for (const destination of [
    {
      path: "/overview",
      chunk: /\/assets\/_slug-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/,
      layout: "overview",
    },
    {
      fromArticle: true,
      path: "/overview",
      chunk: /\/assets\/_slug-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/,
      layout: "overview",
    },
    {
      path: "/legal",
      chunk: /\/assets\/_slug-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/,
      layout: "public-shell",
    },
    {
      path: "/developers/docs",
      chunk: /\/assets\/developers\._docSlug-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/,
      layout: "public-shell",
    },
  ] as const) {
    const fromArticle = "fromArticle" in destination;
    test(`${destination.path}${fromArticle ? " from changelog" : ""} keeps its public shell while its real route chunk is held (${theme})`, async ({
      page,
    }) => {
      await fixture(page, theme, false);
      const runtimeErrors = captureRuntimeErrors(page);
      // Mobile hides the overview link. Exercise browser Back into the same
      // uncached route without loading its chunk before the barrier is set.
      const compactOverview =
        destination.path === "/overview" && page.viewportSize()!.width <= 1024;
      const backToOverview = compactOverview && !fromArticle;
      if (backToOverview) {
        await page.addInitScript(() => {
          if (location.pathname !== "/login") return;
          history.replaceState(null, "", "/overview");
          history.pushState(null, "", "/login");
        });
      }
      await page.goto("/login", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      if (compactOverview) {
        const header = page.getByRole("navigation", { name: "Public navigation" });
        await expect(header.getByRole("link", { name: "Open KovaGPT" })).toBeVisible();
        await expect(header.getByRole("link", { name: "Explore KovaGPT" })).toHaveCount(0);
      }
      if (fromArticle) {
        // This article links to /overview without
        // preloading the shared $slug route that /about would already have loaded.
        await page.goto("/changelog/introducing-kovagpt", { waitUntil: "domcontentloaded" });
        await waitForKovaHydration(page);
      }
      const held = barrier();
      let requests = 0;
      const handler = async (route: Route) => {
        requests += 1;
        await held.waiting;
        await route.fallback();
      };
      await page.route(destination.chunk, handler);
      await page.evaluate(() => {
        const flashes: string[] = [];
        Object.assign(window, { __kovaPublicChunkFlashes: flashes });
        const inspect = () => {
          for (const selector of [
            ".kova-startup-sidebar",
            "#kova-primary-navigation",
            ".kova-auth-authority-loading[open]",
          ]) {
            if (
              [...document.querySelectorAll(selector)].some(
                (element) =>
                  element.getClientRects().length > 0 &&
                  getComputedStyle(element).visibility !== "hidden",
              ) &&
              !flashes.includes(selector)
            )
              flashes.push(selector);
          }
        };
        new MutationObserver(inspect).observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["class", "style", "open", "hidden"],
        });
        const sample = () => {
          inspect();
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      let pendingHeader!: Awaited<ReturnType<typeof box>>;
      let pendingColors!: { shell: string; header: string; border: string };
      try {
        const link = (fromArticle ? page.locator("main") : page)
          .locator(`a[href="${destination.path}"]`)
          .first();
        if (destination.path !== "/overview") {
          const group = page
            .locator(".kova-footer-nav > div")
            .filter({ has: page.locator(`a[href="${destination.path}"]`) });
          const toggle = group.locator(".kova-footer-group-toggle");
          if (await toggle.isVisible()) await toggle.click();
        }
        if (backToOverview) {
          await expect(link).toBeHidden();
          await page.goBack();
        } else {
          await expect(link).toBeVisible();
          await link.click();
        }
        await expect.poll(() => requests).toBeGreaterThan(0);
        const pending = page.locator(`[data-kova-loading-destination="${destination.path}"]`);
        await expect(pending).toBeVisible();
        await expect(pending).toHaveAttribute(
          "data-kova-public-loading-layout",
          destination.layout,
        );
        await expect(pending.locator("[data-public-shell]")).toHaveCount(1);
        await expect(
          pending.locator(".kova-startup-sidebar, #kova-primary-navigation"),
        ).toHaveCount(0);
        const header = pending.locator(".kova-public-header");
        pendingHeader = await box(header);
        pendingColors = await header.evaluate((element) => ({
          shell: getComputedStyle(element.closest("[data-public-shell]")!).backgroundColor,
          header: getComputedStyle(element).backgroundColor,
          border: getComputedStyle(element).borderBottomWidth,
        }));
        if (destination.layout === "overview") expect(pendingColors.border).toBe("0px");
      } finally {
        held.release();
        if (!page.isClosed()) await page.unroute(destination.chunk, handler);
      }
      await expect(page.locator("[data-kova-loading-destination]")).toHaveCount(0);
      await expect(page).toHaveURL(destination.path);
      await expect(page.locator("main#main-content h1")).toBeVisible();
      const readyHeader = page.locator("[data-public-shell] .kova-public-header");
      sameBox(pendingHeader, await box(readyHeader), "public navigation");
      expect(
        await readyHeader.evaluate((element) => ({
          shell: getComputedStyle(element.closest("[data-public-shell]")!).backgroundColor,
          header: getComputedStyle(element).backgroundColor,
          border: getComputedStyle(element).borderBottomWidth,
        })),
      ).toEqual(pendingColors);
      expect(
        await page.evaluate(
          () =>
            (window as Window & { __kovaPublicChunkFlashes?: string[] }).__kovaPublicChunkFlashes,
        ),
      ).toEqual([]);
      expect(runtimeErrors).toEqual([]);
    });
  }

  test(`cold private entry keeps account data gated and shows Projects (${theme})`, async ({
    page,
  }) => {
    await fixture(page, theme, true, true, "plus");
    const auth = await holdAuth(page);
    const runtimeErrors = captureRuntimeErrors(page);
    let projectReads = 0;
    await page.route("**/_serverFn/**", (route) => {
      const name =
        resolveFixtureFunctionName(new URL(route.request().url()).pathname.split("/").at(-1)!) ??
        "";
      if (name.startsWith("listProjects_")) projectReads += 1;
      return route.fallback();
    });
    try {
      await page.goto("/projects", { waitUntil: "domcontentloaded" });
      await expect.poll(auth.requests).toBeGreaterThan(0);
      const gate = page.locator('dialog[aria-label="Checking account"][open]');
      await expect(gate).toBeVisible();
      await expect(page.locator("main#main-content")).toHaveCount(1);
      await expect(gate.locator('[data-kova-loading-destination="/projects"]')).toBeVisible();
      await expect(gate.locator("main h1")).toHaveText("Projects");
      await expect(gate.locator("main")).toHaveAttribute("data-project-view", "list");
      await expect(gate.locator(".kova-project-file-list")).toBeVisible();
      await expect(gate.locator("[data-kova-home-startup]")).toHaveCount(0);
      await expect(page.getByText("Composer review chat", { exact: true })).toBeHidden();
      expect(projectReads).toBe(0);
      const sidebar = gate.locator(".kova-startup-sidebar");
      if (page.viewportSize()!.width >= 1024) await expect(sidebar).toBeVisible();
      else await expect(sidebar).toBeHidden();
      const heading = await box(gate.locator("main h1"));
      auth.release();
      await waitForKovaHydration(page);
      await settledShell(page);
      await expect(
        page.getByRole("heading", { name: "Review project", exact: true }),
      ).toBeVisible();
      sameBox(heading, await box(page.locator("main h1")), "cold Projects heading");
      expect(runtimeErrors).toEqual([]);
    } finally {
      auth.release();
    }
  });

  test(`Library list keeps its toolbar and row layout through route and data loading (${theme})`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true, false, "plus");
    await page.addInitScript(() => localStorage.setItem("kova-library-view", "list"));
    const chunk = await holdDestinationChunk(page, "/library");
    const data = barrier();
    let listRequests = 0;
    await page.route("**/api/library/items**", async (route) => {
      listRequests += 1;
      await data.waiting;
      await route.fulfill({
        json: {
          items: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              user_id: owner,
              title: "Review note",
              item_type: "document",
              source: "manual",
              content_excerpt: "A saved note for layout verification.",
              file_name: "Review note",
              file_type: "text/plain",
              file_size: 42,
              folder_id: null,
              metadata: {},
              content_generation: "33333333-3333-4333-8333-333333333333",
              content_revision: 1,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
          cursor: null,
          hasMore: false,
        },
      });
    });
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await (await revealSidebar(page)).getByRole("link", { name: "Library", exact: true }).click();
      await expect.poll(chunk.requests).toBeGreaterThan(0);
      const loading = page.locator('[data-kova-loading-destination="/library"] main');
      await expect(loading).toBeVisible();
      const order = [
        { name: "Grid view", selected: "false" },
        { name: "List view", selected: "true" },
      ];
      expect(await viewOrder(loading)).toEqual(order);
      const toolbar = await box(loading.locator(".kova-file-toolbar"));
      const filters = await box(loading.locator(".kova-file-filters"));
      const toggle = await box(loading.locator(".kova-file-view-toggle"));
      const row = await box(loading.locator(".kova-file-row").first());
      const rowSurface = await fileRowSurface(loading.locator(".kova-file-row").first());
      await expect(loading.locator(".kova-file-row")).toHaveCount(6);
      await page.screenshot({ path: info.outputPath("library-route-loading.png") });
      chunk.release();
      await expect.poll(() => listRequests).toBeGreaterThan(0);
      await settledShell(page);
      const main = page.locator("main#main-content");
      await expect(
        main.locator('[role="status"][aria-labelledby="library-loading-title"]'),
      ).toBeVisible();
      sameBox(toolbar, await box(main.locator(".kova-file-toolbar")), "Library data toolbar");
      sameBox(toggle, await box(main.locator(".kova-file-view-toggle")), "Library data toggle");
      expect(await fileRowSurface(main.locator(".kova-file-row").first())).toEqual(rowSurface);
      data.release();
      await expect(main.getByRole("list", { name: "Library items" })).toContainText("Review note");
      expect(await viewOrder(main)).toEqual(order);
      sameBox(toolbar, await box(main.locator(".kova-file-toolbar")), "Library ready toolbar");
      sameBox(filters, await box(main.locator(".kova-file-filters")), "Library ready filters");
      sameBox(toggle, await box(main.locator(".kova-file-view-toggle")), "Library ready toggle");
      const readyRow = main.locator(".kova-file-row").first();
      const readyRowBox = await box(readyRow);
      sameBox(row, readyRowBox, "Library ready row", ["x", "y", "width"]);
      expect(await fileRowSurface(readyRow)).toEqual(rowSurface);
      // Unloaded metadata has no knowable line count. On a phone this fixture's
      // complete Saved + Modified text wraps; preserve that content and require
      // its height to come only from the row's unchanged spacing and children.
      await expect(readyRow).toContainText("Saved");
      await expect(readyRow).toContainText("Modified");
      expect(readyRowBox.height).toBeGreaterThanOrEqual(row.height - 1);
      const contentGeometry = await readyRow.evaluate((element) => {
        const style = getComputedStyle(element);
        const contentHeight = Math.max(
          ...Array.from(element.children, (child) => child.getBoundingClientRect().height),
        );
        const naturalHeight =
          contentHeight +
          parseFloat(style.paddingTop) +
          parseFloat(style.paddingBottom) +
          parseFloat(style.borderTopWidth) +
          parseFloat(style.borderBottomWidth);
        const name = element.querySelector<HTMLElement>(".kova-file-row-name")!;
        return {
          expectedHeight: Math.max(parseFloat(style.minHeight), naturalHeight),
          verticalOverflow: name.scrollHeight - name.clientHeight,
          horizontalOverflow: name.scrollWidth - name.clientWidth,
        };
      });
      expect(Math.abs(readyRowBox.height - contentGeometry.expectedHeight)).toBeLessThanOrEqual(1);
      expect(contentGeometry.verticalOverflow).toBeLessThanOrEqual(1);
      expect(contentGeometry.horizontalOverflow).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath("library-ready.png") });
    } finally {
      data.release();
      await chunk.cleanup();
    }
  });

  test(`Projects reserves its create action and list columns while loading (${theme})`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true, false, "plus");
    const chunk = await holdDestinationChunk(page, "/projects");
    const data = barrier();
    let listRequests = 0;
    await page.route("**/_serverFn/**", async (route) => {
      const name =
        resolveFixtureFunctionName(new URL(route.request().url()).pathname.split("/").at(-1)!) ??
        "";
      if (!name.startsWith("listProjects_")) return route.fallback();
      listRequests += 1;
      await data.waiting;
      return route.fallback();
    });
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await (
        await revealSidebar(page)
      )
        .getByRole("link", { name: "Projects", exact: true })
        .click();
      await expect.poll(chunk.requests).toBeGreaterThan(0);
      const loading = page.locator('[data-kova-loading-destination="/projects"] main');
      await expect(loading).toHaveAttribute("data-project-view", "list");
      const order = [
        { name: "List view", selected: "true" },
        { name: "Grid view", selected: "false" },
      ];
      expect(await viewOrder(loading)).toEqual(order);
      const create = await box(loading.locator(".kova-project-create"));
      const toolbar = await box(loading.locator(".kova-project-directory-toolbar"));
      const toggle = await box(loading.locator(".kova-file-view-toggle"));
      const columns = loading.locator(".kova-project-directory-columns");
      await expect(columns.locator("span")).toHaveText(["Name", "Access", "Last modified"]);
      chunk.release();
      await expect.poll(() => listRequests).toBeGreaterThan(0);
      await settledShell(page);
      const main = page.locator("main#main-content");
      const createButton = main.getByRole("button", { name: "New project", exact: true });
      await expect(createButton).toBeDisabled();
      await expect(
        main.locator('[role="status"][aria-labelledby="projects-loading-title"]'),
      ).toBeVisible();
      sameBox(create, await box(createButton), "Projects pending create action");
      sameBox(
        toolbar,
        await box(main.locator(".kova-project-directory-toolbar")),
        "Projects pending toolbar",
      );
      await page.screenshot({ path: info.outputPath("projects-data-loading.png") });
      data.release();
      await expect(
        main.getByRole("heading", { name: "Review project", exact: true }),
      ).toBeVisible();
      await expect(createButton).toBeEnabled();
      expect(await viewOrder(main)).toEqual(order);
      sameBox(create, await box(createButton), "Projects ready create action");
      sameBox(
        toolbar,
        await box(main.locator(".kova-project-directory-toolbar")),
        "Projects ready toolbar",
      );
      sameBox(toggle, await box(main.locator(".kova-file-view-toggle")), "Projects ready toggle");
      await expect(main.locator(".kova-project-directory-columns span")).toHaveText([
        "Name",
        "Access",
        "Last modified",
      ]);
      await page.screenshot({ path: info.outputPath("projects-ready.png") });
    } finally {
      data.release();
      await chunk.cleanup();
    }
  });

  test(`Scheduled tasks reserves quota, actions, search and filters until access is checked (${theme})`, async ({
    page,
  }, info) => {
    await fixture(page, theme, true, false, "plus");
    const chunk = await holdDestinationChunk(page, "/scheduled-tasks");
    const runtimeErrors = captureRuntimeErrors(page);
    const eligibility = barrier();
    let eligibilityRequests = 0;
    let offerRequests = 0;
    await page.route("**/_serverFn/**", async (route) => {
      const name =
        resolveFixtureFunctionName(new URL(route.request().url()).pathname.split("/").at(-1)!) ??
        "";
      if (name.startsWith("isScheduledTasksEligible_")) {
        eligibilityRequests += 1;
        await eligibility.waiting;
        return route.fulfill({
          json: { result: { eligible: true, executionAvailable: true }, context: {} },
        });
      }
      if (name.startsWith("listScheduledTaskOffers_")) {
        offerRequests += 1;
        // Unlike listScheduledTasks, this RPC returns an object containing
        // the two offer lists. The generic [] fixture crashes the ready page.
        return route.fulfill({ json: { result: { sent: [], received: [] }, context: {} } });
      }
      return route.fallback();
    });
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await (
        await revealSidebar(page)
      )
        .getByRole("link", { name: "Scheduled tasks", exact: true })
        .click();
      await expect.poll(chunk.requests).toBeGreaterThan(0);
      const loading = page.locator('[data-kova-loading-destination="/scheduled-tasks"] main');
      await expect(loading).toBeVisible();
      const header = await box(loading.locator("header"));
      const create = await box(loading.locator("button.spec400-primary"));
      const search = await box(loading.locator('input[placeholder="Search tasks"]'));
      const filters = await box(loading.locator('[aria-label="Task filters"]'));
      chunk.release();
      await expect.poll(() => eligibilityRequests).toBeGreaterThan(0);
      await settledShell(page);
      const main = page.locator("main#main-content");
      await expect(main.locator("[data-kova-task-loading-content]")).toBeVisible();
      const createButton = main.getByRole("button", { name: "New scheduled task", exact: true });
      await expect(createButton).toBeDisabled();
      await expect(main.getByRole("button", { name: "Refresh", exact: true })).toBeDisabled();
      await expect(main.locator('[aria-label="Task filters"] [role="tab"]')).toHaveCount(3);
      sameBox(header, await box(main.locator("header")), "Tasks access header");
      sameBox(create, await box(createButton), "Tasks access create action");
      sameBox(
        search,
        await box(main.locator('input[placeholder="Search tasks"]')),
        "Tasks access search",
      );
      sameBox(
        filters,
        await box(main.locator('[aria-label="Task filters"]')),
        "Tasks access filters",
      );
      await page.screenshot({ path: info.outputPath("scheduled-tasks-access-loading.png") });
      eligibility.release();
      await expect(main.locator("[data-kova-task-loading-content]")).toHaveCount(0);
      await expect(createButton).toBeEnabled();
      await expect.poll(() => offerRequests).toBeGreaterThan(0);
      await expect(main.getByText(/0 of 5 task slots used/)).toBeVisible();
      sameBox(header, await box(main.locator("header")), "Tasks ready header");
      sameBox(create, await box(createButton), "Tasks ready create action");
      sameBox(
        search,
        await box(main.getByRole("textbox", { name: "Search scheduled tasks", exact: true })),
        "Tasks ready search",
      );
      sameBox(
        filters,
        await box(main.getByRole("tablist", { name: "Task filters" })),
        "Tasks ready filters",
      );
      await page.screenshot({ path: info.outputPath("scheduled-tasks-ready.png") });
      expect(runtimeErrors).toEqual([]);
    } finally {
      eligibility.release();
      await chunk.cleanup();
    }
  });
}

if (process.env.KOVA_QUIZ_ENGINE) {
  for (const theme of ["light", "dark"] as const) {
    test(`five concurrent isolated chat starts (${theme})`, async ({
      browser,
      browserName,
      baseURL,
    }, info) => {
      test.setTimeout(120000);
      const sizes = [
        { width: 375, height: 812, touch: true, zoom: 1 },
        { width: 390, height: 844, touch: true, zoom: 1.25 },
        { width: 768, height: 1024, touch: true, zoom: 1 },
        { width: 1024, height: 768, touch: true, zoom: 1.5 },
        { width: 1440, height: 900, touch: false, zoom: 2 },
      ];
      const contexts = await Promise.all(
        sizes.map(({ width, height, touch }, i) =>
          browser.newContext({
            baseURL,
            viewport: { width, height },
            colorScheme: theme,
            hasTouch: touch,
            isMobile: browserName !== "firefox" && touch,
            serviceWorkers: "block",
            reducedMotion: i % 2 ? "reduce" : "no-preference",
            contrast: i % 2 ? "more" : "no-preference",
            forcedColors: i === 4 && browserName === "chromium" ? "active" : "none",
          }),
        ),
      );
      try {
        const pages = await Promise.all(
          contexts.map(async (ctx) => {
            const page = await ctx.newPage();
            await fixture(page, theme, true, true, "plus");
            return page;
          }),
        );
        const results = await Promise.all(
          pages.map(async (page, i) => {
            const errors = captureRuntimeErrors(page);
            const started = Date.now();
            await page.goto("/", { waitUntil: "domcontentloaded" });
            await waitForKovaHydration(page);
            const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
            await expect(input).toBeEditable({ timeout: 30000 });
            await expect(input).toBeVisible();
            const readyMs = Date.now() - started;
            await page.evaluate((zoom) => {
              document.documentElement.style.zoom = String(zoom);
            }, sizes[i].zoom);
            await input.fill("Local draft " + i);
            await expect(input).toHaveValue("Local draft " + i);
            await expect(input).toBeInViewport();
            expect(errors).toEqual([]);
            return { ...sizes[i], readyMs };
          }),
        );
        await info.attach("chat readiness", {
          body: JSON.stringify(results),
          contentType: "application/json",
        });
        console.log(JSON.stringify(results));
      } finally {
        await Promise.all(contexts.map((c) => c.close()));
      }
    });
  }
}
