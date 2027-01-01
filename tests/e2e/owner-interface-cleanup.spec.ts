import {
  confirmChatDeletionIfDrawer,
  expectTaskToolbar,
  revealContinueWorking,
  revealSidebar,
} from "./current-ui";
import { test, expect, type Page } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { functionNames } from "./actual-app-fixture";
import { resolveFixtureFunctionName } from "./server-function-fixture";
import { waitForKovaHydration } from "./hydration";
async function contained(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
}
async function visit(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
}
test.beforeEach(async ({ page }) => {
  await coreFixture(page, "dark");
});
test("Projects filters, full-width cards, and appearance controls", async ({ page }) => {
  await visit(page, "/projects");
  for (const name of ["All projects", "My projects", "Shared with me"]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    expect(
      await button.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius)),
    ).toBeGreaterThanOrEqual(20);
  }
  await page.getByRole("button", { name: "Grid view", exact: true }).click();
  const grid = page.locator(".kova-file-grid").last();
  await expect(grid).toBeVisible();
  const card = grid.locator(".kova-project-file").first();
  const bounds = await grid.boundingBox(),
    cardBounds = await card.boundingBox();
  expect(cardBounds!.width / bounds!.width).toBeGreaterThan(0.95);
  await page
    .getByRole("button", { name: /new project/i })
    .first()
    .click();
  await expect(page.getByRole("group", { name: "Project appearance" })).toBeVisible();
  await page.getByRole("button", { name: "Use 🚀", exact: true }).click();
  await expect(page.getByLabel("Custom project emoji")).toHaveValue("🚀");
  await expect(page.getByLabel("Upload logo", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Upload background", { exact: true })).toBeVisible();
  await contained(page);
});
test("Library removes secondary panels and equalizes toolbar controls", async ({ page }) => {
  await visit(page, "/library");
  await expect(page.getByRole("heading", { name: "Library", exact: true }).first()).toBeVisible();
  await expect(page.getByText("Chat Trash", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Shared chats", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Folders", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Move to folder" })).toHaveCount(0);
  const search = await page
    .getByRole("textbox", { name: "Search Library", exact: true })
    .boundingBox();
  const star = await page
    .getByRole("button", { name: "Show favorites", exact: true })
    .boundingBox();
  expect(Math.abs(search!.height - star!.height)).toBeLessThanOrEqual(1);
  expect(star!.height).toBeGreaterThanOrEqual(44);
  await contained(page);
});
test("Scheduled task editor is compact and consistently rounded", async ({ page }) => {
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if ((resolveFixtureFunctionName(id) ?? "").startsWith("isScheduledTasksEligible_"))
      return route.fulfill({
        json: { result: { eligible: true, executionAvailable: true }, context: {} },
      });
    return route.fallback();
  });
  await visit(page, "/scheduled-tasks");
  // The inert loading toolbar has the same placeholder. Wait for the interactive
  // controls before measuring, including when eligibility resolves after hydration.
  const create = page.getByRole("button", { name: "New scheduled task", exact: true });
  const search = page.getByRole("textbox", { name: "Search scheduled tasks", exact: true });
  const filter = page.getByRole("tablist", { name: "Task filters", exact: true });
  await expect(create).toBeEnabled();
  await expect(search).toBeVisible();
  await expect(search).toBeEditable();
  await expect(filter).toBeVisible();
  await expect
    .poll(async () => {
      const [input, tabs] = await Promise.all([search.boundingBox(), filter.boundingBox()]);
      return input && tabs && input.height > 0 && tabs.height > 0
        ? Math.abs(input.height - tabs.height)
        : Infinity;
    })
    .toBeLessThanOrEqual(1);
  await expectTaskToolbar(page);
  await create.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByText(/Saved chat or uploaded context|Connected sources and event filters/),
  ).toHaveCount(0);
  const cancel = page.getByRole("button", { name: "Cancel", exact: true }).first();
  const save = page.getByRole("button", { name: "Save schedule", exact: true });
  const radius = (el: HTMLElement) => getComputedStyle(el).borderRadius;
  expect(await cancel.evaluate(radius)).toEqual(await save.evaluate(radius));
  await contained(page);
});
test("Pricing offers direct Team entry and left-aligned seat prices", async ({ page }) => {
  await visit(page, "/pricing");
  const organizationTab = page.getByRole("button", { name: "Business & Enterprise", exact: true });
  await organizationTab.click();
  await expect(page.getByRole("link", { name: "Get Business", exact: true })).toHaveAttribute(
    "href",
    "/team",
  );
  await expect(page.getByText("Contact sales about Team", { exact: true })).toHaveCount(0);
  expect(
    await page
      .getByText("Custom pricing", { exact: true })
      .evaluate((el) => getComputedStyle(el).textAlign),
  ).toBe("left");
  await contained(page);
});
test("Home distinguishes two recommendations and has no Images sidebar shortcut", async ({
  page,
}) => {
  await visit(page, "/");
  await page.getByRole("button", { name: "New chat", exact: true }).first().click();
  const compact = await page.evaluate(
    () => matchMedia("(max-width: 1023px), (hover: none) and (pointer: coarse)").matches,
  );
  if (compact) {
    const drawer = await revealSidebar(page);
    await expect(drawer.getByRole("region", { name: "Continue working" })).toHaveCount(0);
  } else {
    const recommendations = await revealContinueWorking(page);
    await expect(recommendations.getByRole("button")).toHaveCount(2);
    const gap = await recommendations
      .getByRole("list")
      .evaluate((list) => parseFloat(getComputedStyle(list).gap));
    expect(gap).toBeGreaterThanOrEqual(16);
  }
  await expect(page.locator('aside a[href="/images"]')).toHaveCount(0);
  await contained(page);
});
test("Settings fits the viewport and has no Archived chats destination", async ({ page }) => {
  await visit(page, "/settings/general");
  await expect(page.locator(".kova-settings-content")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Archived chats", exact: true })).toHaveCount(0);
  await expect(page.getByText("Chat Trash", { exact: true })).toHaveCount(0);
  await contained(page);
  const oversized = await page
    .locator('.kova-settings-content input, .kova-settings-content [role="combobox"]')
    .evaluateAll(
      (nodes) =>
        nodes.filter((node) => {
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && (rect.right > innerWidth + 1 || rect.left < -1);
        }).length,
    );
  expect(oversized).toBe(0);
});
test("Business purchase offers the exact annual and monthly prices with a concrete total", async ({
  page,
}) => {
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if ((functionNames.get(id) ?? "").startsWith("getTeamWorkspace_"))
      return route.fulfill({ json: { result: { teams: [], invitations: [] }, context: {} } });
    return route.fallback();
  });
  await visit(page, "/team");
  await expect(
    page.getByRole("heading", { name: "Start a Business workspace", exact: true }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Billing period", exact: true }).selectOption("year");
  await page.getByRole("spinbutton", { name: "Premium seats", exact: true }).fill("1");
  const total = page.getByText("3 seats · Total before tax", { exact: true }).locator("..");
  await expect(total).toBeVisible();
  await expect(total).toContainText(/\$1,680(?:\.00)?\s*\/ year/);
  await page.getByRole("combobox", { name: "Billing period", exact: true }).selectOption("month");
  await expect(total).toContainText(/\$165(?:\.00)?\s*\/ month/);
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Member 1 email", exact: true })
    .fill("member@example.invalid");
  await page.getByRole("combobox", { name: "Member 1 seat", exact: true }).selectOption("standard");
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Member 2 email", exact: true })
    .fill("premium@example.invalid");
  await page.getByRole("combobox", { name: "Member 2 seat", exact: true }).selectOption("premium");
  await expect(page.getByRole("button", { name: "Add member", exact: true })).toBeDisabled();
  await expect(total).toContainText(/\$165(?:\.00)?\s*\/ month/);
  await expect(
    page.getByRole("button", { name: "Continue to Business payment", exact: true }),
  ).toBeEnabled();
  await contained(page);
});

test("sidebar deletion from Library permanently removes a chat without Trash", async ({ page }) => {
  await visit(page, "/library");
  const sidebar = await revealSidebar(page);
  const chat = sidebar.getByRole("button", { name: "Open chat Composer review chat", exact: true });
  await expect(chat).toBeVisible();
  if (await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)) {
    await chat.hover();
  }
  await sidebar
    .getByRole("button", { name: "Options for Composer review chat", exact: true })
    .click();
  const deleteAction = page.getByRole("menuitem", { name: "Delete", exact: true });
  // A chat cannot be removed until the ownership lock and local snapshot are ready.
  await expect(deleteAction).toBeEnabled({ timeout: 15000 });
  // Observe before clicking because the toast disappears after five seconds.
  await Promise.all([
    expect(page.getByText("Chat deleted", { exact: true })).toBeVisible({ timeout: 10000 }),
    (async () => {
      await deleteAction.click();
      await confirmChatDeletionIfDrawer(page);
    })(),
  ]);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0, {
    timeout: 10000,
  });
  await expect(
    page.getByRole("button", { name: "Open chat Composer review chat", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const raw = localStorage.getItem(
        "kova-chat-trash-v1:user:22222222-2222-4222-8222-222222222222",
      );
      return raw?.includes("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa") ?? false;
    }),
  ).toBe(false);
});

test("subscription checkout hides private errors and navigates to full-page Stripe", async ({
  page,
}) => {
  let attempts = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (!(functionNames.get(id) ?? "").startsWith("createCheckoutSession_"))
      return route.fallback();
    attempts++;
    return route.fulfill({
      json: {
        result:
          attempts === 1
            ? { error: "private database detail" }
            : { url: "https://checkout.stripe.com/c/pay/cs_test_owner_fixture" },
        context: {},
      },
    });
  });
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Secure checkout fixture</h1>" }),
  );
  await visit(page, "/subscribe?plan=plus_monthly");
  // Selected plans start checkout automatically; failed requests remain retryable.
  const payment = page.getByRole("button", { name: "Retry checkout", exact: true });
  await expect(page.getByRole("alert")).toContainText("Secure checkout could not open. Try again.");
  await expect(page.getByText("private database detail", { exact: true })).toHaveCount(0);
  await payment.click();
  await expect(page).toHaveURL("https://checkout.stripe.com/c/pay/cs_test_owner_fixture");
  await expect(page.getByRole("heading", { name: "Secure checkout fixture" })).toBeVisible();
});
