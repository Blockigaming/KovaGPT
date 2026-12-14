import { expect, type BrowserContext, type Page } from "@playwright/test";
import { PUBLIC_REVIEW_PATHS } from "../../src/lib/seo-policy.mjs";
import { coreFixture, reviewProject } from "../e2e/core-app-fixture";
import { chatA, fixture, origin, owner } from "../e2e/actual-app-fixture";
import { applyAccountState, applyOrganizationData, type AccountState } from "./account-states";

// Shared setup for the temporary verification sweeps (runner branch only).
export const scope = process.env.SWEEP_SCOPE ?? "workspace";
export const tier = (process.env.SWEEP_TIER ?? "plus") as "free" | "plus" | "pro";
export const state = (process.env.SWEEP_STATE ?? "default") as AccountState | "signed-out";
export const theme = (process.env.SWEEP_THEME ?? "dark") as "dark" | "light";
// SWEEP_MODE=system stores KovaGPT's "System" theme; SWEEP_THEME then sets the device's colour scheme.
export const themeMode = process.env.SWEEP_MODE === "system" ? "system" : theme;
// KovaGPT's own Appearance choices (text size, density, font, accent and so on), as JSON.
export const appearance = JSON.parse(process.env.SWEEP_APPEARANCE || "{}") as Record<
  string,
  unknown
>;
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
  "/admin/kovas",
  "/auth",
  `/share/${"a".repeat(64)}`,
  `/projects/${reviewProject.id}/chat/${chatA}`,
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
    await applyOrganizationData(page, state);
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
  // diag: print the cause of React's recovered render errors.
  await page.addInitScript(() => {
    window.addEventListener("error", (event) => {
      const error = event.error as (Error & { cause?: unknown }) | undefined;
      const cause = error?.cause as Error | undefined;
      console.log(
        `SWEEP_ERRCAUSE|${error?.message}|${cause?.name}: ${cause?.message}|${cause?.stack?.split("\n").slice(0, 6).join(" <- ")}`,
      );
    });
  });
  page.on("console", (message) => {
    if (message.text().startsWith("SWEEP_ERRCAUSE")) console.log(message.text());
  });
  // A page script added after the fixture's own page scripts runs after them, so these choices
  // win. (A context script has no set order against page scripts and could be overwritten.)
  if (themeMode === "system" || Object.keys(appearance).length)
    await page.addInitScript(
      ({ owner, mode, patch }) => {
        localStorage.setItem("kova-theme-mode", mode);
        for (const key of [`nova-gpt-settings-v1:${owner}`, "nova-gpt-settings-v1:guest"]) {
          const saved = (() => {
            try {
              return JSON.parse(localStorage.getItem(key) || "{}") as Record<string, unknown>;
            } catch {
              return {};
            }
          })();
          localStorage.setItem(key, JSON.stringify({ ...saved, ...patch, mode }));
        }
      },
      { owner, mode: themeMode, patch: appearance },
    );
}

// A page that has not even parsed after 90s is stuck, not slow. Firefox under heavy CI
// load very rarely leaves a navigation waiting forever; log it and load the page again,
// so a page that really hangs still fails on the second try.
async function firstLoad(page: Page, route: string) {
  try {
    return await page.goto(route, { waitUntil: "domcontentloaded", timeout: 90_000 });
  } catch (error) {
    if (!/Timeout .*exceeded/.test(String(error))) throw error;
    console.log(`SWEEP_SLOW_LOAD|${route}|no DOMContentLoaded after 90s, loading again`);
    await page.goto("about:blank").catch(() => {});
    return page.goto(route, { waitUntil: "domcontentloaded", timeout: 90_000 });
  }
}

export async function openRoute(page: Page, route: string) {
  let response = await firstLoad(page, route);
  // Firefox drops the emulated device colour scheme when KovaGPT's Cross-Origin-Opener-Policy
  // moves the page to a new process. Set it again on that page and load once more, so the page
  // starts with the right scheme.
  const deviceDark = await page
    .evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches)
    .catch(() => theme === "dark");
  if (deviceDark !== (theme === "dark")) {
    await page.emulateMedia({ colorScheme: theme });
    // Firefox aborts a new navigation while the first load is still running.
    await page.waitForLoadState("load").catch(() => {});
    response = await page
      .goto(route, { waitUntil: "domcontentloaded" })
      .catch(async (error: Error) => {
        if (!String(error.message).includes("NS_BINDING_ABORTED")) throw error;
        await page.waitForLoadState("load").catch(() => {});
        return page.goto(route, { waitUntil: "domcontentloaded" });
      });
  }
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
  // Lazy pages mount after the shell says it is ready: wait for the page's own main area.
  await page
    .waitForFunction(
      () => {
        const main = document.getElementById("main-content");
        return !!main && main.getBoundingClientRect().height > 0;
      },
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => console.log(`SWEEP_NO_MAIN|${page.url()}`));
  // Check the finished page, not its "Loading…" placeholder.
  await page
    .waitForFunction(
      () =>
        ![...document.querySelectorAll('[role="status"], [aria-busy="true"]')].some(
          (node) =>
            (node as HTMLElement).offsetParent !== null &&
            /^\s*Loading\b/i.test(node.textContent ?? ""),
        ),
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => console.log(`SWEEP_STILL_LOADING|${page.url()}`));
  await assertConditions(page);
  if (route.includes("?settings=") && state !== "signed-out")
    await page.getByRole("dialog").first().waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(250);
  return response?.status() ?? 0;
}

// Fail loudly when a requested condition did not take effect, so a pass always means it was tested.
let conditionsLogged = false;
const readConditions = (page: Page) =>
  page.evaluate(() => {
    const surface = [document.body, document.documentElement]
      .map((node) => getComputedStyle(node).backgroundColor)
      .find((color) => !/rgba\(0, 0, 0, 0\)|transparent/.test(color));
    const [r, g, b] = (surface?.match(/[\d.]+/g) ?? ["255", "255", "255"]).map(Number);
    return {
      paintedDark: 0.2126 * r + 0.7152 * g + 0.0722 * b < 128,
      forced: matchMedia("(forced-colors: active)").matches,
      more: matchMedia("(prefers-contrast: more)").matches,
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
      rootDark: document.documentElement.classList.contains("dark"),
      storedMode: localStorage.getItem("kova-theme-mode") ?? "",
      density: document.documentElement.dataset.kovaDensity ?? "",
      contrast: document.documentElement.dataset.kovaContrast ?? "",
      reading: getComputedStyle(document.documentElement)
        .getPropertyValue("--kova-reading-size")
        .trim(),
      scale: getComputedStyle(document.documentElement)
        .getPropertyValue("--kova-interface-scale")
        .trim(),
    };
  });

function conditionProblems(seen: Awaited<ReturnType<typeof readConditions>>) {
  const signedIn = scope === "workspace" && state !== "signed-out";
  const wrong: string[] = [];
  if ((process.env.SWEEP_FORCED ?? "none") === "active" && !seen.forced)
    wrong.push("forced colours off");
  if (process.env.SWEEP_CONTRAST === "more" && !seen.more) wrong.push("more contrast off");
  if (themeMode === "system" && seen.dark !== (theme === "dark"))
    wrong.push("device colour scheme");
  if (scope === "workspace" && state !== "signed-out" && seen.storedMode !== themeMode)
    wrong.push(`stored theme ${seen.storedMode}`);
  if (seen.rootDark !== (theme === "dark") && scope === "workspace" && state !== "signed-out")
    wrong.push(`theme ${seen.rootDark ? "dark" : "light"}`);
  if (signedIn && appearance.density && seen.density !== appearance.density)
    wrong.push(`density ${seen.density}`);
  if (signedIn && appearance.contrast && seen.contrast !== appearance.contrast)
    wrong.push(`contrast ${seen.contrast}`);
  if (signedIn && appearance.readingSize && seen.reading !== `${appearance.readingSize}px`)
    wrong.push(`reading ${seen.reading}`);
  if (
    signedIn &&
    appearance.interfaceSize &&
    seen.scale !== String(Number(appearance.interfaceSize) / 100)
  )
    wrong.push(`scale ${seen.scale}`);
  return wrong;
}

async function assertConditions(page: Page) {
  let seen = await readConditions(page);
  // What the person sees at the first moment: a signed-in page painted in the wrong theme is a
  // real flash even if the app corrects it a moment later.
  const flash =
    scope === "workspace" &&
    state !== "signed-out" &&
    (process.env.SWEEP_FORCED ?? "none") !== "active" &&
    !Object.keys(appearance).some((key) => key === "interfaceColors") &&
    seen.paintedDark !== (theme === "dark");
  // The rest of the page finishes starting up after the shell, so give its settings a moment.
  let wrong = conditionProblems(seen);
  for (let tries = 0; wrong.length && tries < 25; tries++) {
    await page.waitForTimeout(200);
    seen = await readConditions(page);
    wrong = conditionProblems(seen);
  }
  if (flash) wrong.push(`painted ${theme === "dark" ? "light" : "dark"} at first`);
  if (!conditionsLogged || wrong.length) console.log(`SWEEP_CONDITIONS|${JSON.stringify(seen)}`);
  conditionsLogged = true;
  if (wrong.length) throw new Error(`Sweep condition not applied: ${wrong.join(", ")}`);
}
