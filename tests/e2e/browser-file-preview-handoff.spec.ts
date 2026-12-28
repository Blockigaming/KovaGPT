import { expect, test, type Page } from "@playwright/test";
import { png } from "../helpers/image-fixture.mjs";
import { coreFixture, reviewItems } from "./core-app-fixture";
import { owner } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const menuActions = ["Preview", "Rename", "Use in chat", "Copy link", "Share", "Delete"];
const csv = "date,product,quantity\n2026-12-18,Notebook,4\n2026-12-19,Pen,12";
const csvItem = {
  ...reviewItems[0],
  title: "December inventory",
  item_type: "upload",
  source: "upload",
  file_name: "inventory.csv",
  file_type: "text/csv",
  file_size: csv.length,
  content_text: csv,
  content_excerpt: csv,
};
const logItem = {
  ...reviewItems[1],
  title: "Build output",
  item_type: "upload",
  source: "upload",
  file_name: "kova-build.log",
  file_type: "text/plain",
  content_text: "Build started\nAll checks passed\n<script>neverExecute()</script>",
  content_excerpt: "Build started",
};

async function fileFixture(page: Page, theme: "light" | "dark") {
  await coreFixture(page, theme, "free", { preserveStorageOnReload: true });
  const details: string[] = [];
  const mutations: string[] = [];
  await page.route("**/api/library/items**", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      const item = [csvItem, logItem].find(
        (candidate) => candidate.id === url.searchParams.get("id"),
      );
      details.push(url.search);
      if (item && url.searchParams.get("history") === "1")
        return route.fulfill({
          json: {
            supported: true,
            versions: [
              { revision: 2, current: true, created_at: "2026-12-20T00:00:00Z" },
              { revision: 1, current: false, created_at: "2026-12-19T00:00:00Z" },
            ],
          },
        });

      return route.fulfill({
        status: item ? 200 : 404,
        json: item ?? { error: "Item unavailable" },
      });
    }
    const body = route.request().postDataJSON();
    if (body.operation === "list")
      return route.fulfill({ json: { items: [csvItem, logItem], cursor: null, hasMore: false } });
    mutations.push(String(body.operation));
    return route.fulfill({
      status: 503,
      json: { error: "Mutations are disabled in this review." },
    });
  });
  return { details, mutations };
}

for (const theme of ["light", "dark"] as const) {
  test(`Library image preview preserves the readable filename in ${theme}`, async ({ page }) => {
    await coreFixture(page, theme, "free");
    const image = png(120, 80, false);
    const item = {
      ...reviewItems[0],
      title: "clipboard.png",
      item_type: "image",
      source: "upload",
      file_name: "ff652b0b-5de8-4b86-885f-15fa4f946564.png",
      file_type: "image/png",
      file_url: `data:image/png;base64,${image.toString("base64")}`,
      file_size: image.length,
      content_text: null,
      content_excerpt: null,
    };
    await page.route("**/api/library/items**", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: item });
      if (route.request().postDataJSON()?.operation === "list")
        return route.fulfill({ json: { items: [item], cursor: null, hasMore: false } });
      return route.fulfill({ status: 503, json: { error: "Test fixture is read-only." } });
    });
    await page.goto("/library", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page
      .getByTitle(item.title, { exact: true })
      .filter({ has: page.locator("span") })
      .first()
      .click();
    const viewer = page.getByRole("dialog", { name: item.title, exact: true });
    await expect(viewer.getByRole("img", { name: item.title, exact: true })).toBeVisible();
    await viewer.getByLabel("Image menu").click();
    await expect(
      viewer.locator(".kova-reference-dropdown").getByText(item.title, { exact: true }),
    ).toBeVisible();
    await expect(viewer.getByText(item.file_name, { exact: true })).toHaveCount(0);
    await viewer.getByRole("button", { name: "Close image preview" }).click();
    await expect(viewer).toHaveCount(0);
  });

  test(`Library Use in chat attaches the saved CSV to a clean chat and opens a typed preview in ${theme}`, async ({
    page,
  }, testInfo) => {
    const { details, mutations } = await fileFixture(page, theme);
    await page.goto("/library", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page.evaluate(
      (id) => localStorage.setItem(`kova-draft-v2:user:${id}:__new__`, "Unrelated stale draft"),
      owner,
    );
    await page.getByRole("button", { name: `Actions for ${csvItem.title}`, exact: true }).click();
    await expect(page.getByRole("menuitem")).toHaveText(menuActions);
    await page.getByRole("menuitem", { name: "Use in chat", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await waitForKovaHydration(page);
    const composer = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await expect(composer).toHaveValue("");
    await expect(page.locator("[data-message-role]")).toHaveCount(0);
    const card = page.getByRole("button", { name: `Inspect ${csvItem.file_name}`, exact: true });
    await expect(card).toBeVisible();
    await expect(card.locator('[data-thumbnail-kind="table"]')).toBeVisible();
    await card.click();
    const preview = page.getByRole("dialog", { name: csvItem.file_name, exact: true });
    await expect(preview.locator('[data-file-preview-kind="table"]')).toBeVisible();
    await expect(preview.getByRole("columnheader", { name: "product", exact: true })).toBeVisible();
    await expect(preview.getByRole("cell", { name: "Notebook", exact: true })).toBeVisible();
    await expect(preview.getByRole("cell", { name: "12", exact: true })).toBeAttached();
    const size = await preview.boundingBox();
    expect(size).not.toBeNull();
    expect(size!.x).toBeGreaterThanOrEqual(-1);
    expect(size!.x + size!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    await page.screenshot({ path: testInfo.outputPath(`csv-preview-${theme}.png`) });
    await preview.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(preview).toHaveCount(0);
    await expect(composer).toHaveValue("");
    await page.getByRole("button", { name: "Attach", exact: true }).click();
    await expect(page.getByRole("button", { name: "Connect plugins", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Plugins", exact: true })).toHaveCount(0);
    expect(
      details.filter((query) => query.includes(`id=${csvItem.id}`)).length,
    ).toBeGreaterThanOrEqual(2);
    expect(details.every((query) => query.includes("generation="))).toBe(true);
    expect(mutations).toEqual([]);
  });

  test(`One click previews text files as continuous inert text in ${theme}`, async ({
    page,
  }, testInfo) => {
    const { mutations } = await fileFixture(page, theme);
    await page.goto("/library", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page
      .getByTitle(logItem.title, { exact: true })
      .filter({ has: page.locator("span") })
      .first()
      .click();
    const preview = page.getByRole("dialog", { name: logItem.title, exact: true });
    await expect(preview.locator('[data-file-preview-kind="text"]')).toBeVisible();
    await expect(preview.locator(".kova-reference-continuous-text")).toBeVisible();
    await expect(preview.locator(".kova-reference-continuous-text")).toContainText(
      "<script>neverExecute()</script>",
    );
    await expect(preview.locator(".kova-reference-continuous-text script")).toHaveCount(0);
    const bounds = (await preview.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    await preview.getByLabel("File options").click();
    await preview.getByRole("button", { name: "File info" }).click();
    await expect(preview.getByText(/text\/plain/)).toBeVisible();
    await preview.getByRole("button", { name: "Version history" }).click();
    await expect(preview.getByText(/Version 2 \(current\)/)).toBeVisible();
    await expect(preview.getByText(/Version 1/)).toBeVisible();
    await preview.getByRole("button", { name: "Add to Favorites" }).click();
    await expect(preview.getByRole("button", { name: "Remove from Favorites" })).toBeVisible();
    await preview.getByRole("button", { name: "Remove from Favorites" }).click();
    await expect(preview.getByRole("button", { name: "Add to Favorites" })).toBeVisible();
    const wrap = preview.getByRole("checkbox", { name: "Wrap lines", exact: true });
    // Expanded details and history can require scrolling inside the short menu.
    await wrap.scrollIntoViewIfNeeded();
    await expect(wrap).toBeInViewport();
    await wrap.uncheck();
    await expect(preview.locator(".kova-reference-continuous-text")).not.toHaveAttribute(
      "data-wrap",
      "true",
    );
    await wrap.check();
    await expect(preview.locator(".kova-reference-continuous-text")).toHaveAttribute(
      "data-wrap",
      "true",
    );
    await preview.getByLabel("File options").click();
    await page.screenshot({ path: testInfo.outputPath(`text-preview-${theme}.png`) });
    const close = preview.getByRole("button", { name: "Close preview", exact: true });
    await expect(close).toHaveCount(1);
    await expect(close).toBeInViewport();
    await close.click();
    await expect(preview).toHaveCount(0);
    expect(mutations).toEqual([]);
  });
}
