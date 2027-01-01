import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { coreFixture } from "./core-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { resolveFixtureFunctionName } from "./server-function-fixture";

const date = new Date().toISOString();
const days = Array.from({ length: 30 }, (_, index) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() - 29 + index);
  return {
    date: day.toISOString().slice(0, 10),
    regular: 8 + (index % 6) * 3,
    thinking: index % 5,
  };
});
const wallet = {
  environment: "sandbox",
  fundedCents: 5000,
  spentMicros: 7500000,
  availableMicros: 42500000,
  dailySpending: days.slice(-7).map((day, index) => ({
    date: day.date,
    micros: (index + 1) * 250000,
  })),
  spending: [
    {
      id: "review-spending",
      model: "kova-xenon-5",
      date,
      micros: 1250000,
      pending: false,
      needsReview: false,
    },
  ],
  delivery: { email: true, text: true },
  orders: [
    {
      id: "review-credit-order",
      gift: false,
      giftCode: null,
      amountCents: 5000,
      refundedCents: 0,
      disputed: false,
      date,
      shareable: false,
    },
    {
      id: "review-gift-order",
      gift: true,
      giftCode: "TEST-REVIEW-ONLY",
      amountCents: 2500,
      refundedCents: 0,
      disputed: false,
      date,
      shareable: true,
    },
  ],
};

async function capture(page: Page, info: TestInfo, target: Locator, name: string) {
  await expect(target).toBeVisible();
  await target.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await page.evaluate(() => document.fonts.ready);
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}

for (const theme of ["dark", "light"] as const) {
  test(`${theme}: credit and gift visual evidence`, async ({ page }, info) => {
    test.skip(!["phone-390x844", "desktop-1440x900"].includes(info.project.name));
    test.setTimeout(90000);
    await coreFixture(page, theme, "plus");
    // Synthetic read-only responses exercise the actual application UI.
    // No Stripe calls, payment mutations, email or SMS delivery are permitted.
    const reads: Record<string, unknown> = {
      getMyUsageWallet: wallet,
      getMyChatLimitResets: [
        {
          id: "review-reset",
          grantedAt: date,
          expiresAt: new Date(Date.now() + 86400000 * 20).toISOString(),
          redeemedAt: null,
          weekly: true,
          fiveHour: true,
          manual: false,
        },
      ],
      canGrantUsageResets: false,
      listStaleCreditHolds: null,
      getMyUsageHistory: days,
      getMyChatUsageBreakdown: {
        models: [{ model: "kova-xenon-5", messages: 42 }],
        chats: [],
        tools: [{ day: days[29].date, calls: 8 }],
      },
      getMyQuotaObservations: [{ kind: "weekly", start: date, observedAt: date, percent: 35 }],
    };
    await page.route("**/_serverFn/**", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
      const name = (resolveFixtureFunctionName(id) ?? "").split("_")[0];
      if (Object.prototype.hasOwnProperty.call(reads, name))
        return route.fulfill({ json: { result: reads[name], context: {} } });
      return route.fallback();
    });

    await page.goto("/settings/usage");
    await waitForKovaHydration(page);
    const pane = page.locator(".kova-settings-content");
    await expect(pane).toBeVisible();
    const back = pane.getByRole("button", { name: "Back to settings", exact: true });
    if (info.project.name === "phone-390x844") {
      await back.focus();
      await expect(back).toHaveCSS("outline-style", "none");
      await expect(back).toHaveCSS("box-shadow", "none");
      expect((await back.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
    const heading = (name: string) => pane.getByRole("heading", { name, exact: true });
    await expect(pane.getByRole("button", { name: "Available 1", exact: true })).toBeVisible();
    await expect(pane.getByRole("button", { name: "Add test credits", exact: true })).toBeVisible();
    await capture(page, info, heading("Current usage"), "01-usage-overview");
    await capture(page, info, heading("Usage limit resets"), "02-usage-resets");
    await capture(page, info, heading("Credits and gift cards"), "03-plan-credit-models");
    await capture(page, info, heading("Credit wallet"), "04-credit-wallet");
    await capture(page, info, heading("Credit spending"), "05-credit-spending");
    await capture(page, info, heading("Credit purchase history"), "06-credit-purchases");

    await pane.getByRole("tab", { name: "Analytics", exact: true }).click();
    await expect(pane.getByText(/messages recorded/)).toBeVisible();
    await capture(page, info, heading("Message history"), "07-usage-analytics");
    await capture(page, info, heading("Messages by model"), "08-model-analytics");
    await capture(page, info, heading("Credit spending history"), "09-credit-spending-analytics");
    await capture(page, info, heading("Plan limit history"), "10-plan-limit-history");

    await pane.getByRole("tab", { name: "Overview", exact: true }).click();
    await pane.getByRole("button", { name: "Gift cards", exact: true }).click();
    const buyGift = pane.getByRole("button", { name: "Buy test gift card", exact: true });
    await expect(buyGift).toBeVisible();
    await pane.getByRole("button", { name: "Evergreen", exact: true }).click();
    await pane.getByRole("button", { name: "$100", exact: true }).click();
    await expect(pane.locator("figure")).toContainText("$100");
    await capture(page, info, pane.locator("figure"), "11-gift-card-preview");
    const giftAmount = pane.getByText("Amount (USD)", { exact: true });
    await capture(page, info, giftAmount, "12-gift-card-amount");
    await capture(page, info, pane.getByText("Gift details", { exact: true }), "13-gift-delivery");
    await capture(page, info, heading("Gift card checkout"), "14-gift-redemption");
    await capture(page, info, heading("Gift history"), "15-gift-history");
  });
}
