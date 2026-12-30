import { expect, test, type Locator } from "@playwright/test";
import { coreFixture } from "../e2e/core-app-fixture";
import { waitForKovaHydration } from "../e2e/hydration";

const sentAt = Date.UTC(2026, 10, 17, 15, 5);
const replyAt = sentAt + 60_000;
const messages = [
  { id: "timestamp-legacy", role: "user" as const, content: "Older message without a timestamp." },
  { id: "timestamp-prompt", role: "user" as const, content: "Hello KovaGPT", createdAt: sentAt },
  {
    id: "timestamp-reply",
    role: "assistant" as const,
    content: "Hello! How can I help?",
    createdAt: replyAt,
  },
];

// CSS zoom can deliver resize and reading-anchor compensation on later frames,
// especially on WebKit. Establish a baseline only once the real scrollport and
// its message layout have stopped changing; do not suppress that compensation.
async function stableGeometry(transcript: Locator) {
  return transcript.evaluate(async (root) => {
    await document.fonts.ready;
    const read = () => ({
      vertical: root.scrollTop,
      documentWidth: document.documentElement.scrollWidth,
      height: root.clientHeight,
      scrollHeight: root.scrollHeight,
      width: root.clientWidth,
      rows: Array.from(root.querySelectorAll("[data-message-id]"), (row) => {
        const rect = row.getBoundingClientRect();
        return [rect.top, rect.height, rect.width];
      }),
    });
    let previous = read();
    let stable = 0;
    const deadline = performance.now() + 5_000;
    while (stable < 5) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const next = read();
      stable = JSON.stringify(next) === JSON.stringify(previous) ? stable + 1 : 0;
      previous = next;
      if (performance.now() > deadline) throw new Error("Transcript layout did not settle");
    }
    return previous;
  });
}

async function swipe(transcript: Locator, direction: "left" | "right" | "vertical" | "pinch") {
  return transcript.evaluate((root, direction) => {
    const target = root.querySelector('[data-message-id="timestamp-reply"]')!;
    // Compare within one browser task, so a concurrent resize cannot look like
    // a scroll caused by the synthetic gesture.
    const beforeVertical = root.scrollTop;
    const beforeWidth = document.documentElement.scrollWidth;
    const emit = (
      type: string,
      points: Array<{ identifier: number; clientX: number; clientY: number }>,
    ) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "touches", { value: points });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    emit("touchstart", [{ identifier: 1, clientX: 190, clientY: 100 }]);
    const point = {
      identifier: 1,
      clientX: direction === "right" ? 290 : direction === "vertical" ? 189 : 50,
      clientY: direction === "vertical" ? 210 : 102,
    };
    const prevented = emit(
      "touchmove",
      direction === "pinch" ? [point, { identifier: 2, clientX: 140, clientY: 100 }] : [point],
    );
    const row = target.getBoundingClientRect();
    const stamp = target.querySelector("time")!.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    return {
      prevented,
      active: root.hasAttribute("data-timestamps-active"),
      stampLeft: stamp.left,
      stampRight: stamp.right,
      rootLeft: rootRect.left,
      rootRight: rootRect.right,
      rowRight: row.right,
      beforeVertical,
      beforeWidth,
      vertical: root.scrollTop,
      documentWidth: document.documentElement.scrollWidth,
    };
  }, direction);
}

async function finishTouch(transcript: Locator, event: "touchend" | "touchcancel" = "touchend") {
  await transcript.evaluate(
    (root, event) => root.dispatchEvent(new Event(event, { bubbles: true })),
    event,
  );
  await expect(transcript).not.toHaveAttribute("data-timestamps-active", "true");
}

for (const theme of ["light", "dark"] as const) {
  test(`timestamp gestures preserve the conversation in ${theme}`, async ({ page }, testInfo) => {
    await coreFixture(page, theme, "free", { accountHistory: true, savedMessages: messages });
    await page.goto("/");
    await waitForKovaHydration(page);
    const transcript = page.locator("[data-chat-timestamp-transcript]");
    const reply = page.locator('[data-message-id="timestamp-reply"]');
    const composer = page.getByRole("textbox", { name: "Message KovaGPT" });
    // The fixture seeds pending-active chatA before startup. The app restores
    // that conversation asynchronously after hydration and account resolution.
    // Wait for the actual message instead of guessing that the empty home is
    // present while the transcript's lazy component is still mounting.
    await expect(reply).toBeVisible({ timeout: 30_000 });
    await expect(transcript).toBeVisible();
    await expect(composer).toBeEditable();
    await expect(page.locator('[data-message-id="timestamp-prompt"] time')).toHaveAttribute(
      "datetime",
      new Date(sentAt).toISOString(),
    );
    await expect(reply.locator("time")).toHaveAttribute(
      "datetime",
      new Date(replyAt).toISOString(),
    );
    await expect(page.locator('[data-message-id="timestamp-legacy"] time')).toHaveCount(0);
    await composer.fill("Draft stays here");

    for (const contrast of ["no-preference", "more"] as const) {
      await page.emulateMedia({ colorScheme: theme, contrast });
      for (const zoom of [1, 1.25, 1.5]) {
        await page.evaluate((zoom) => {
          document.documentElement.style.zoom = String(zoom);
        }, zoom);
        await expect(reply.locator("time")).toBeHidden();
        const before = await stableGeometry(transcript);
        for (const direction of ["right", "vertical", "pinch"] as const) {
          const rejected = await swipe(transcript, direction);
          expect(rejected.active, direction).toBe(false);
          expect(rejected.prevented, direction).toBe(false);
          expect(rejected.vertical, direction).toBe(rejected.beforeVertical);
          await finishTouch(transcript);
        }
        const revealed = await swipe(transcript, "left");
        expect(revealed.active).toBe(true);
        expect(revealed.prevented).toBe(true);
        expect(revealed.beforeVertical).toBe(before.vertical);
        expect(revealed.vertical).toBe(revealed.beforeVertical);
        expect(revealed.documentWidth).toBeLessThanOrEqual(revealed.beforeWidth + 1);
        expect(revealed.documentWidth).toBeLessThanOrEqual(before.documentWidth + 1);
        expect(revealed.stampLeft).toBeGreaterThanOrEqual(revealed.rootLeft - 1);
        expect(revealed.stampRight).toBeLessThanOrEqual(revealed.rootRight + 2);
        expect(revealed.stampLeft).toBeCloseTo(revealed.rowRight, 0);
        await expect(reply.locator("time")).toBeVisible();
        if (contrast === "no-preference" && zoom === 1) {
          await testInfo.attach(`timestamps-${theme}-${testInfo.project.name}.png`, {
            body: await page.screenshot(),
            contentType: "image/png",
          });
        }
        await finishTouch(transcript, "touchcancel");
        await expect(reply.locator("time")).toBeHidden();
        expect((await stableGeometry(transcript)).vertical).toBe(before.vertical);

        const wheel = await transcript.evaluate((root) => {
          const target = root.querySelector('[data-message-id="timestamp-reply"]')!;
          const beforeVertical = root.scrollTop;
          const event = new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            deltaX: 140,
            deltaY: 0,
          });
          target.dispatchEvent(event);
          return {
            active: root.hasAttribute("data-timestamps-active"),
            prevented: event.defaultPrevented,
            beforeVertical,
            vertical: root.scrollTop,
          };
        });
        expect(wheel.active).toBe(true);
        expect(wheel.prevented).toBe(true);
        expect(wheel.beforeVertical).toBe(before.vertical);
        expect(wheel.vertical).toBe(wheel.beforeVertical);
        await expect(transcript).not.toHaveAttribute("data-timestamps-active", "true");
        expect((await stableGeometry(transcript)).vertical).toBe(before.vertical);

        const verticalWheel = await transcript.evaluate((root) => {
          const event = new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            deltaX: 3,
            deltaY: 120,
          });
          root.dispatchEvent(event);
          return {
            active: root.hasAttribute("data-timestamps-active"),
            prevented: event.defaultPrevented,
          };
        });
        expect(verticalWheel).toEqual({ active: false, prevented: false });
        await transcript.focus();
        await page.keyboard.press("Shift+ArrowLeft");
        await expect(reply.locator("time")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(reply.locator("time")).toBeHidden();
        await expect(composer).toHaveValue("Draft stays here");
      }
    }
    await page.evaluate(() => {
      document.documentElement.style.zoom = "";
    });
    await page.emulateMedia({ forcedColors: "active" });
    await transcript.focus();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(reply.locator("time")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reply.locator("time")).toBeHidden();
  });
}
