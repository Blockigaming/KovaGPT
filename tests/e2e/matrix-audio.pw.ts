import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const)
  test("Private audio controls and local loop " + theme, async ({ page }) => {
    await fixture(page, theme, true, false, "plus");
    const calls: { kind: string; seconds: number }[] = [];
    await page.route("**/api/audio-preview", (route) => {
      calls.push(route.request().postDataJSON());
      const wav = Buffer.alloc(16044);
      wav.write("RIFF");
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt32LE(65537, 20);
      wav.writeUInt32LE(8000, 24);
      wav.writeUInt32LE(16000, 28);
      wav.writeUInt32LE(1048578, 32);
      wav.write("data", 36);
      wav.writeUInt32LE(16000, 40);
      return route.fulfill({ contentType: "audio/wav", body: wav });
    });
    await page.goto("/");
    await waitForKovaHydration(page);
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("Attach");
    await click("Create audio");
    const slider = page.getByRole("slider", { name: "Music length" });
    await expect(slider).toHaveValue("90");
    const duration = page.locator(".audio-draft output");
    await expect(duration).toHaveText("1:30");
    const checkDuration = async () => {
      expect(
        await duration.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth;
        }),
      ).toBe(true);
      await expect(slider).toBeInViewport({ ratio: 1 });
    };
    await checkDuration();
    await slider.press("End");
    await expect(duration).toHaveText("5:00");
    await checkDuration();
    await expect(slider).toHaveValue("300");
    await page.getByLabel("Describe audio").fill("Quiet piano");
    await click("Create");
    await expect(page.getByLabel("Your audio")).toBeVisible();
    await click("Sound effects");
    await page.getByLabel("Describe audio").fill("Soft rain");
    await click("New take");
    await click("Play");
    await click("Pause");
    await click("Resume");
    await click("Stop");
    await click("Play");
    await click("Stop");
    expect(calls.map((c) => [c.kind, c.seconds])).toEqual([
      ["music", 300],
      ["effect", 30],
    ]);
    await expect(page.getByRole("link", { name: "Download audio" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(slider).toHaveCount(0);
  });
