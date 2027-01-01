import { expect, test, type Page } from "@playwright/test";
import { coreFixture, reviewProject } from "./core-app-fixture";
import { owner } from "./actual-app-fixture";
import { resolveFixtureFunctionName } from "./server-function-fixture";
import { waitForKovaHydration } from "./hydration";

const actions = ["Preview", "Rename", "Use in chat", "Copy link", "Share", "Delete"];
async function projectsFixture(
  page: Page,
  theme: "light" | "dark",
  role: "owner" | "viewer" = "owner",
) {
  await coreFixture(page, theme, "free", { preserveStorageOnReload: true });
  const writes: string[] = [];
  const project = {
    ...reviewProject,
    role,
    owner_id: role === "owner" ? owner : "99999999-9999-4999-8999-999999999999",
    file_count: 1,
  };
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const name = (resolveFixtureFunctionName(id) ?? "").split("_")[0];
    if (
      /^(?:create|update|delete|move|pin|duplicate|accept|decline|invite|remove|revoke|setProjectArchived)/u.test(
        name,
      )
    ) {
      writes.push(name);
      return route.fulfill({
        status: 503,
        json: { error: "Mutations are not enabled in this fixture." },
      });
    }
    if (name === "listProjects") return route.fulfill({ json: { result: [project], context: {} } });
    if (name === "getProject") return route.fulfill({ json: { result: project, context: {} } });
    if (name === "listMembers")
      return route.fulfill({
        json: {
          result: [
            {
              user_id: owner,
              email: "member@example.invalid",
              role,
              created_at: project.created_at,
            },
          ],
          context: {},
        },
      });
    if (name === "listFiles")
      return route.fulfill({
        json: {
          result: [
            {
              id: "77777777-7777-4777-8777-777777777777",
              project_id: project.id,
              name: "Research.csv",
              mime_type: "text/csv",
              size_bytes: 24,
              kind: "file",
              created_at: project.created_at,
            },
          ],
          context: {},
        },
      });
    return route.fallback();
  });
  return { project, writes };
}

for (const theme of ["light", "dark"] as const) {
  test(`Project menus, preview, rename, Share and delete confirmation in ${theme}`, async ({
    page,
  }) => {
    const { project, writes } = await projectsFixture(page, theme);
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const menu = page.getByRole("button", { name: `Options for ${project.name}`, exact: true });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole("menuitem")).toHaveText(actions);
    await page.getByRole("menuitem", { name: "Preview", exact: true }).click();
    const preview = page.getByRole("dialog", { name: project.name, exact: true });
    await expect(preview).toBeVisible();
    await expect(preview.locator(".typed-file-stage")).toContainText("Research.csv");
    await expect(preview.locator(".typed-file-stage")).toContainText(project.system_prompt);
    // The preview's own close, in its header, replaces the dialog's corner one.
    await preview.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(preview).toHaveCount(0);

    await menu.click();
    await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
    const rename = page.getByRole("dialog", { name: "Rename project", exact: true });
    await expect(rename.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
      project.name,
    );
    await rename.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(rename).toHaveCount(0);

    await menu.click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    const deletion = page.getByRole("alertdialog", { name: "Delete this project?", exact: true });
    await expect(deletion).toBeVisible();
    await deletion.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(deletion).toHaveCount(0);

    await menu.click();
    await page.getByRole("menuitem", { name: "Share", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${project.id}\\?section=members$`));
    await expect(page.getByRole("textbox", { name: "Invite by email", exact: true })).toBeVisible();
    const detailMenu = page.getByRole("button", { name: "More project actions", exact: true });
    await detailMenu.click();
    await expect(page.getByRole("menuitem")).toHaveText(actions);
    await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
    // Settings is already mounted on the second Rename. This must still transfer
    // focus after the menu closes, without relying on a tab state change.
    await detailMenu.click();
    await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
    await detailMenu.click();
    await page.getByRole("menu").press("Escape");
    await expect(detailMenu).toBeFocused();
    expect(writes).toEqual([]);
  });

  test(`Project Use in chat clears the old draft and preserves the selected project in ${theme}`, async ({
    page,
  }) => {
    const { project, writes } = await projectsFixture(page, theme);
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.evaluate(
      (id) => localStorage.setItem(`kova-draft-v2:user:${id}:__new__`, "An unrelated old prompt"),
      owner,
    );
    await page.getByRole("button", { name: `Options for ${project.name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Use in chat", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await waitForKovaHydration(page);
    await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toHaveValue(
      "",
    );
    await expect(
      page
        .getByRole("button", { name: `Remove project ${project.name}`, exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await expect(page.locator("[data-message-role]")).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test(`Project member menus keep inaccessible mutations disabled in ${theme}`, async ({
    page,
  }) => {
    const { project, writes } = await projectsFixture(page, theme, "viewer");
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.getByRole("button", { name: `Options for ${project.name}`, exact: true }).click();
    await expect(page.getByRole("menuitem")).toHaveText(actions);
    for (const name of ["Rename", "Share", "Delete"])
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.goto(`/projects/${project.id}`, { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.getByRole("button", { name: "More project actions", exact: true }).click();
    await expect(page.getByRole("menuitem")).toHaveText(actions);
    for (const name of ["Rename", "Share", "Delete"])
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeDisabled();
    expect(writes).toEqual([]);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`Library grid stacks full previews above selection, metadata and actions (${theme})`, async ({
    page,
  }) => {
    await coreFixture(page, theme);
    await page.goto("/library", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.getByRole("button", { name: "Grid view", exact: true }).click();
    const cards = page.locator(".kova-file-grid .kova-file-card[data-library-item]");
    await expect(cards.first()).toBeVisible();
    for (const card of await cards.all()) {
      const open = (await card.locator(".kova-file-open").boundingBox())!;
      const footer = (await card.locator(".kova-file-card-footer").boundingBox())!;
      const action = (await card.getByRole("button", { name: /^Actions for / }).boundingBox())!;
      const meta = (await card.locator(".kova-file-metadata").boundingBox())!;
      expect(footer.y).toBeGreaterThanOrEqual(open.y + open.height - 1);
      expect(Math.abs(open.width - footer.width)).toBeLessThanOrEqual(1);
      expect(meta.x + meta.width).toBeLessThanOrEqual(action.x + 1);
      expect(action.x + action.width).toBeLessThanOrEqual(footer.x + footer.width + 1);
    }
  });
}
