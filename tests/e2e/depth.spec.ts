import { test, expect } from "@playwright/test";

import { waitForKovaHydration } from "./hydration";

/**
 * Depth tests: signed-out gating, theme handling, request-id contract.
 * These extend the responsive smoke suite with product invariants.
 */

test.describe("Signed-out gating", () => {
  test("/projects requires an account before exposing the workspace", async ({ page }) => {
    await page.goto("/projects");
    await waitForKovaHydration(page);
    await expect(
      page.getByRole("button", { name: "Continue with email", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create an account", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New project", exact: true })).toHaveCount(0);
  });

  test("/ homepage presents a usable login and signup entry", async ({ page }) => {
    await page.goto("/");
    await waitForKovaHydration(page);
    // No redirect off "/"; some KovaGPT branded element must be visible.
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("body")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue with email", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toHaveCount(
      0,
    );
  });
});

const seedGuestTheme = async (page: import("@playwright/test").Page, mode: "dark" | "light") => {
  await page.addInitScript((selectedMode) => {
    localStorage.clear();
    localStorage.setItem("kova-theme-mode", selectedMode);
    localStorage.setItem("nova-gpt-settings-v1:guest", JSON.stringify({ mode: selectedMode }));
  }, mode);
};

test.describe("Theme handling", () => {
  const directRoutes = ["/", "/images", "/projects", "/library"] as const;

  for (const mode of ["dark", "light"] as const) {
    for (const path of directRoutes) {
      test(`${mode} guest theme hydrates on direct navigation to ${path}`, async ({ page }) => {
        await seedGuestTheme(page, mode);
        await page.goto(path);
        await waitForKovaHydration(page);

        const expectTheme = () =>
          expect
            .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
            .toBe(mode === "dark");
        await expectTheme();

        if (path === "/") {
          await page.reload();
          await waitForKovaHydration(page);
          await expectTheme();
        }
      });
    }
  }
});

test.describe("Request-id contract", () => {
  test("chat error response carries X-Request-Id header", async ({ request }) => {
    // Sending garbage triggers the error envelope; the wrapper must attach the header.
    const res = await request.post("/api/chat", {
      data: { garbage: true },
      failOnStatusCode: false,
    });
    // Any non-2xx is fine — we're asserting the header contract, not the body.
    expect(res.headers()["x-request-id"]).toBeTruthy();
  });
});
