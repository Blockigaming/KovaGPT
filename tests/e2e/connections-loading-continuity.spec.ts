import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { owner } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";
import { resolveFixtureFunctionName } from "./server-function-fixture";

// The built route, auth boundary, styles and controls are real. Only provider
// and account responses are fixtures; no provider authorization is started.
function barrier() {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  return { waiting, release };
}

async function connectionsFixture(page: Page, theme: "light" | "dark") {
  await coreFixture(page, theme, "plus");
  let providerReads = 0;
  await page.route("**/api/google/status", (route) => {
    providerReads += 1;
    return route.fulfill({
      json: {
        connected: false,
        configured: true,
        state: "disconnected",
        accounts: [],
        selectedConnectionId: null,
        selectionRevision: 0,
      },
    });
  });
  await page.route("**/api/integrations/accounts**", (route) => {
    providerReads += 1;
    return route.fulfill({
      json: { accounts: [], configuredProviders: [{ id: "notion" }, { id: "slack" }] },
    });
  });
  await page.route("**/api/finances/manage", (route) =>
    route.fulfill({ json: { configured: false, connections: [] } }),
  );
  await page.route("**/_serverFn/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const name = resolveFixtureFunctionName(id) ?? "";
    if (name.startsWith("getGitHubManagement_")) {
      providerReads += 1;
      return route.fulfill({
        json: {
          result: {
            configured: true,
            accounts: [],
            installations: [],
            repositories: [],
            health: "healthy",
          },
          context: {},
        },
      });
    }
    if (name.startsWith("listConnectorSubmissions_"))
      return route.fulfill({
        json: { result: { own: [], queue: [], reviewer: false }, context: {} },
      });
    return route.fallback();
  });
  return { providerReads: () => providerReads };
}

async function box(locator: Locator) {
  await locator.evaluate(() => document.fonts.ready);
  await expect(locator).toBeVisible();
  const result = await locator.boundingBox();
  expect(result).not.toBeNull();
  return result!;
}

async function waitForWorkspaceLayout(page: Page) {
  const shell = page.locator(".kova-app-shell:not(.kova-startup-shell)");
  await expect(shell).toHaveAttribute("data-sidebar-ready", "true");
  await shell.evaluate(async (element) => {
    await document.fonts.ready;
    let previous = "";
    let stableFrames = 0;
    while (stableFrames < 2) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const chrome = Array.from(element.querySelectorAll(".kova-sidebar, .kova-sidebar-rail"));
      const animating = chrome.some((node) =>
        node
          .getAnimations()
          .some(
            (animation) =>
              (animation.playState === "running" || animation.pending) &&
              animation.effect?.getComputedTiming().iterations !== Infinity,
          ),
      );
      const geometry = JSON.stringify(
        [element, ...chrome, element.querySelector(".kova-app-content")]
          .filter((node): node is Element => Boolean(node))
          .map((node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return [x, y, width, height];
          }),
      );
      stableFrames = !animating && geometry === previous ? stableFrames + 1 : 0;
      previous = geometry;
    }
  });
}

function sameBox(
  before: Awaited<ReturnType<typeof box>>,
  after: Awaited<ReturnType<typeof box>>,
  label: string,
  edges: readonly ("x" | "y" | "width" | "height")[] = ["x", "y", "width", "height"],
) {
  for (const edge of edges)
    expect(Math.abs(before[edge] - after[edge]), `${label} ${edge}`).toBeLessThanOrEqual(1);
}

function runtimeErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /hydration|server rendered html|did not match|uncaught|#418/iu.test(message.text())
    )
      errors.push(message.text());
  });
  return errors;
}

const destinations = [
  {
    search: "?connection_view=health",
    view: "health",
    title: "Connections",
    section: "A new way to manage your health",
  },
  {
    search: "?connection_view=finances",
    view: "finances",
    title: "Connections",
    section: "A new way to manage your finances",
  },
  { search: "?directory=submissions", view: "submissions", title: "Submissions" },
  { search: "?directory=guide", view: "guide", title: "Build for KovaGPT" },
  { search: "?plugin=gmail", view: "detail", title: "Gmail" },
] as const;

for (const theme of ["light", "dark"] as const) {
  test(`saved closed sidebar is respected before the Connections app scripts run (${theme})`, async ({
    page,
  }) => {
    await connectionsFixture(page, theme);
    await page.route("**/*", (route) =>
      route.request().resourceType() === "script" ? route.abort() : route.fallback(),
    );
    await page.goto("/apps?plugin=gmail", { waitUntil: "load" });
    await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "pending");
    await expect(page.locator("html")).toHaveAttribute("data-kova-startup-sidebar", "closed");
    const authority = page.locator('dialog[aria-label="Checking account"]');
    await expect(authority).toBeVisible();
    await expect(authority).toHaveAttribute("data-kova-auth-pending", "");
    await expect(authority).not.toHaveAttribute("open", "");
    await expect(authority.locator('[data-kova-loading-destination="/apps"]')).toBeVisible();
    await expect(authority.locator('[data-kova-connections-pending-view="detail"]')).toBeVisible();
    const startup = page.locator(".kova-startup-sidebar").first();
    await expect(startup).toBeAttached();
    await expect(startup).toHaveCSS("display", "none");
    // React streaming can retain a second shell in a hidden replacement
    // container while scripts are blocked. Only the destination on screen
    // may reserve a rail; hidden server payloads do not add another column.
    const rail = page.locator(".kova-startup-sidebar-rail").filter({ visible: true });
    if ((page.viewportSize()?.width ?? 1440) >= 1024) {
      await expect(rail).toHaveCount(1);
      await expect(rail).toBeVisible();
      expect((await box(rail)).width).toBe(60);
    } else await expect(rail).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("kova-sidebar-open"))).toBe("0");
  });

  test(`Connections keeps tabs and featured row positions while its route chunk is held (${theme})`, async ({
    page,
  }) => {
    await connectionsFixture(page, theme);
    const errors = runtimeErrors(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const held = barrier();
    let requests = 0;
    const chunk = /\/assets\/apps-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/;
    const handler = async (route: Route) => {
      requests += 1;
      await held.waiting;
      await route.fallback();
    };
    await page.route(chunk, handler);
    let pendingTabs!: Awaited<ReturnType<typeof box>>;
    let pendingRow!: Awaited<ReturnType<typeof box>>;
    let pendingSearch!: Awaited<ReturnType<typeof box>>;
    let pendingTitle!: Awaited<ReturnType<typeof box>>;
    try {
      await (
        await revealSidebar(page)
      )
        .getByRole("link", { name: "Connections", exact: true })
        .click();
      await expect.poll(() => requests).toBeGreaterThan(0);
      const pending = page.locator(
        '[data-kova-loading-destination="/apps"] [data-kova-connections-loading]',
      );
      await expect(pending).toBeVisible();
      await waitForWorkspaceLayout(page);
      await expect(pending.locator('[data-kova-connections-pending-view="all"]')).toBeVisible();
      await expect(
        pending.locator('[data-kova-pending-section="featured"] .spec400-plugin-card'),
      ).toHaveCount(4);
      await expect(pending.locator('[data-kova-pending-section="featured"] h2')).toHaveText(
        "Featured connections",
      );
      await expect(pending.locator(".kova-directory-build")).toHaveCSS("border-top-width", "0px");
      await expect(pending.getByText("Connected", { exact: true })).toHaveCount(1); // Tab only; no invented account status.
      pendingTabs = await box(pending.locator('[role="tablist"][aria-label="Connections"]'));
      pendingSearch = await box(pending.locator(".spec400-plugin-search"));
      pendingTitle = await box(pending.locator("h1"));
      pendingRow = await box(
        pending.locator('[data-kova-pending-section="featured"] .spec400-plugin-card').first(),
      );
      await expect(pending.locator('[role="tab"]').first()).toHaveCSS("font-weight", "600");
      if ((page.viewportSize()?.width ?? 1440) < 768) {
        expect(await pending.locator(".spec400-plugin-purpose").first().isVisible()).toBe(false);
        expect(
          (await box(pending.locator(".spec400-plugin-card-action").first())).height,
        ).toBeGreaterThanOrEqual(44);
      }
    } finally {
      held.release();
      await page.unroute(chunk, handler);
    }
    await expect(page.locator("[data-kova-connections-loading]")).toHaveCount(0);
    const ready = page.locator('main[data-ui-reference="kova.connections.directory"]');
    await waitForWorkspaceLayout(page);
    await expect(ready.locator("#plugins-featured-title")).toBeVisible();
    sameBox(pendingTitle, await box(ready.locator("h1")), "directory title");
    sameBox(
      pendingTabs,
      await box(ready.locator('[role="tablist"][aria-label="Connections"]')),
      "directory tabs",
    );
    sameBox(pendingSearch, await box(ready.locator(".spec400-plugin-search")), "directory search");
    sameBox(
      pendingRow,
      await box(
        ready.locator('[aria-labelledby="plugins-featured-title"] .spec400-plugin-card').first(),
      ),
      "featured row",
    );
    expect(errors).toEqual([]);
  });

  for (const destination of destinations) {
    test(`Connections ${destination.view} deep link keeps its own surface during delayed auth (${theme})`, async ({
      page,
    }) => {
      const fixture = await connectionsFixture(page, theme);
      const errors = runtimeErrors(page);
      const auth = barrier();
      let requests = 0;
      await page.route("**/auth/v1/user", async (route) => {
        requests += 1;
        await auth.waiting;
        await route.fallback();
      });
      await page.addInitScript(
        ({ owner, expected }) => {
          sessionStorage.setItem(
            `kova-plugin-list:v2:user:${owner}`,
            JSON.stringify({ connectionFilter: "connected", query: "Private saved filter" }),
          );
          const flashes: string[] = [];
          Object.assign(window, { __kovaConnectionLoadingFlashes: flashes });
          const inspect = () => {
            for (const element of document.querySelectorAll<HTMLElement>(
              "[data-kova-connections-pending-view]",
            )) {
              if (
                element.getClientRects().length &&
                getComputedStyle(element).visibility !== "hidden" &&
                element.dataset.kovaConnectionsPendingView !== expected
              )
                flashes.push(element.dataset.kovaConnectionsPendingView ?? "unknown");
            }
          };
          new MutationObserver(inspect).observe(document, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["hidden", "style", "open"],
          });
          const frame = () => {
            inspect();
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        },
        { owner, expected: destination.view },
      );
      let heading!: Awaited<ReturnType<typeof box>>;
      let tabs: Awaited<ReturnType<typeof box>> | null = null;
      try {
        await page.goto(`/apps${destination.search}`, { waitUntil: "domcontentloaded" });
        await expect.poll(() => requests).toBeGreaterThan(0);
        await waitForKovaHydration(page);
        const pending = page.locator("[data-kova-connections-loading]:visible");
        await expect(pending).toHaveCount(1);
        await expect(pending.locator("h1")).toHaveText(destination.title);
        await expect(
          pending.locator(`[data-kova-connections-pending-view="${destination.view}"]`),
        ).toBeVisible();
        expect(fixture.providerReads()).toBe(0);
        await expect(pending.locator(".kova-directory-rows")).toHaveCount(0);
        await expect(pending.locator('input[value="Private saved filter"]')).toHaveCount(0);
        heading = await box(pending.locator("h1"));
        if ("section" in destination) {
          await expect(
            pending.locator("h2").filter({ hasText: destination.section }),
          ).toBeVisible();
          await expect(
            pending.locator('[role="tablist"][aria-label="Connections"] [aria-selected="true"]'),
          ).toHaveText(destination.view === "health" ? "Health" : "Finances");
          await expect(pending.locator(".spec400-plugin-search")).toHaveCount(0);
          tabs = await box(pending.locator('[role="tablist"][aria-label="Connections"]'));
        }
      } finally {
        auth.release();
      }
      await expect(page.locator("[data-kova-connections-loading]")).toHaveCount(0);
      const ready = page.locator("main#main-content");
      await waitForWorkspaceLayout(page);
      await expect(ready).toHaveCount(1);
      await expect(ready.locator("h1")).toHaveText(destination.title);
      sameBox(heading, await box(ready.locator("h1")), "destination heading", ["x", "y", "height"]);
      if (tabs)
        sameBox(
          tabs,
          await box(ready.locator('[role="tablist"][aria-label="Connections"]')),
          "destination tabs",
        );
      expect(
        await page.evaluate(
          () =>
            (window as typeof window & { __kovaConnectionLoadingFlashes: string[] })
              .__kovaConnectionLoadingFlashes,
        ),
      ).toEqual([]);
      expect(
        await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  }
}
