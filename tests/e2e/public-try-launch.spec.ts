import { expect, test } from "@playwright/test";
import { installAuthenticatedFixture } from "./authenticated-fixture";
import { waitForKovaHydration } from "./hydration";
import { HOSTED_MODEL_MAP } from "../../src/lib/kova-foundation-models.mjs";
import { CONSUMER_MODELS } from "../../src/lib/consumer-model-selection.mjs";

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  test(`public model directory and all configurations remain interactive at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/modes");
    await waitForKovaHydration(page);
    await expect(page.locator(".models-card")).toHaveCount(8);
    for (const model of CONSUMER_MODELS) {
      await page.locator(`.models-card [data-model-article="${model.id}"]`).click();
      await expect(page.locator(".models-reader")).toHaveAttribute("data-active-model", model.id);
      await expect(page.locator(".model-source")).toContainText("Powered by OpenAI");
      await expect(page.locator(".model-source code")).toHaveText(HOSTED_MODEL_MAP[model.id]);
      await expect(page.locator("[data-film-chapter]")).toHaveCount(6);
      await expect(page.locator(".film-beat")).toHaveCount(3);
      await expect(page.locator(".film-visual")).toBeVisible();
      await expect(page.locator(".cinema-plate img")).toHaveCount(3);
      const experiment = page.getByRole("group", { name: "Interactive example" });
      const outcome = experiment.locator("output");
      const initial = await outcome.textContent();
      const adjust = experiment.locator('input[type="range"]');
      if (await adjust.count()) {
        await adjust.press("ArrowRight");
      } else {
        await experiment.getByRole("button").last().click();
      }
      await expect(outcome).not.toHaveText(initial!);

      await expect(page.locator(".film-final .film-signature")).toBeVisible();
      const legend = page.getByRole("group", { name: "Chart series" });
      const rows = await page.locator(".story-row").count();
      expect(rows).toBeGreaterThan(1);
      await legend.getByRole("button").nth(1).click();
      await expect(page.locator(".story-bar")).toHaveCount(rows);
      await legend.getByRole("button", { name: "Both" }).click();
      await expect(page.locator(".story-bar")).toHaveCount(rows * 2);
      await expect(page.locator(".story-plans>div")).toHaveCount(3);
      const slider = page.getByRole("slider", { name: "Response effort" });
      await expect(slider).toBeVisible();
      for (const label of ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"]) {
        await page
          .locator(".models-effort-labels")
          .getByRole("button", { name: label, exact: true })
          .click();
        await expect(slider).toHaveAttribute("aria-valuetext", label);
        await expect(page.locator(".models-config-content")).toHaveAttribute(
          "data-configuration",
          label,
        );
        await expect(page.locator("[data-try-selection]")).toContainText(label);
      }
      await slider.focus();
      await slider.press("Home");
      await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
      await page.getByRole("link", { name: "All models" }).click();
      await expect(page.locator(".models-card")).toHaveCount(8);
    }
  });
}

for (const scenario of [
  { path: "/modes#kova-xenon-6.2", model: "kova-xenon-6.2", mode: "ultra", search: false },
  { path: "/modes#kova-xenon-6.1", model: "kova-xenon-6.1", mode: "ultra", search: false },
  { path: "/features/search", model: "kova-argon-4.6", mode: "instant", search: true },
]) {
  test(`public composer reaches the real chat request boundary: ${scenario.path}`, async ({
    page,
  }) => {
    await installAuthenticatedFixture(page, { tier: "pro", preserveStorageOnReload: true });
    const requests: Array<Record<string, unknown>> = [];
    await page.route("**/api/chat", async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"choices":[{"delta":{"content":"Public launch fixture response"}}]}\n\ndata: [DONE]\n\n',
      });
    });
    await page.route("**/api/title", (route) =>
      route.fulfill({ json: { title: "Public launch" } }),
    );
    await page.goto(scenario.path);
    await waitForKovaHydration(page);
    if (!scenario.search) {
      await page
        .locator(".models-effort-labels")
        .getByRole("button", { name: "Ultra", exact: true })
        .click();
    }
    const prompt = "A public composer launch test & a question?";
    await page.locator(".public-try-composer textarea").fill(prompt);
    const send = page.getByRole("button", { name: "Send prompt to KovaGPT" });
    await expect(send).toBeEnabled();
    await send.click();
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBe(1);
    expect(requests[0].hostedModel).toBe(scenario.model);
    expect(requests[0].mode).toBe(scenario.mode);
    expect(JSON.stringify(requests[0])).toContain(prompt);
    if (scenario.search) expect(requests[0].clientTool).toBe("web_search");
    await expect(page.getByText("Public launch fixture response", { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).not.toContain(encodeURIComponent(prompt));
    expect(requests).toHaveLength(1);
  });
}

test("featured Xenon article opens from the archive and jumps to configuration", async ({
  page,
}) => {
  await page.goto("/changelog");
  await waitForKovaHydration(page);
  await page.getByRole("link", { name: /Introducing Xenon 6.2/ }).click();
  await expect(page.locator(".models-reader")).toHaveAttribute(
    "data-active-model",
    "kova-xenon-6.2",
  );
  await expect(page.getByRole("heading", { name: "Trace a single packet" })).toBeVisible();
  await page.getByRole("button", { name: "Try Xenon 6.2 ↓" }).click();
  await expect(page.locator("#model-config")).toBeFocused();
});

for (const [width, height] of [
  [1440, 900],
  [768, 1024],
  [390, 844],
]) {
  for (const colorScheme of ["dark", "light"] as const) {
    test(`model playback, manual scenes and ending at ${width}px in ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto("/modes#kova-xenon-6.2");
      await waitForKovaHydration(page);
      const rail = page.getByRole("navigation", { name: "Story controls" });
      const player = rail.locator(".film-toggle");
      await expect(player).toHaveText("Play story");
      const origin = await page.evaluate(() => window.scrollY);
      await player.click();
      await expect(player).toHaveText("Pause");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(origin + 5);
      await page.keyboard.press("Escape");
      await expect(player).toHaveText("Play story");
      const scenes = page.getByRole("group", { name: "Story scenes" }).getByRole("button");
      await expect(scenes).toHaveCount(3);
      for (const index of [1, 2, 0]) {
        await scenes.nth(index).click();
        await expect(scenes.nth(index)).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator(".film-beat").nth(index)).toHaveAttribute("data-focus", "true");
        await expect(page.locator(".film-stage")).toBeInViewport();
      }
      await page.locator(".models-jump").click();
      await page
        .locator(".models-effort-labels")
        .getByRole("button", { name: "Ultra", exact: true })
        .click();
      await expect(
        page.locator(".models-config-header .film-signature>g[data-active=true]"),
      ).toHaveCount(6);
      await page.locator(".film-final button").click();
      await expect(page.locator(".models-reader-head")).toBeInViewport();
    });
  }
}
