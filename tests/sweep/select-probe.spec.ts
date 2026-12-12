import { test } from "@playwright/test";
import { openRoute, preparePage, routes } from "./shared";

// Temporary probe (runner branch only): open every select-style menu on a page
// and report where its list lands relative to the screen and its trigger.
for (const route of routes) {
  test(`select probe: ${route}`, async ({ page, context }, info) => {
    test.setTimeout(5 * 60_000);
    await preparePage(page, context);
    for (let round = 0; round < 2; round += 1) {
      await openRoute(page, route);
      const triggers = page.locator('[role="dialog"] [role="combobox"], main [role="combobox"]');
      const count = await triggers.count();
      for (let index = 0; index < count; index += 1) {
        const trigger = triggers.nth(index);
        if (!(await trigger.isVisible())) continue;
        const name = (
          (await trigger.getAttribute("aria-label")) ||
          (await trigger.getAttribute("id")) ||
          (await trigger.innerText())
        )
          .replace(/\s+/g, " ")
          .slice(0, 40);
        await trigger.scrollIntoViewIfNeeded();
        await trigger.click({ timeout: 5_000 }).catch(() => {});
        await page.waitForTimeout(1000);
        const report = await page.evaluate(() => {
          const list = [...document.querySelectorAll<HTMLElement>('[role="listbox"]')].find(
            (node) => node.getBoundingClientRect().width > 0,
          );
          const open = document.querySelector<HTMLElement>('[role="combobox"][aria-expanded="true"]');
          const view = window.visualViewport;
          const box = list?.getBoundingClientRect();
          const anchor = open?.getBoundingClientRect();
          return {
            list: box ? `${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}` : "none",
            trigger: anchor ? `${Math.round(anchor.left)},${Math.round(anchor.top)}` : "none",
            off: box
              ? box.top < 0 || box.left < 0 || box.bottom > (view?.height ?? innerHeight) + 1 || box.right > innerWidth + 1
              : false,
            screen: `${innerWidth}x${innerHeight}`,
          };
        });
        console.log(
          `SWEEP_SELECT|${info.project.name}|${route}|${name}|${report.off ? "OFF" : "ok"}|list ${report.list}|trigger ${report.trigger}|${report.screen}|round ${round}`,
        );
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
    }
  });
}
