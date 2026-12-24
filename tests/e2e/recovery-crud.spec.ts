import { expect, test, type Page } from "@playwright/test";
import { recoveryCrudFixture, createdProjectId } from "./recovery-crud-fixture";
import { waitForKovaHydration } from "./hydration";
import { coreFixture } from "./core-app-fixture";
import { owner } from "./actual-app-fixture";
import {
  applyWorkSyncPage,
  createWorkSyncState,
  workSyncStorageKey,
} from "../../src/lib/work-sync-state";

async function openProjects(page: Page) {
  await page.goto("/projects");
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
}
async function projectMenu(page: Page, name: string, action: string) {
  await page.getByRole("button", { name: `Options for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}
async function libraryDelete(page: Page) {
  await page.getByRole("button", { name: "Actions for Release notes", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  return page.getByRole("alertdialog", {
    name: "Delete “Release notes” permanently?",
    exact: true,
  });
}

test("review-only Project create and rename preserve failed drafts, then delete safely", async ({
  page,
}) => {
  const state = await recoveryCrudFixture(page);
  await openProjects(page);
  await page.getByRole("button", { name: "New project", exact: true }).first().click();
  const create = page.getByRole("dialog", { name: "New project", exact: true });
  await create.getByLabel("Name", { exact: true }).fill("Synthetic recovery project");
  await create.getByLabel("Description (optional)").fill("Review-only draft retained on error");
  await create.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(state.calls).toHaveLength(0);
  await page.getByRole("button", { name: "New project", exact: true }).first().click();
  await expect(create.getByLabel("Name", { exact: true })).toHaveValue(
    "Synthetic recovery project",
  );
  state.failNext.add("createProject");
  await create.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(create.getByRole("alert")).toContainText("Could not confirm project creation");
  await expect(create.getByLabel("Name", { exact: true })).toHaveValue(
    "Synthetic recovery project",
  );
  await expect(create.getByLabel("Description (optional)")).toHaveValue(
    "Review-only draft retained on error",
  );
  await expect(
    create.getByRole("button", { name: "Retry create project", exact: true }),
  ).toBeDisabled();
  await create
    .getByRole("checkbox", {
      name: "I checked Projects and want to retry creating this project.",
      exact: true,
    })
    .check();
  await create.getByRole("button", { name: "Retry create project", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${createdProjectId}$`));
  expect(state.projects.some((project) => project.id === createdProjectId)).toBe(true);

  await openProjects(page);
  await projectMenu(page, "Synthetic recovery project", "Rename");
  const rename = page.getByRole("dialog", { name: "Rename project", exact: true });
  await rename.locator("input").fill("Renamed recovery project");
  await rename.locator("textarea").fill("Edited review-only description");
  state.failNext.add("updateProject");
  await rename.getByRole("button", { name: "Save project", exact: true }).click();
  await expect(rename.getByRole("button", { name: "Save project", exact: true })).toBeEnabled();
  await expect(rename.locator("input")).toHaveValue("Renamed recovery project");
  await expect(rename.locator("textarea")).toHaveValue("Edited review-only description");
  await rename.getByRole("button", { name: "Save project", exact: true }).click();
  await expect(rename).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Options for Renamed recovery project", exact: true }),
  ).toBeVisible();
  await projectMenu(page, "Renamed recovery project", "Delete");
  const confirmation = page.getByRole("alertdialog", { name: "Delete this project?" });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(state.calls.filter((call) => call.operation === "deleteProject")).toHaveLength(0);
  state.failNext.add("deleteProject");
  await projectMenu(page, "Renamed recovery project", "Delete");
  await confirmation.getByRole("button", { name: "Delete project", exact: true }).click();
  await expect
    .poll(() => state.calls.filter((call) => call.operation === "deleteProject").length)
    .toBe(1);
  await expect(
    page.getByRole("button", { name: "Options for Renamed recovery project", exact: true }),
  ).toBeEnabled();
  await projectMenu(page, "Renamed recovery project", "Delete");
  await confirmation.getByRole("button", { name: "Delete project", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Options for Renamed recovery project", exact: true }),
  ).toHaveCount(0);
  expect(state.projects.some((project) => project.id === createdProjectId)).toBe(false);
  expect(state.calls.map((call) => call.operation)).toEqual([
    "createProject",
    "createProject",
    "updateProject",
    "updateProject",
    "deleteProject",
    "deleteProject",
  ]);
});

test("review-only Library preview, delete cancellation and failed-delete retry", async ({
  page,
}) => {
  const state = await recoveryCrudFixture(page);
  await page.goto("/library");
  await waitForKovaHydration(page);
  await page.getByRole("button", { name: /^Release notes(?:\s|$)/ }).click();
  const preview = page.getByRole("dialog", { name: "Release notes", exact: true });
  await expect(preview.locator('[data-file-preview-kind="text"]')).toBeVisible();
  await expect(preview.locator(".kova-reference-continuous-text")).toContainText(
    "Synthetic review content. No account records are included.",
  );
  const bounds = await preview.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await preview.getByRole("button", { name: "Close preview", exact: true }).click();
  await expect(preview).toHaveCount(0);
  await (await libraryDelete(page)).getByRole("button", { name: "Cancel", exact: true }).click();
  expect(state.calls).toHaveLength(0);
  state.failNext.add("deleteLibraryItem");
  await (
    await libraryDelete(page)
  )
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page.getByText("Could not delete this Library item. Please try again.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Release notes(?:\s|$)/ })).toBeVisible();
  expect(state.items).toHaveLength(2);
  await (
    await libraryDelete(page)
  )
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect.poll(() => state.items.length).toBe(1);
  await expect(page.getByRole("button", { name: /^Release notes(?:\s|$)/ })).toHaveCount(0);
  expect(state.calls.map((call) => call.operation)).toEqual([
    "deleteLibraryItem",
    "deleteLibraryItem",
  ]);
});

test("a missing Work sync chunk keeps rejected Library deletion recoverable", async ({
  page,
}, info) => {
  await coreFixture(page, "dark", "plus", { preserveStorageOnReload: true });
  const id = "55555555-5555-4555-8555-555555555555";
  const task = {
    id,
    objective: "Recovery Work item",
    context: "An acknowledged account item must survive a rejected deletion.",
    steps: [],
    deliverables: [],
    status: "planning",
    createdAt: 1,
    updatedAt: 1,
  };
  const state = applyWorkSyncPage(createWorkSyncState(owner, {}), {
    savedRecords: [
      {
        id,
        kind: "task",
        title: task.objective,
        payload: task,
        revision: 1,
        syncVersion: 1,
        deletedAt: null,
      },
    ],
    recentItems: [],
    nextCursor: 1,
    currentVersion: 1,
    hasMore: false,
  });
  const key = workSyncStorageKey(owner);
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
    },
    { key, state },
  );
  let writes = 0;
  let blocked = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/work/") && request.method() !== "GET") {
      writes += 1;
    }
  });
  await page.route(/\/assets\/WorkSyncStatus-[^/?]+\.js(?:\?|$)/, (route) => {
    blocked += 1;
    return route.fulfill({
      status: 503,
      contentType: "application/javascript",
      headers: { "Cache-Control": "no-store" },
      body: "",
    });
  });
  await page.goto("/library");
  await waitForKovaHydration(page);
  const recovery = page.getByRole("alert", { name: "Work sync recovery", exact: true });
  await expect(recovery).toHaveCount(1);
  await expect(recovery).toBeVisible();
  expect(blocked).toBeGreaterThan(0);
  const item = page.getByRole("button", { name: /^Recovery Work item(?:\s|$)/ });
  await expect(item).toBeVisible();
  const before = await page.evaluate((key) => localStorage.getItem(key), key);
  await page.getByRole("button", { name: "Actions for Recovery Work item", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Delete “Recovery Work item” permanently?", exact: true })
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page.getByText("Work item could not be deleted. Retry Work sync and try again.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(item).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(before);
  expect(writes).toBe(0);
  await recovery.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(recovery.getByRole("button", { name: "Trying again…", exact: true })).toBeDisabled();
  await expect(recovery.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
  await expect(recovery).toHaveCount(1);
  await expect(item).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(before);
  expect(writes).toBe(0);
  const newTab = recovery.getByRole("link", { name: "Open Work in a new tab", exact: true });
  await expect(newTab).toHaveAttribute("href", "/work");
  await expect(newTab).toHaveAttribute("rel", "noopener noreferrer");
  await expect(recovery).toContainText("keep this draft tab open when opening a new one");
  for (const close of await page.getByRole("button", { name: "Close toast", exact: true }).all()) {
    if (await close.isVisible()) await close.click();
  }
  await page.screenshot({
    path: info.outputPath("work-chunk-recovery.png"),
    animations: "disabled",
  });
  await page.goto("/work");
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Work", exact: true }),
  ).toBeVisible();
  await expect(recovery).toHaveCount(1);
  await expect(recovery).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(before);
  expect(writes).toBe(0);
});
