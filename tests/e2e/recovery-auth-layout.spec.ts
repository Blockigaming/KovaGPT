import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { functionNames } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

async function capture(page: Page, info: TestInfo, name: string) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  await info.attach(name, {
    body: await page.screenshot({ animations: "disabled" }),
    contentType: "image/png",
  });
}

async function mockRead(page: Page, name: string, result: unknown) {
  await page.route("**/_serverFn/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if ((functionNames.get(id) ?? "").split("_")[0] !== name) return route.fallback();
    return route.fulfill({ json: { result, context: {} } });
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: onboarding Skip releases the composer despite failed persistence`, async ({
    page,
  }, info) => {
    await coreFixture(page, theme);
    await page.removeLocatorHandler(
      page.locator('[role="dialog"][data-state="open"]').filter({ hasText: "Welcome to KovaGPT" }),
    );
    await mockRead(page, "getOnboarding", { completed: false });
    let skipRequests = 0;
    await page.route("**/_serverFn/**", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
      if (!(functionNames.get(id) ?? "").startsWith("skipOnboarding_")) return route.fallback();
      skipRequests += 1;
      return route.fulfill({ status: 503, json: { error: "Synthetic persistence failure" } });
    });
    await page.goto("/");
    await waitForKovaHydration(page);
    const dialog = page.getByRole("dialog", { name: "Welcome to KovaGPT" });
    await expect(dialog).toBeVisible();
    await capture(page, info, `onboarding-${theme}`);
    await dialog.getByRole("button", { name: "Skip for now", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toBeFocused();
    await expect.poll(() => skipRequests).toBe(1);
  });

  test(`${theme}: password recovery cancel, stale completion and reopen reset state`, async ({
    page,
  }, info) => {
    await coreFixture(page, theme);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requests = 0;
    await page.route(
      /\/(?:auth\/v1\/recover|api\/auth\/recovery\/request)(?:\?|$)/,
      async (route) => {
        requests += 1;
        if (requests === 1) await pending;
        await route.fulfill({ json: {} });
      },
    );
    await page.goto("/auth?email=review%40example.invalid&mode=sign-in");
    await waitForKovaHydration(page);
    const trigger = page.getByRole("button", { name: "Forgot password?", exact: true });
    const password = page.locator("#kova-auth-page-password");
    await expect(password).toHaveAttribute("aria-invalid", "false");
    await trigger.click();
    await expect(password).toHaveAttribute("aria-invalid", "false");
    const dialog = page.getByRole("dialog", { name: "Reset your password", exact: true });
    const email = dialog.getByRole("textbox", { name: "Email", exact: true });
    await expect(email).toBeFocused();
    await email.fill("synthetic@example.invalid");
    await dialog.getByRole("button", { name: "Send reset link", exact: true }).click();
    await expect.poll(() => requests).toBe(1);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    // Reopening restores the login address, not the cancelled recovery draft.
    // The earlier request must not replace that new dialog state when it settles.
    await expect(email).toHaveValue("review@example.invalid");
    const finished = page.waitForResponse(
      /\/(?:auth\/v1\/recover|api\/auth\/recovery\/request)(?:\?|$)/,
    );
    release();
    await finished;
    await expect(email).toHaveValue("review@example.invalid");
    await expect(dialog.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
    await email.fill("synthetic@example.invalid");
    await dialog.getByRole("button", { name: "Send reset link", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    await expect(password).toHaveAttribute("aria-invalid", "false");
    await capture(page, info, `recovery-sent-${theme}`);
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(email).toHaveValue("review@example.invalid");
    await expect(email).toBeFocused();
    await capture(page, info, `recovery-reopened-${theme}`);
  });

  test(`${theme}: Memory autosaves additions and deletions and fits the viewport`, async ({
    page,
  }, info) => {
    await coreFixture(page, theme);
    const original = `Synthetic saved context. ${"LongUnbrokenMemoryContent".repeat(12)}`;
    let saved = original;
    let revision = 0;
    let writes = 0;
    const snapshot = () => ({
      text: saved,
      version: String(revision),
      sourceId: "55555555-5555-4555-8555-555555555555",
    });
    await page.route("**/api/memory?accountSummary=1", (route) =>
      route.fulfill({ json: snapshot() }),
    );
    await page.route("**/api/memory", (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      if (body.operation !== "save_account_summary") return route.fallback();
      expect(body.expectedVersion).toBe(String(revision));
      expect(typeof body.text).toBe("string");
      saved = body.text;
      revision += 1;
      writes += 1;
      return route.fulfill({ json: snapshot() });
    });
    await page.goto("/memory");
    await waitForKovaHydration(page);
    const editor = page.getByRole("textbox", { name: "Edit Kova's memory", exact: true });
    await expect(editor).toHaveValue(original);
    await expect(page.getByRole("heading", { name: "Kova's memory", exact: true })).toBeVisible();
    await expect(page.getByText("Search memories", { exact: true })).toHaveCount(0);
    await expect(page.getByText("How memory is used", { exact: true })).toBeVisible();
    const header = page.locator(".kova-memory-page .kova-page-header");
    const title = header.getByRole("heading", { name: "Memory", level: 1, exact: true });
    const icon = header.locator(".kova-page-icon");
    const originalViewport = page.viewportSize()!;
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(icon).toBeVisible();
      await expect(title).toBeVisible();
      const geometry = await header.evaluate((element) => {
        const headerBox = element.getBoundingClientRect();
        const titleBox = element.querySelector("h1")!.getBoundingClientRect();
        const iconBox = element.querySelector(".kova-page-icon")!.getBoundingClientRect();
        return {
          headingInset: Math.abs(titleBox.left - headerBox.left),
          trailingGap: iconBox.left - titleBox.right,
          rowOverlap:
            Math.min(titleBox.bottom, iconBox.bottom) - Math.max(titleBox.top, iconBox.top),
          iconOverflow: iconBox.right - headerBox.right,
        };
      });
      expect(geometry.headingInset).toBeLessThanOrEqual(1);
      expect(geometry.trailingGap).toBeGreaterThanOrEqual(0);
      expect(geometry.rowOverlap).toBeGreaterThan(0);
      expect(geometry.iconOverflow).toBeLessThanOrEqual(1);
      await capture(page, info, `memory-heading-${theme}-${viewport.width}`);
    }
    await page.setViewportSize(originalViewport);
    await capture(page, info, `memory-${theme}`);
    await editor.fill("I prefer concise answers. My project is a weather app.");
    await expect.poll(() => writes).toBe(1);
    await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
    await expect(page.getByText("Memory updated", { exact: true })).toBeVisible();
    await capture(page, info, `memory-edit-${theme}`);
    await page.reload();
    await waitForKovaHydration(page);
    await expect(editor).toHaveValue("I prefer concise answers. My project is a weather app.");
    await editor.fill("");
    await expect.poll(() => writes).toBe(2);
    await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
    await page.reload();
    await waitForKovaHydration(page);
    await expect(editor).toHaveValue("");
    await capture(page, info, `memory-cleared-${theme}`);
  });

  test(`${theme}: legal reading gutters and checkout actions remain separate`, async ({
    page,
  }, info) => {
    await coreFixture(page, theme);
    for (const path of ["/terms", "/privacy"]) {
      await page.goto(path);
      await waitForKovaHydration(page);
      const hero = page.locator(".legal-hero");
      await expect(hero).toBeVisible();
      const heading = await hero.locator("h1").boundingBox();
      expect(heading!.x).toBeGreaterThanOrEqual(16);
      expect(heading!.x + heading!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
      const mobileToc = page.locator(".legal-toc-mobile");
      if (await mobileToc.isVisible()) await mobileToc.locator("summary").click();
      await expect(page.locator(".legal-toc-list").first()).toHaveCSS("list-style-type", "none");
      await capture(page, info, `${path.slice(1)}-${theme}`);
    }
    await page.goto("/checkout/return?session_id=cs_test_0123456789abcdef0123456789abcdef");
    await waitForKovaHydration(page);
    await expect(
      page.getByRole("heading", { name: "Subscription verification pending", exact: true }),
    ).toBeVisible();
    const check = await page
      .getByRole("button", { name: "Check again", exact: true })
      .boundingBox();
    const back = await page
      .getByRole("link", { name: "Back to KovaGPT", exact: true })
      .boundingBox();
    expect(back!.y).toBeGreaterThanOrEqual(check!.y + check!.height + 16);
    await capture(page, info, `checkout-pending-${theme}`);
  });
}
