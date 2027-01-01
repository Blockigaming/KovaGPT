import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const css = [
  "styles/assistant",
  "styles/spec400-chat",
  "styles/phone-equivalence",
  "components/response-action-refinement",
]
  .map((file) => readFileSync("src/" + file + ".css", "utf8"))
  .join("\n");

for (const theme of ["dark", "light"] as const) {
  test("scrolling stays inside composer edges · " + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.setContent(`<style>*{box-sizing:border-box}body{margin:0} .kova-assistant{--safe-left:0px;--safe-right:0px;--kova-phone-space-12:12px;--chat-gutter:20px;--kova-reading-width:760px;--background:${theme === "dark" ? "#181818" : "white"}}
 .kova-conversation-scroll{flex:1;overflow-y:auto;padding-bottom:32px}
 .kova-message-reading-column{margin:auto}
 ${css}</style>
 <main class="kova-assistant" data-ui="modern"><section class="spec400-conversation-pane" style="height:100vh">
 <div class="kova-transcript-frame"><div data-chat-transcript="true" class="kova-conversation-scroll">
 ${'<article class="kova-message" data-message-role="assistant"><div class="kova-message-reading-column"><div style="width:1400px">' + "a".repeat(200) + "</div></div></article>"}
 <div style="height:2500px"></div><button>Last action</button>
 </div></div><div class="spec400-composer-dock"><div class="spec400-chat-input"><div id="editor"></div></div></div></section></main>`);
    for (const [width, height] of [
      [1440, 900],
      [768, 1024],
      [390, 844],
      [320, 568],
      [740, 360],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(
        (h) => document.querySelector("section")?.clientHeight === h,
        height,
        { timeout: 3000 },
      );
      for (const draft of [52, 124]) {
        const bounds = await page.evaluate(
          ({ draft, height }) => {
            const el = (s: string) => document.querySelector<HTMLElement>(s)!;
            el("main").dataset.keyboardOpen = String(height < 500);
            el("#editor").style.height = draft + "px";
            const scroll = el("[data-chat-transcript]");
            scroll.scrollTop = 60;
            const box = el("#editor").getBoundingClientRect();
            const msg = el("article .kova-message-reading-column > div").getBoundingClientRect();
            const edge = scroll.getBoundingClientRect().bottom;
            const fade = getComputedStyle(el(".spec400-composer-dock"), "::before");
            const middle = scroll.scrollTop;
            scroll.scrollTop = scroll.scrollHeight;
            return {
              middle,
              left: msg.left - box.left,
              right: box.right - msg.right,
              gap: box.top - edge,
              remaining: edge - el("button").getBoundingClientRect().bottom,
              fade: fade.height,
            };
          },
          { draft, height },
        );
        expect(bounds.middle).toBeGreaterThan(0);
        expect(bounds.left).toBeGreaterThanOrEqual(-1);
        expect(bounds.right).toBeGreaterThanOrEqual(-1);
        expect(bounds.gap).toBeGreaterThanOrEqual(0);
        expect(bounds.remaining).toBeGreaterThanOrEqual(0);
        if (height > 500) expect(bounds.fade).toBe("12px");
      }
    }
  });
}
