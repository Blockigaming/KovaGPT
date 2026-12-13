import { expect, type BrowserContext, type Page } from "@playwright/test";
import { PUBLIC_REVIEW_PATHS } from "../../src/lib/seo-policy.mjs";
import { coreFixture, reviewProject } from "../e2e/core-app-fixture";
import { fixture, origin } from "../e2e/actual-app-fixture";
import { applyAccountState, type AccountState } from "./account-states";

// Shared setup for the temporary verification sweeps (runner branch only).
export const scope = process.env.SWEEP_SCOPE ?? "workspace";
export const tier = (process.env.SWEEP_TIER ?? "plus") as "free" | "plus" | "pro";
export const state = (process.env.SWEEP_STATE ?? "default") as AccountState | "signed-out";
export const theme = (process.env.SWEEP_THEME ?? "dark") as "dark" | "light";
export const shard = Number(process.env.SWEEP_SHARD ?? 0);
export const shards = Number(process.env.SWEEP_SHARDS ?? 1);

export const settingsSections = [
  "profile",
  "voice",
  "appearance",
  "responses",
  "notifications",
  "connections",
  "cloud-browser",
  "privacy",
  "usage",
  "billing",
  "memory",
  "security",
  "storage",
  "shortcuts",
  "email",
  "parental",
  "report",
  "help",
  "about",
  "location",
  "family",
];
export const workspaceRoutes = [
  "/",
  "/images",
  "/library",
  "/projects",
  `/projects/${reviewProject.id}`,
  "/apps",
  "/scheduled-tasks",
  "/inbox",
  "/notifications",
  "/memory",
  "/brain",
  "/goals",
  "/files",
  "/finances",
  "/maps",
  "/team",
  "/organization",
  "/audit-log",
  "/trusted-contacts",
  "/share-inbox",
  "/sites",
  "/study",
  "/work",
  "/write",
  "/kovas",
  "/modes",
  "/context-packs",
  "/knowledge-graph",
  "/prompt-studio",
  "/discovery",
  "/summary",
  "/omega",
  "/developers/console",
  "/developers/connections",
  "/connect",
  "/assistants",
  "/subscribe",
  "/checkout/return",
  "/pricing",
  "/status",
  "/help",
  "/contact-support",
  "/download",
  "/writing",
  "/translate",
  "/getting-started",
  "/academy",
  "/email",
  "/admin",
  "/developers/authorize",
  "/oauth/consent",
  "/settings/profile",
  "/reset-password",
  "/unsubscribe",
  ...settingsSections.map((section) => `/?settings=${section}`),
];
export const allRoutes =
  scope === "public" ? [...PUBLIC_REVIEW_PATHS, "/login", "/signup"] : workspaceRoutes;
export const only = (process.env.SWEEP_ONLY ?? "").split(",").filter(Boolean);
export const routes = only.length
  ? allRoutes.filter((route) => only.includes(route))
  : allRoutes.filter((_, index) => index % shards === shard);

export async function preparePage(page: Page, context: BrowserContext) {
  if (scope === "workspace" && state === "signed-out") {
    await fixture(page, theme, false);
  } else if (scope === "workspace") {
    await coreFixture(page, theme, tier);
    await applyAccountState(page, state, tier);
  } else {
    await context.addInitScript((value) => localStorage.setItem("kova-theme-mode", value), theme);
    // On the live site (SWEEP_BASE) only GET and HEAD to the site itself leave the browser.
    const site = process.env.SWEEP_BASE ? new URL(process.env.SWEEP_BASE).origin : origin;
    await context.route("**/*", (route) => {
      const request = route.request();
      const readOnly = !process.env.SWEEP_BASE || ["GET", "HEAD"].includes(request.method());
      return new URL(request.url()).origin === site && readOnly
        ? route.continue()
        : route.abort("blockedbyclient");
    });
  }
}

export async function openRoute(page: Page, route: string) {
  const response = await page.goto(route, { waitUntil: "domcontentloaded" });
  if (process.env.SWEEP_BASE)
    await page
      .locator('html[data-kova-hydration="ready"]')
      .waitFor({ state: "attached", timeout: 30_000 })
      .catch(() => page.waitForLoadState("load").catch(() => {}));
  else
    await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
      timeout: 30_000,
    });
  await page.evaluate(() => document.fonts.ready);
  if (route.includes("?settings=") && state !== "signed-out")
    await page.getByRole("dialog").first().waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(250);
  return response?.status() ?? 0;
}
