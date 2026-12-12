import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { captureCandidateVisual } from "./candidate-visual-evidence";
import { waitForKovaHydration } from "./hydration";

type ThemeMode = "light" | "dark";

test.setTimeout(45_000);

const themeByProject = new Map<string, ThemeMode>([
  ["desktop-1440x900", "light"],
  ["phone-390x844", "dark"],
]);
const authFixtureOrigin = "http://127.0.0.1:8081";
const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "accept, apikey, authorization, content-type, x-client-info",
};

async function installDeterministicAuthGuard(page: Page) {
  const observations = {
    settingsPreflights: 0,
    settingsReads: 0,
    unexpectedFixtureRequests: [] as string[],
    writes: [] as string[],
  };

  await page.route("**/auth/v1/**", async (route) => {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = new URL(request.url());
    const path = url.pathname;
    const isFixtureOrigin = url.origin === authFixtureOrigin;
    const isSettings = /\/auth\/v1\/settings\/?$/u.test(path);

    if (isFixtureOrigin && method === "OPTIONS" && isSettings) {
      observations.settingsPreflights += 1;
      await route.fulfill({
        status: 204,
        headers: corsHeaders,
        body: "",
      });
      return;
    }

    if (isFixtureOrigin && method === "GET" && isSettings) {
      observations.settingsReads += 1;
      await route.fulfill({
        status: 200,
        headers: {
          ...corsHeaders,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          external: {
            google: true,
            email: true,
            apple: false,
            azure: false,
            github: false,
          },
          disable_signup: false,
          mailer_autoconfirm: false,
        }),
      });
      return;
    }

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      observations.writes.push(`${method} ${url.origin}${path}`);
      await route.abort("blockedbyclient");
      return;
    }

    if (isFixtureOrigin) {
      observations.unexpectedFixtureRequests.push(`${method} ${path}`);
      await route.abort("blockedbyclient");
      return;
    }

    await route.continue();
  });

  return observations;
}

test.beforeEach(({ page: _page }, testInfo) => {
  test.skip(
    !themeByProject.has(testInfo.project.name),
    "The auth visual gate intentionally covers one complementary theme at each target viewport.",
  );
});

test("guest auth dialog visual baseline", async ({ page }, testInfo) => {
  const theme = themeByProject.get(testInfo.project.name)!;
  const authNetwork = await installDeterministicAuthGuard(page);

  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript((mode: ThemeMode) => {
    window.localStorage.setItem("kova-theme-mode", mode);
  }, theme);

  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  expect(new URL(page.url()).origin).toBe(authFixtureOrigin);
  await waitForKovaHydration(page);

  const dialog = page.getByRole("dialog", { name: "Log in to Kova", exact: true });
  const email = dialog.getByLabel("Email address");
  const googleButton = dialog.getByRole("button", {
    name: "Continue with Google",
  });
  await expect(dialog).toBeVisible();
  await expect(email).toBeFocused();
  await expect(googleButton).toBeEnabled({ timeout: 15_000 });
  await expect(googleButton).toHaveAttribute("aria-busy", "false");
  await expect(googleButton.locator(".animate-spin")).toHaveCount(0);
  const logo = dialog.locator('img[src="/kova-logo.png"]');
  await expect(logo).toBeVisible();
  await expect
    .poll(() =>
      logo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  expect(authNetwork.settingsReads).toBe(1);
  expect(authNetwork.settingsPreflights).toBe(0);
  expect(authNetwork.unexpectedFixtureRequests).toEqual([]);

  await page.evaluate(() => document.fonts.ready);
  const controlFont = await email.evaluate((element) => getComputedStyle(element).fontFamily);
  await expect(dialog.getByRole("heading", { name: "Log in to Kova", exact: true })).toHaveCSS(
    "font-family",
    controlFont,
  );
  await expect(dialog.getByRole("button", { name: "Continue", exact: true })).toHaveCSS(
    "font-family",
    controlFont,
  );
  await expect(googleButton).toHaveCSS("font-family", controlFont);
  await expect(logo).toHaveCSS("width", "32px");
  await expect(logo).toHaveCSS("height", "32px");
  await dialog.evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });

  expect(authNetwork.writes).toEqual([]);
  expect(authNetwork.unexpectedFixtureRequests).toEqual([]);
  try {
    await expect(page).toHaveScreenshot("guest-auth-dialog.png", {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.005,
      scale: "css",
    });
  } catch (error) {
    // Temporary evidence handoff: the isolated guest fixture has no real account data.
    // Export only the failed phone capture, never update a baseline automatically.
    if (testInfo.project.name === "phone-390x844") {
      const png = await readFile(testInfo.outputPath("guest-auth-dialog-actual.png"));
      const encoded = png.toString("base64");
      for (let offset = 0; offset < encoded.length; offset += 3000) {
        console.log(`KOVA_AUTH_BASELINE_PNG ${offset} ${encoded.slice(offset, offset + 3000)}`);
      }
    }
    throw error;
  }
  await captureCandidateVisual(page, testInfo, `guest-auth-dialog-${theme}`);
  expect(authNetwork.writes).toEqual([]);
  expect(authNetwork.unexpectedFixtureRequests).toEqual([]);
});
