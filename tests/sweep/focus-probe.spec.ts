import { test } from "@playwright/test";
import { openRoute, preparePage, routes } from "./shared";

// Temporary probe (runner branch only): does each text field's look change when
// Tab gives it focus? Logs idle and focused styles for the fields on each route.
for (const route of routes) {
  test(`focus probe: ${route}`, async ({ page, context }, info) => {
    test.setTimeout(4 * 60_000);
    await preparePage(page, context);
    await openRoute(page, route);
    await page.waitForTimeout(500);
    const dialog = page.getByRole("dialog").first();
    const root = (await dialog.isVisible().catch(() => false)) ? dialog : page.locator("body");
    const fields = root.locator(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="range"]):not([type="file"]), textarea',
    );
    const count = Math.min(await fields.count(), 12);
    for (let index = 0; index < count; index += 1) {
      const field = fields.nth(index);
      if (!(await field.isVisible())) continue;
      const read = () =>
        field.evaluate((node) => {
          const style = getComputedStyle(node);
          return `${style.borderTopColor} ${style.outlineStyle} ${style.boxShadow}`;
        });
      const name = await field.evaluate(
        (node) => node.getAttribute("placeholder") || node.getAttribute("aria-label") || node.tagName,
      );
      // Blur only: a click outside would close the Settings dialog.
      await field.evaluate((node) => (node as HTMLElement).blur(), undefined, { timeout: 5_000 });
      const idle = await read();
      // Reach it by keyboard: focus the control before it, then Tab.
      await field.evaluate((node) => {
        const all = [...document.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,[tabindex]")]
          .filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
        const at = all.indexOf(node as HTMLElement);
        (all[at - 1] ?? document.body).focus();
      });
      await page.keyboard.press("Tab");
      await page.waitForTimeout(200);
      let isFocused = await field.evaluate((node) => node === document.activeElement);
      if (!isFocused) {
        // First control in a dialog: come back to it from the control after it.
        await field.evaluate((node) => {
          const scope = node.closest('[role="dialog"]') ?? document;
          const all = [
            ...scope.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,[tabindex]"),
          ].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
          const at = all.indexOf(node as HTMLElement);
          all[at + 1]?.focus();
        });
        await page.keyboard.press("Shift+Tab");
        await page.waitForTimeout(200);
        isFocused = await field.evaluate((node) => node === document.activeElement);
      }
      const visible = await field.evaluate((node) => node.matches(":focus-visible"));
      const focused = await read();
      const verdict = !isFocused ? "not-reached" : idle === focused ? "SAME" : "changes";
      console.log(
        `SWEEP_PROBE|${info.project.name}|${route}|${name}|${verdict}|focusVisible=${visible}|idle=${idle}|focused=${focused}`,
      );
    }
  });
}
