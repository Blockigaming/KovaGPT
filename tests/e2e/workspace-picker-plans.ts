import { expect, test, type Locator } from "@playwright/test";
import { CONSUMER_EFFORTS } from "../../src/lib/consumer-effort-policy.mjs";
import { CONSUMER_MODELS } from "../../src/lib/consumer-model-selection.mjs";
import { isModeAllowedForTier } from "../../src/lib/mode-entitlements.mjs";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const recommended = {
  instant: "Kova Argon 4.6",
  thinking: "Kova Neon 4.6",
  high: "Kova Xenon 5",
  extra_high: "Kova Xenon 5",
  max: "Kova Xenon 6.1",
  ultra: "Kova Xenon 6.1",
};

async function checkEffortMotion(menu: Locator, tier: "plus" | "pro") {
  const page = menu.page();
  const slider = menu.getByRole("slider", { name: "Response effort" });
  const fill = menu.locator('[data-slot="effort-fill"]');
  const style = (property: string) =>
    fill.evaluate((el, prop) => getComputedStyle(el, "::before").getPropertyValue(prop), property);
  const reduced = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Both plans can fill the track. Only Pro's Ultra should keep moving.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", tier === "pro" ? "Ultra" : "Max");
  await expect.poll(() => style("animation-name")).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const forced = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
  if (tier === "pro" && !forced) {
    await expect.poll(() => style("animation-name")).toBe("kova-ultra-flow");
    expect(await style("animation-iteration-count")).toBe("infinite");
    const start = await style("background-position");
    await expect.poll(() => style("background-position")).not.toBe(start);
    await slider.press("ArrowLeft");
    await expect(slider).toHaveAttribute("aria-valuetext", "Max");
  }
  await expect.poll(() => style("animation-name")).toBe("none");
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
}

export function registerPickerPlans() {
  for (const tier of ["free", "plus", "pro"] as const) {
    for (const theme of ["light", "dark"] as const) {
      test("picker " + tier + " " + theme, async ({ page }, info) => {
        const full = ["desktop", "phone"].includes(info.project.name);
        test.setTimeout(full && tier !== "free" ? 480000 : 110000);
        await fixture(page, theme, true, true, tier, { accountHistory: true, branched: true });
        const requests: string[] = [];
        await page.route("**/api/chat", async (route) => {
          requests.push(route.request().method());
          await route.abort();
        });
        await page.goto("/");
        await waitForKovaHydration(page);
        await expect(page.locator(".kw-turn")).toHaveCount(2, { timeout: 20000 });
        await page.evaluate(() => document.fonts.ready);
        const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
        const draft = "What checks should I run before publishing?";
        await input.fill(draft);
        const snap = (name: string) =>
          page.screenshot({ animations: "disabled", path: info.outputPath(name + ".png") });
        const primary = page.getByTestId("model-selector-trigger");
        const compare = page.getByTestId("comparison-selector-trigger");
        const thinking = page.getByTestId("thinking-toggle");
        const menus = page.locator(".kova-consumer-model-menu");
        await expect(compare).toBeVisible();
        if (tier === "free") {
          await expect(thinking).toBeVisible();
          await expect(primary).toHaveCount(0);
          for (const mode of ["instant", "thinking"]) {
            const active = mode === "thinking";
            if (active) await thinking.click();
            await expect(thinking).toHaveAttribute("aria-pressed", String(active));
            await expect(compare).toHaveAttribute("aria-pressed", "false");
            await snap("free-" + mode + "-off");
            await compare.click();
            await expect(compare).toHaveAttribute("aria-pressed", "true");
            await expect(compare).toHaveAttribute(
              "title",
              "Compare with Argon 4.6 " + (active ? "Lite" : "Medium"),
            );
            await expect(menus).toHaveCount(0);
            await snap("free-" + mode + "-compare");
            if (active) await page.getByRole("button", { name: "Stop comparing" }).click();
            else await compare.click();
            await expect(compare).toHaveAttribute("aria-pressed", "false");
            await expect(thinking).toHaveAttribute("aria-pressed", String(active));
          }
        } else {
          await expect(primary).toBeVisible();
          await expect(thinking).toHaveCount(0);
          const models = CONSUMER_MODELS.filter((model) => model.tiers.includes(tier));
          const efforts = CONSUMER_EFFORTS.filter((effort) =>
            isModeAllowedForTier(tier, effort.id),
          );
          expect(models).toHaveLength(7);
          expect(efforts).toHaveLength(tier === "pro" ? 6 : 5);
          const choices = full ? [null, ...models] : models.slice(0, 1);
          const baseline = "Kova Argon 4.6 Lite";
          for (const side of ["primary", "compare"] as const) {
            const trigger = side === "primary" ? primary : compare;
            await trigger.click();
            const menu = page.locator(`.kova-consumer-model-menu[data-picker="${side}"]`);
            await expect(menu).toHaveAttribute("data-state", "open");
            await expect(menus).toHaveCount(1);
            const slider = menu.getByRole("slider", { name: "Response effort" });
            await expect(slider).toHaveAttribute("max", String(efforts.length - 1));
            const select = menu.getByRole("button", { name: "Select model", exact: true });
            await select.click();
            const options = menu
              .getByRole("group", { name: "Available models" })
              .getByRole("button");
            const defaultRow = options.first();
            await expect(defaultRow).toHaveText("Default: Recommended");
            await expect(defaultRow).toHaveAccessibleName("Default: Recommended");
            const rowHeights = await options.evaluateAll((rows) =>
              rows.map((row) => row.clientHeight),
            );
            expect(rowHeights).toEqual(Array(models.length + 1).fill(rowHeights[1]));
            await expect(menu.getByTestId(/^consumer-model-kova-/)).toHaveText(
              models.map((model) => model.label),
            );
            for (const model of choices) {
              const prefix = side + "-" + (model?.id ?? "default") + "-";
              const row = model ? menu.getByTestId("consumer-model-" + model.id) : defaultRow;
              await row.click();
              // Finish each move with a native key event so controlled React ranges
              // observe the change even when Playwright updates the value directly.
              if (!full) await slider.fill(String(efforts.length - 2));
              for (const [index, effort] of efforts.entries()) {
                if (!full && index !== efforts.length - 1) continue;
                await slider.press(index === 0 ? "Home" : "ArrowRight");
                await expect(slider).toHaveValue(String(index));
                await expect(slider).toHaveAttribute("aria-valuetext", effort.label);
                const label = model?.label ?? recommended[effort.id];
                const selection = label + " " + effort.label;
                await expect(menu.locator(".kova-consumer-effort")).toContainText(label);
                await expect(primary).toHaveAttribute(
                  "title",
                  side === "primary" ? selection : baseline,
                );
                const comparing = side === "compare" && selection !== baseline;
                await expect(compare).toHaveAttribute("aria-pressed", String(comparing));
                await expect(compare).toHaveAttribute(
                  "title",
                  comparing
                    ? "Compare with " + selection.replace(/^Kova /, "")
                    : "Compare responses",
                );
                await snap(prefix + effort.id);
              }
              await select.click();
              await expect(row).toHaveAttribute("aria-pressed", "true");
              await expect(menu.locator('[role="group"] [aria-pressed="true"]')).toHaveCount(1);
              await row.scrollIntoViewIfNeeded();
              await snap(prefix + "checked");
              await page.keyboard.press("Escape");
              await expect(menus).toHaveCount(0);
              await snap(prefix + "closed");
              await trigger.click();
              await expect(slider).toHaveValue(String(efforts.length - 1));
              await select.click();
              await expect(row).toHaveAttribute("aria-pressed", "true");
            }
            await menu
              .getByRole("button", { name: "Reset to recommended model and Lite effort" })
              .click();
            await expect(slider).toHaveValue("0");
            await expect(primary).toHaveAttribute("title", baseline);
            await expect(compare).toHaveAttribute("aria-pressed", "false");
            await checkEffortMotion(menu, tier);
            await page.keyboard.press("Escape");
            await expect(menus).toHaveCount(0);
          }
        }
        await expect(input).toHaveValue(draft);
        expect(requests).toHaveLength(0);
      });
    }
  }
}
