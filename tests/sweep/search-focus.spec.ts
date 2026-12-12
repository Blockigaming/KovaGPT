import { test } from "@playwright/test";
import { openRoute, preparePage, routes } from "./shared";

// Temporary probe (runner branch only): Settings search border, idle and focused,
// read after the border's fade has finished.
for (const route of routes) {
  test(`search focus: ${route}`, async ({ page, context }, info) => {
    await preparePage(page, context);
    await openRoute(page, route);
    const field = page.getByRole("dialog").first().getByPlaceholder("Search settings", { exact: true });
    if (!(await field.isVisible())) return;
    const read = () =>
      field.evaluate((node) => {
        const probe = document.createElement("div");
        probe.style.color = getComputedStyle(node).borderTopColor;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return `${value} fv=${node.matches(":focus-visible")} active=${node === document.activeElement} transition=${getComputedStyle(node).transitionProperty}/${getComputedStyle(node).transitionDuration}`;
      });
    await field.evaluate((node) => (node as HTMLElement).blur());
    await page.waitForTimeout(800);
    const idle = await read();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(800);
    let how = "keyboard";
    if (!(await field.evaluate((node) => node === document.activeElement))) {
      how = "focus()";
      await field.focus();
      await page.waitForTimeout(800);
    }
    const focused = await read();
    console.log(`SWEEP_SEARCH|${info.project.name}|${route}|${how}|idle=${idle}|focused=${focused}`);
  });
}
