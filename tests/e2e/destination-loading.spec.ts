import { expect, test, type Page, type Route } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { revealSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

async function geometry(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const bounds = (element: Element | null) => {
      const box = element?.getBoundingClientRect();
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    };
    const main = document.querySelector("main#main-content")!;
    const header = document.querySelector(".kova-app-content > .kova-topbar");
    const headerBox = bounds(header);
    return {
      heading: bounds(main.querySelector("h1"))!,
      summary: bounds(main.querySelector(".kova-memory-summary-surface")),
      header:
        header && headerBox && headerBox.height > 0
          ? {
              box: headerBox,
              title: header.querySelector(".spec400-mobile-page-title")?.textContent,
              divider: getComputedStyle(header).borderBottomWidth,
            }
          : null,
    };
  });
}

for (const [path, title] of [
  ["/library", "Library"],
  ["/projects", "Projects"],
  ["/memory", "Memory"],
] as const) {
  test(`${title}: route loading keeps the destination visible until its page is ready`, async ({
    page,
  }, info) => {
    await fixture(page, "dark", true, false, "plus");
    await page.route("**/api/memory?accountSummary=1", (route) =>
      route.fulfill({
        json: { text: "I prefer concise answers.", version: "memory-v1", sourceId: null },
      }),
    );
    let release!: () => void;
    let requests = 0;
    const chunk = new RegExp(`/assets/${path.slice(1)}-[A-Za-z0-9_-]{8}\\.js(?:\\?.*)?$`);
    const shellChunk = /\/assets\/AppShell-[A-Za-z0-9_-]{8}\.js(?:\?.*)?$/;
    const loaded = new Promise<void>((resolve) => (release = resolve));
    const holdChunk = async (route: Route) => {
      if (chunk.test(route.request().url())) requests += 1;
      await loaded;
      await route.fallback();
    };
    await page.route(chunk, holdChunk);
    await page.route(shellChunk, holdChunk);
    const loading = page.locator(`[data-kova-loading-destination="${path}"]`);
    let pendingGeometry!: Awaited<ReturnType<typeof geometry>>;
    try {
      await page.goto(path === "/memory" ? "/settings/memory" : "/", {
        waitUntil: "domcontentloaded",
      });
      await waitForKovaHydration(page);
      if (path === "/memory")
        await page.getByRole("link", { name: "Review and edit memory", exact: true }).click();
      else
        await (await revealSidebar(page)).getByRole("link", { name: title, exact: true }).click();
      await expect.poll(() => requests).toBeGreaterThan(0);
      await expect(loading).toBeVisible();
      await expect(loading).toHaveAttribute("aria-busy", "true");
      await expect(loading.locator("main h1")).toHaveText(title);
      await expect(loading.locator("[inert]")).toHaveCount(1);
      await expect(page.locator(".kova-startup-sidebar")).toHaveCount(1);
      await expect(page.locator("[data-kova-home-startup]")).toHaveCount(0);
      await expect(page.locator('dialog[aria-label="Checking account"][open]')).toHaveCount(0);
      expect(
        await loading.locator("main h1").evaluate((heading) => {
          const box = heading.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          const surface = heading.closest("[data-kova-loading-destination]");
          return top !== null && surface?.contains(top);
        }),
      ).toBe(true);
      pendingGeometry = await geometry(page);
      await page.screenshot({ path: info.outputPath("destination-loading.png") });
    } finally {
      release();
      await page.unroute(chunk, holdChunk);
      await page.unroute(shellChunk, holdChunk);
    }
    await expect(loading).toHaveCount(0);
    await expect(page.locator("main#main-content")).toHaveCount(1);
    await expect(
      page.getByRole("main").getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    if (path === "/memory") {
      await expect(
        page.getByRole("textbox", { name: "Edit Kova's memory", exact: true }),
      ).toHaveValue("I prefer concise answers.");
    }
    expect(
      await page.locator("html").evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
    const readyGeometry = await geometry(page);
    for (const edge of ["x", "y", "width", "height"] as const)
      expect(
        Math.abs(pendingGeometry.heading[edge] - readyGeometry.heading[edge]),
        `${title} heading ${edge}`,
      ).toBeLessThanOrEqual(1);
    if (page.viewportSize()!.width < 1024) {
      expect(pendingGeometry.header?.title).toBe("KovaGPT");
      expect(readyGeometry.header?.title).toBe(pendingGeometry.header?.title);
      expect(pendingGeometry.header?.divider).toBe("1px");
      expect(readyGeometry.header?.divider).toBe(pendingGeometry.header?.divider);
      expect(readyGeometry.header?.box).toEqual(pendingGeometry.header?.box);
    }
    if (path === "/memory") {
      expect(pendingGeometry.summary).not.toBeNull();
      expect(readyGeometry.summary).not.toBeNull();
      for (const edge of ["x", "y", "width", "height"] as const)
        expect(
          Math.abs(pendingGeometry.summary![edge] - readyGeometry.summary![edge]),
          `Memory summary ${edge}`,
        ).toBeLessThanOrEqual(1);
      const timers = page.getByRole("button", { name: "Timers", exact: true });
      await expect(timers).toBeInViewport({ ratio: 1 });
      await timers.click();
      await expect(page.getByRole("region", { name: "Timer controls", exact: true })).toBeVisible();
      await timers.click();
      await expect(page.getByRole("region", { name: "Timer controls", exact: true })).toBeHidden();
    }
    await page.screenshot({ path: info.outputPath("destination-ready.png") });
  });
}
