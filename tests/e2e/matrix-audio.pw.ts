import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const)
  test("Private audio controls and local loop " + theme, async ({ page }, info) => {
    async function capture(kind: string) {
      const card = page.locator('[data-chat-audio="' + kind + '"]');
      await expect(card).toBeInViewport();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: "audio-review/" + info.project.name + "-" + theme + "-" + kind + ".png",
        animations: "disabled",
      });
    }
    await fixture(page, theme, true, false, "plus");
    const calls: { kind: string; seconds: number }[] = [];
    await page.route("**/api/audio-preview", (route) => {
      calls.push(route.request().postDataJSON());
      const bytes = calls[calls.length - 1].seconds * 16000;
      const wav = Buffer.alloc(bytes + 44);
      wav.write("RIFF");
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt32LE(65537, 20);
      wav.writeUInt32LE(8000, 24);
      wav.writeUInt32LE(16000, 28);
      wav.writeUInt32LE(1048578, 32);
      wav.write("data", 36);
      wav.writeUInt32LE(bytes, 40);
      return route.fulfill({ contentType: "audio/wav", body: wav });
    });
    await page.goto("/");
    await waitForKovaHydration(page);
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const composer = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await composer.fill("Make a 5 minute piano instrumental");
    await click("Send message");
    await expect(page.getByLabel("Instrumental", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Create audio" })).toHaveCount(0);
    const track = page.locator('[data-chat-audio="music"]');
    await capture("music");
    for (const name of [
      "Mute",
      "Unmute",
      "Play",
      "Pause",
      "Resume",
      "Stop",
      "Back 10 seconds",
      "Forward 10 seconds",
    ])
      await track.getByRole("button", { name, exact: true }).click();
    await expect(track.getByRole("button", { name: /Repeat|Shuffle/ })).toHaveCount(0);
    await expect(track.locator("audio")).toHaveJSProperty("loop", false);
    await track.getByRole("slider").press("Home");
    await composer.fill("Generate a sound effect of soft rain");
    await click("Send message");
    const player = page.locator('[data-chat-audio="effect"]');
    await capture("effect");
    await expect(player.locator("audio")).toHaveJSProperty("loop", true);
    for (const name of ["Play", "Pause", "Resume", "Stop", "Play", "Stop"])
      await player.getByRole("button", { name, exact: true }).click();
    expect(calls.map((c) => [c.kind, c.seconds])).toEqual([
      ["music", 300],
      ["effect", 30],
    ]);
    await expect(player.getByRole("link", { name: "Download audio" })).toBeVisible();
  });
