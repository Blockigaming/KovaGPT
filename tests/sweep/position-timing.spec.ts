import { test } from "@playwright/test";
import { openRoute, preparePage } from "./shared";

// Temporary probe (runner branch only): how long a Settings dropdown takes to be
// placed after it opens, alone and right after other Settings changes.
test("dropdown placement timing", async ({ page, context }, info) => {
  test.setTimeout(8 * 60_000);
  await preparePage(page, context);
  await openRoute(page, "/?settings=appearance");
  const dialog = page.getByRole("dialog").first();
  const triggers = dialog.locator('[role="combobox"]');
  const timeOpen = async (index: number) => {
    const trigger = triggers.nth(index);
    if (!(await trigger.isVisible())) return -1;
    await trigger.click({ timeout: 5_000 });
    const ms = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const start = performance.now();
          const tick = () => {
            const wrap = document.querySelector<HTMLElement>("[data-radix-popper-content-wrapper]");
            if (wrap && !wrap.style.transform.includes("-200%"))
              return resolve(Math.round(performance.now() - start));
            if (performance.now() - start > 5000) return resolve(9999);
            requestAnimationFrame(tick);
          };
          tick();
        }),
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    return ms;
  };
  const count = await triggers.count();
  for (let round = 0; round < 3; round += 1) {
    const alone: number[] = [];
    for (let index = 0; index < count; index += 1) alone.push(await timeOpen(index));
    console.log(`SWEEP_TIMING|${info.project.name}|alone round ${round}|${alone.join(",")}`);
    // Switch theme, then open each dropdown straight after, as the click sweep does.
    const after: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const themeButton = dialog
        .getByRole("radio")
        .or(dialog.getByRole("button", { name: /^(Light|Dark|System)$/ }))
        .nth(index % 2);
      await themeButton.click({ timeout: 2_000 }).catch(() => {});
      after.push(await timeOpen(index));
    }
    console.log(`SWEEP_TIMING|${info.project.name}|after-change round ${round}|${after.join(",")}`);
    // Open a native select (Message density) and close it, then open each dropdown.
    const native: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const plain = dialog.locator("select").first();
      if (await plain.isVisible()) {
        await plain.click({ timeout: 2_000 }).catch(() => {});
        await page.keyboard.press("Escape");
        // Reopen Settings if that Escape closed the dialog instead of the menu.
        if (!(await dialog.isVisible())) await openRoute(page, "/?settings=appearance");
      }
      native.push(await timeOpen(index));
    }
    console.log(`SWEEP_TIMING|${info.project.name}|after-native-select round ${round}|${native.join(",")}`);
  }
});
