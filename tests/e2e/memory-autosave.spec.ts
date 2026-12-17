import { expect, test, type Page, type Route } from "@playwright/test";
import { fixture, owner } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

type Summary = { text: string; version: string; sourceId: string };

async function prepare(page: Page) {
  await fixture(page, "dark", true, false, "free");
  let summary: Summary = {
    text: "I prefer concise answers.",
    version: "memory-v1",
    sourceId: "11111111-1111-4111-8111-111111111111",
  };
  const pending: Route[] = [];
  let reads = 0;
  let failRefresh = false;
  await page.route("**/api/memory?accountSummary=1", (route) => {
    reads += 1;
    return failRefresh
      ? route.fulfill({ status: 503, json: { error: "Storage unavailable" } })
      : route.fulfill({ json: summary });
  });
  await page.route("**/api/memory", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers()["x-kova-owner"]).toBe(owner);
    pending.push(route);
  });
  await page.goto("/settings/memory");
  await waitForKovaHydration(page);
  await page.getByRole("link", { name: "Review and edit memory", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Edit Kova's memory", exact: true });
  await expect(editor).toHaveValue(summary.text);
  return {
    editor,
    pending,
    get reads() {
      return reads;
    },
    failRefresh() {
      failRefresh = true;
    },
    async accept(index: number) {
      const route = pending[index];
      const request = route.request().postDataJSON();
      expect(request.operation).toBe("save_account_summary");
      expect(request.expectedVersion).toBe(summary.version);
      summary = { ...summary, text: request.text, version: `memory-v${index + 2}` };
      await route.fulfill({ json: summary });
    },
  };
}

test("Back waits for autosave and preserves edits made while a previous save is pending", async ({
  page,
}) => {
  const { editor, pending, accept } = await prepare(page);
  await editor.fill("I prefer detailed answers.");
  // A browser traversal does not blur the editor or fire beforeunload.
  // Trigger it before the normal debounce can save the draft.
  await page.evaluate(() => window.history.back());
  await expect.poll(() => pending.length).toBe(1);
  await expect(editor).toBeVisible();
  expect(pending[0].request().postDataJSON().text).toBe("I prefer detailed answers.");

  await editor.fill("I prefer detailed answers with examples.");
  await accept(0);
  await expect.poll(() => pending.length).toBe(2);
  await expect(editor).toBeVisible();
  expect(pending[1].request().postDataJSON().text).toBe("I prefer detailed answers with examples.");
  await accept(1);
  // The Settings deep link opens a modal and replaces its URL with `/`.
  // Returning to that history entry restores the home route, not the modal.
  await expect(editor).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toBeVisible();
  await page.evaluate(() => window.history.forward());
  await expect(editor).toHaveValue("I prefer detailed answers with examples.");
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
});

test("failed navigation saves keep the draft available for retry", async ({ page }) => {
  const { editor, pending, accept } = await prepare(page);
  await editor.fill("My project is a weather app.");
  await page.evaluate(() => window.history.back());
  await expect.poll(() => pending.length).toBe(1);
  await pending[0].fulfill({ status: 503, json: { error: "Storage unavailable" } });
  const confirmation = page.getByRole("alertdialog", {
    name: "Leave without saving memory?",
    exact: true,
  });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Stay here", exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expect(editor).toHaveValue("My project is a weather app.");
  await page.getByRole("button", { name: "Retry saving", exact: true }).click();
  await expect.poll(() => pending.length).toBe(2);
  await accept(1);
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  await expect(editor).toHaveValue("My project is a weather app.");
});

test("background refresh keeps the single memory editor mounted and never replaces an unsaved draft", async ({
  page,
}) => {
  const state = await prepare(page);
  const { editor } = state;
  const original = await editor.elementHandle();
  const reads = state.reads;
  state.failRefresh();
  const response = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/memory?accountSummary=1") && response.status() === 503,
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await response;
  expect(state.reads).toBe(reads + 1);
  await expect(editor).toHaveValue("I prefer concise answers.");
  expect(await original!.evaluate((node) => node.isConnected)).toBe(true);
  const draft = "My project reference is https://example.invalid/" + "long-reference".repeat(30);
  await editor.fill(draft);
  await expect.poll(() => state.pending.length).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  expect(state.reads).toBe(reads + 1);
  await expect(editor).toHaveValue(draft);
  await expect(page.getByRole("region", { name: "Memory summary", exact: true })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Memory", exact: true })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await original!.evaluate((node) => node.isConnected)).toBe(true);
  await state.accept(0);
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  await expect(editor).toHaveValue(draft);
});

test("typing after a conflict reload starts survives its delayed response", async ({ page }) => {
  const { editor, pending } = await prepare(page);
  await editor.fill("My project is a weather app.");
  await expect.poll(() => pending.length).toBe(1);
  await pending[0].fulfill({ status: 409, json: { error: "Memory changed elsewhere" } });
  const reload = page.getByRole("button", {
    name: "Load latest summary (discard draft)",
    exact: true,
  });
  await expect(reload).toBeVisible();

  const reads: Route[] = [];
  const latest: Summary = {
    text: "I prefer concise answers with sources.",
    version: "memory-v2",
    sourceId: "11111111-1111-4111-8111-111111111111",
  };
  await page.route("**/api/memory?accountSummary=1", (route) => {
    reads.push(route);
  });
  await reload.click();
  await expect.poll(() => reads.length).toBe(1);
  const newerDraft = "My project is a weather app with live radar.";
  await editor.fill(newerDraft);
  const loaded = page.waitForResponse((response) =>
    response.url().endsWith("/api/memory?accountSummary=1"),
  );
  await reads[0].fulfill({ json: latest });
  await (await loaded).finished();
  // Let the completed fetch and its React render settle before checking preservation.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(editor).toHaveValue(newerDraft);
  await expect(reload).toBeVisible();
  expect(pending).toHaveLength(1);

  // A new explicit discard still applies the latest summary when no newer typing intervenes.
  await reload.click();
  await expect.poll(() => reads.length).toBe(2);
  await reads[1].fulfill({ json: latest });
  await expect(editor).toHaveValue(latest.text);
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
});
