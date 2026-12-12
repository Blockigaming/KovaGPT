import { expect, test } from "@playwright/test";
import { coreFixture } from "../e2e/core-app-fixture";

// Lists interface text that stays in English after choosing another language.
const locales = (process.env.SWEEP_LOCALES ?? "es,ja").split(",");
const routes = [
  "/",
  "/library",
  "/projects",
  "/images",
  "/apps",
  "/scheduled-tasks",
  "/memory",
  "/files",
  "/help",
  "/pricing",
  "/?settings=general",
  "/?settings=appearance",
  "/?settings=profile",
  "/?settings=notifications",
  "/?settings=privacy",
];

for (const locale of locales) {
  test(`untranslated interface text: ${locale}`, async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await coreFixture(page, "dark", "plus");
    await page.addInitScript((language) => {
      localStorage.setItem("kova:localization:v1", JSON.stringify({ language }));
    }, locale);
    const counts = new Map<string, Set<string>>();
    for (const route of routes) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
        timeout: 30_000,
      });
      if (route.includes("?settings="))
        await page.getByRole("dialog").first().waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForTimeout(1200);
      const found = await page.evaluate(() => {
        const skip =
          ".prose-chat, .kova-user-message, [data-no-translate], pre, code, kbd, textarea, input, select, [contenteditable='true'], script, style, svg";
        const roots = [
          'aside[aria-label="Primary navigation"]',
          "header",
          ".spec400-composer",
          '[role="dialog"]',
          "main h1, main h2, main h3, main button, main [role=tab], main label",
        ];
        const out: string[] = [];
        const english = (text: string) =>
          /^[A-Z][A-Za-z'’,&.:!?() -]{2,60}$/.test(text) &&
          /\b(the|and|your|to|of|a|for|with|new|add|chat|chats|search|settings|open|show|more|all|no|yes|save|cancel|close|create|delete|edit|upload|plan|help|files?|projects?|images?|library|memory|apps?|tasks?|view|start|try|learn|get|use|on|off|in|by|is|are)\b/i.test(
            text,
          );
        for (const selector of roots) {
          for (const root of document.querySelectorAll<HTMLElement>(selector)) {
            if (root.closest('[aria-hidden="true"]')) continue;
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const parent = node.parentElement;
              if (!parent || parent.closest(skip)) continue;
              const box = parent.getBoundingClientRect();
              if (!box.width || !box.height) continue;
              const text = (node.nodeValue ?? "").replace(/\s+/g, " ").trim();
              if (english(text)) out.push(text);
            }
            for (const element of [
              root,
              ...root.querySelectorAll<HTMLElement>("[aria-label],[placeholder],[title]"),
            ]) {
              if (
                element.closest(skip.replace(", input, textarea, select", "")) ||
                element.closest('[aria-hidden="true"]')
              )
                continue;
              for (const name of ["aria-label", "placeholder", "title"]) {
                const value = element.getAttribute(name)?.trim();
                if (value && english(value)) out.push(`@${name}=${value}`);
              }
            }
          }
        }
        return [...new Set(out)];
      });
      for (const text of found) {
        if (!counts.has(text)) counts.set(text, new Set());
        counts.get(text)!.add(route);
      }
    }
    for (const [text, where] of [...counts].sort((a, b) => b[1].size - a[1].size))
      console.log(`I18N|${locale}|${where.size}|${text}|${[...where].slice(0, 4).join(" ")}`);
  });
}
