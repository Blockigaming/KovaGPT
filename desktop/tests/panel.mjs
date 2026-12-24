import { chromium, firefox, webkit } from "playwright";
import { preferences, rules } from "../computer-policy.mjs";
import assert from "node:assert/strict";
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  try {
    for (const platform of ["win32", "darwin"])
      for (const width of [390, 768, 1440])
        for (const colorScheme of ["light", "dark"])
          for (const contrast of ["no-preference", "more"]) {
            const page = await browser.newPage({
              viewport: { width, height: 800 },
              colorScheme,
              contrast,
              reducedMotion: contrast === "more" ? "reduce" : "no-preference",
            });
            page.setDefaultTimeout(5000);
            await page.addInitScript(
              (data) => {
                window.computer = async (cmd, arg) =>
                  cmd === "load"
                    ? data
                    : cmd === "save"
                      ? arg
                      : cmd === "list"
                        ? ["Example"]
                        : cmd === "run"
                          ? "Done"
                          : null;
              },
              { prefs: preferences(null, platform), rules: rules(platform) },
            );
            await page.goto(new URL("../computer/index.html", import.meta.url).href);
            await page.locator("#toggle").click();
            await page.locator('[value="custom"]').check();
            await page.locator("#rules select").first().selectOption("block");
            for (const scale of [1, 1.25, 2]) {
              assert.ok(
                await page.evaluate((s) => {
                  document.documentElement.style.fontSize = 15 * s + "px";
                  return document.documentElement.scrollWidth <= innerWidth;
                }, scale),
              );
            }
            await page.locator("#save").click();
            assert.equal(await page.locator("#summary").innerText(), "Custom permissions");
            await page.locator("#toggle").click();
            await page.locator('[value="always"]').check();
            await page.locator("#save").click();
            await page.locator("#toggle").click();
            await page.locator("#reset").click();
            assert.equal(await page.locator("#summary").innerText(), "Ask every time");
            await page.locator("#share").click();
            await page.locator("#share").click();
            await page.locator("#task").fill("Open Calculator");
            await page.locator("#run").click();
            await page.getByText("Done", { exact: true }).waitFor();
            await page.close();
          }
  } finally {
    await browser.close();
  }
}
