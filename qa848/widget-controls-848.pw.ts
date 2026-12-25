import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const quiz = {
  version: 1,
  type: "quiz",
  id: "choices",
  title: "Measurement practice",
  adaptive: true,
  cards: [
    {
      front: "Which unit measures length?",
      options: [
        { label: "Meter", value: "m" },
        { label: "Gram", value: "g" },
      ],
      answer: "m",
      hint: "Think of a ruler.",
      back: "Meters measure length.",
    },
    {
      kind: "multiple",
      front: "Select both ways of measuring length.",
      options: [
        { label: "Millimeters", value: "mm" },
        { label: "Grams", value: "g" },
        { label: "Kilometers", value: "km" },
      ],
      answer: ["mm", "km"],
      back: "Both are units of length.",
    },
  ],
};
const fence = ["```kova-interactive", JSON.stringify(quiz), "```"].join("\n");
for (const theme of ["light", "dark"] as const) {
  test(
    "question controls, review and restart in " + theme,
    async ({ page, browser, browserName, hasTouch }, info) => {
      const expected = process.env.ENGINE;
      expect(browser.browserType().name()).toBe(browserName);
      console.log(info.project.name, expected, browserName, browser.version());
      await fixture(page, theme, true, true, "plus", {
        savedMessages: [
          { id: "ask", role: "user", content: "Give me practice questions." },
          { id: "deck", role: "assistant", content: fence },
        ],
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      const reply = page.locator('[data-message-id="deck"]');
      const widget = reply.locator('[data-interactive-type="quiz"]');
      const intro = reply.locator("[data-widget-intro]");
      await expect(intro).toHaveCount(1, { timeout: 30000 });
      await expect(intro).toContainText("Try these 2 questions");
      await expect(widget).toBeVisible();
      const click = async (name: string) => {
        const b = widget.getByRole("button", { name, exact: true });
        if (hasTouch) await b.tap();
        else await b.click();
      };
      const geometry = async (count: number) => {
        for (const scale of [1, 1.25, 1.5, 2]) {
          const data = await widget.evaluate(async (el, s) => {
            // A new media setting can change transition duration at the same
            // time that the card changes scale. Observe the applied style and the
            // next three painted frames without changing the app's motion settings.
            const frame = () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => resolve()),
              );
            const observed = () => {
              const css = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return {
                zoom: css.zoom.endsWith("%")
                  ? parseFloat(css.zoom) / 100
                  : Number(css.zoom),
                width: rect.width,
                height: rect.height,
                borderColor: css.borderTopColor,
                horizontalBorder: el.offsetWidth - el.clientWidth,
                verticalBorder: el.offsetHeight - el.clientHeight,
                deviceScale: devicePixelRatio,
                reducedMotion: matchMedia("(prefers-reduced-motion: reduce)")
                  .matches,
                forcedColors: matchMedia("(forced-colors: active)").matches,
                widths: ["top", "right", "bottom", "left"].map((side) =>
                  css.getPropertyValue("border-" + side + "-width"),
                ),
                styles: ["top", "right", "bottom", "left"].map((side) =>
                  css.getPropertyValue("border-" + side + "-style"),
                ),
                running: el
                  .getAnimations()
                  .filter((a) => a.pending || a.playState === "running")
                  .map((a) =>
                    a instanceof CSSTransition
                      ? a.transitionProperty
                      : a.playState,
                  ),
              };
            };
            await document.fonts.ready;
            await frame();
            el.style.zoom = String(s);
            const firstStyle = observed();
            const deadline = performance.now() + 2500;
            let prior = firstStyle,
              current = firstStyle,
              settled = 0;
            do {
              await frame();
              current = observed();
              settled =
                current.running.length === 0 &&
                JSON.stringify(prior) === JSON.stringify(current)
                  ? settled + 1
                  : 0;
              prior = current;
            } while (settled < 3 && performance.now() < deadline);
            if (settled < 3)
              throw Error(
                "Unstable geometry " +
                  JSON.stringify({ s, firstStyle, current }),
              );
            const legend = el.querySelector("legend")!.getBoundingClientRect();
            const first = el
              .querySelector("label[data-study-choice]")!
              .getBoundingClientRect();
            return {
              delta: Array.from(el.querySelectorAll("input"), (node) =>
                Math.abs(node.getBoundingClientRect().left - legend.left),
              ),
              overflow: el.scrollWidth - el.clientWidth,
              gap: first.top - legend.bottom,
              top:
                el.querySelector("h3")!.getBoundingClientRect().top -
                el.getBoundingClientRect().top,
              firstStyle,
              ...current,
            };
          }, scale);
          const evidence = JSON.stringify({ count, scale, ...data });
          expect(data.zoom, evidence).toBeCloseTo(scale, 3);
          expect(data.widths, evidence).toEqual(["0px", "0px", "0px", "0px"]);
          if (data.firstStyle.widths.some((w) => w !== "0px"))
            console.log("Recorded zoom transition", evidence);
          expect(data.delta).toHaveLength(count);
          expect(Math.max(...data.delta)).toBeLessThanOrEqual(1);
          expect(data.gap).toBeLessThanOrEqual(16 * scale);
          expect(data.top).toBeLessThanOrEqual(21 * scale);
          expect(data.overflow).toBeLessThanOrEqual(1);
        }
        await widget.evaluate((el) => el.style.removeProperty("zoom"));
      };
      for (const reducedMotion of ["no-preference", "reduce"] as const)
        for (const contrast of ["no-preference", "more"] as const)
          for (const forcedColors of ["none", "active"] as const) {
            console.log(theme, reducedMotion, contrast, forcedColors);
            await page.emulateMedia({ reducedMotion, contrast, forcedColors });
            await expect(
              widget.getByRole("button", { name: "Check answer" }),
            ).toBeDisabled();
            await expect(
              widget.getByText("Meters measure length."),
            ).toHaveCount(0);
            await geometry(2);
            await click("Show hint");
            await expect(widget.getByText("Think of a ruler.")).toBeVisible();
            const wrong = widget.getByRole("radio", {
              name: "Gram",
              exact: true,
            });
            if (hasTouch) await wrong.tap();
            else await wrong.press("Space");
            await expect(wrong).toBeChecked();
            await click("Check answer");
            await expect(
              widget.getByText("Incorrect", { exact: true }),
            ).toBeVisible();
            await click("Next question");
            await geometry(3);
            for (const label of ["Millimeters", "Kilometers"]) {
              const item = widget.getByRole("checkbox", {
                name: label,
                exact: true,
              });
              if (hasTouch) await item.tap();
              else await item.press("Space");
              await expect(item).toBeChecked();
            }
            await click("Check answer");
            await expect(
              widget.getByText("Correct", { exact: true }),
            ).toBeVisible();
            await click("See score");
            await expect(
              widget.getByText("1 of 2 correct", { exact: true }),
            ).toBeVisible();
            await click("Review missed questions");
            await widget
              .getByRole("radio", { name: "Meter", exact: true })
              .check();
            await click("Check answer");
            await click("See score");
            await expect(
              widget.getByText("1 of 1 correct", { exact: true }),
            ).toBeVisible();
            await click("Start over");
            await expect(
              widget.getByText("Question 1 of 2", { exact: true }),
            ).toBeVisible();
            await expect(
              widget.getByRole("radio", { checked: true }),
            ).toHaveCount(0);
            await expect(intro).toHaveCount(1);
            expect(
              await page.evaluate(
                () => document.documentElement.scrollWidth - innerWidth,
              ),
            ).toBeLessThanOrEqual(1);
          }
      await page.screenshot({ path: info.outputPath(theme + "-restart.png") });
    },
  );
}
