import { test, expect } from "@playwright/test";
import { waitForKovaHydration } from "./hydration";
import { coreFixture, reviewProject } from "./core-app-fixture";

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: projects search and views work at responsive widths`, async ({ page }) => {
    await coreFixture(page, theme);
    await page.goto("/projects");
    await waitForKovaHydration(page);
    const main = page.getByRole("main");
    const search = main.getByRole("textbox", { name: "Search projects", exact: true });
    const project = main.getByText(reviewProject.name, { exact: true });
    const list = main.getByRole("button", { name: "List view", exact: true });
    const grid = main.getByRole("button", { name: "Grid view", exact: true });
    const verifyDirectory = async () => {
      await expect(project).toBeVisible();
      await search.fill("No matching project name");
      await expect(main.getByText("No matches", { exact: true })).toBeVisible();
      await expect(project).toHaveCount(0);
      await search.clear();
      await expect(project).toBeVisible();
      await grid.click();
      await expect(grid).toHaveAttribute("aria-pressed", "true");
      await expect(project).toBeVisible();
      await list.click();
      await expect(list).toHaveAttribute("aria-pressed", "true");
      await expect(project).toBeVisible();
    };
    await verifyDirectory();
    if (page.viewportSize()!.width < 1024) {
      await page.setViewportSize({ width: 1024, height: 768 });
      await verifyDirectory();
    }

    await page.goto(`/projects/${reviewProject.id}`);
    await waitForKovaHydration(page);
    await page.getByRole("tab", { name: "Context", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Project instructions", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".kova-project-instructions textarea")).toBeVisible();
  });
}

test.describe("projects and library workspaces", () => {
  test.beforeEach(async ({ page }) => {
    await coreFixture(page, "dark");
  });
  test("projects overview desktop and mobile controls render", async ({ page }) => {
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const signInGate = page.getByRole("heading", { name: /sign in to use projects/i }).first();
    const projectsHeading = page.getByRole("heading", { name: /^projects$/i }).first();
    await expect(projectsHeading).toBeVisible();
    if (await signInGate.isVisible().catch(() => false)) {
      await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();
      return;
    }

    await expect(projectsHeading).toBeVisible();
    await expect(page.getByRole("button", { name: /new project/i }).first()).toBeVisible();
    await expect(page.getByRole("textbox", { name: /search projects/i }).first()).toBeVisible();
  });

  test("library grid/list/search and dark mode render", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kova-theme-mode", "dark"));
    await page.goto("/library", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(page.getByRole("heading", { name: /library/i }).first()).toBeVisible();
    const guestState = page.getByRole("heading", {
      name: "Saved in this browser",
      exact: true,
    });
    const librarySearch = page.getByRole("textbox", { name: /search library/i }).first();
    await expect(guestState.or(librarySearch).first()).toBeVisible();
    if (await guestState.isVisible().catch(() => false)) {
      await expect(page.getByText("Nothing saved in this browser")).toBeVisible();
      await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();
      return;
    }
    await expect(librarySearch).toBeVisible();
    await page.getByRole("button", { name: /list view/i }).click();
    await expect(page.getByRole("button", { name: /grid view/i })).toBeVisible();
  });

  test("project tabs and instructions surface are reachable", async ({ page }) => {
    await page.goto(`/projects/${reviewProject.id}`, { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.getByRole("tab", { name: "Context", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Project instructions", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".kova-project-instructions textarea")).toBeVisible();
  });
});
