import { test } from "@playwright/test";
import { openRoute, preparePage, routes } from "./shared";

// Temporary probe (runner branch only): pages that load their content late.
// Waits for loading text to clear, then reports what the page settles on.
for (const route of routes) {
  test(`settle probe: ${route}`, async ({ page, context }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 120)));
    await preparePage(page, context);
    await openRoute(page, route);
    const early = await page.locator("main button, main [role='button'], main a[href]").count();
    let waited = 0;
    while (waited < 20_000) {
      const loading = await page
        .getByText(/^Loading/i)
        .filter({ visible: true })
        .count();
      if (!loading) break;
      await page.waitForTimeout(500);
      waited += 500;
    }
    await page.waitForTimeout(1000);
    const late = await page.locator("main button, main [role='button'], main a[href]").count();
    const text = (await page.locator("main").first().innerText().catch(() => ""))
      .replace(/\s+/g, " ")
      .slice(0, 160);
    console.log(
      `SWEEP_SETTLE|${info.project.name}|${route}|waited=${waited}|controls ${early}->${late}|errors=${errors.length}|${text}`,
    );
  });
}
