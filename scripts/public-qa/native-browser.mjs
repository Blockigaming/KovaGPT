import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { routes, themes } from "./matrix.mjs";
import { inspectFrame } from "./render.mjs";

const origin = "http://127.0.0.1:4189";
const output = "native-evidence";
const menu = 'button[aria-controls="public-mobile-navigation"]';
const search = 'input[aria-label="Search support"]';
const email = "#public-sign-in-email";
const panel = "details.pricing-detailed-comparison";
const key = "element-6066-11e4-a52e-4f735466cecf";

export function safariTarget(target, udid) {
  if (target === "Mac") return { browserName: "safari", platformName: "mac" };
  assert.ok(["iPhone", "iPad"].includes(target));
  assert.match(udid, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
  return {
    browserName: "safari",
    platformName: "ios",
    "safari:useSimulator": true,
    "safari:deviceType": target,
    "safari:deviceUDID": udid,
  };
}
async function safari(target) {
  assert.equal(process.platform, "darwin");
  async function send(path, data) {
    const response = await fetch("http://127.0.0.1:4445" + path, {
      method: data === null ? "DELETE" : data === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
      body: data == null ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(120000),
    });
    const { value } = await response.json();
    if (!response.ok || value?.error)
      throw Error(value?.message || "SafariDriver error " + response.status);
    return value;
  }
  const requested = safariTarget(target, process.env.SIM_UDID);
  const { sessionId, capabilities } = await send("/session", {
    capabilities: { alwaysMatch: requested },
  });
  assert.ok(sessionId);
  const call = (path, data) => send("/session/" + sessionId + path, data);
  const element = async (selector) => {
    const el = await call("/element", { using: "css selector", value: selector });
    assert.ok(el[key]);
    return "/element/" + el[key];
  };
  return {
    identity: {
      requested,
      browser: capabilities.browserName,
      version: capabilities.browserVersion,
      platform: capabilities.platformName,
    },
    go: (url) => call("/url", { url }),
    evaluate: (fn, ...args) =>
      call("/execute/sync", { script: "return (" + fn.toString() + ")(...arguments)", args }),
    click: async (selector) => call((await element(selector)) + "/click", {}),
    type: async (selector, text) => call((await element(selector)) + "/value", { text }),
    screenshot: async () => Buffer.from(await call("/screenshot"), "base64"),
    close: () => call("", null),
  };
}

export function playwrightDriver(page, identity) {
  return {
    identity,
    go: async (url) => {
      const r = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      assert.ok(r?.ok());
    },
    evaluate: (fn, ...args) => page.evaluate(fn, args[0]),
    click: (selector) => page.locator(selector).first().click({ timeout: 15000 }),
    type: (selector, text) => page.locator(selector).first().pressSequentially(text),
    screenshot: () => page.screenshot({ type: "png", timeout: 15000 }),
    close: () => page.close(),
  };
}
async function android() {
  assert.equal(process.platform, "linux");
  const { _android } = await import("playwright-core");
  const devices = await _android.devices({ omitDriverInstall: true });
  assert.equal(devices.length, 1);
  const device = devices[0];
  assert.match(device.serial(), /^emulator-\d+$/);
  device.setDefaultTimeout(60000);
  const context = await device.launchBrowser({
    pkg: "com.android.chrome",
    viewport: null,
    acceptDownloads: false,
    serviceWorkers: "block",
  });
  await context.route("**/*", (r) =>
    new URL(r.request().url()).origin === origin && ["HEAD", "GET"].includes(r.request().method())
      ? r.continue()
      : r.abort("blockedbyclient"),
  );
  const page = context.pages()[0] || (await context.newPage());
  return {
    ...playwrightDriver(page, {
      browser: "Chrome",
      serial: device.serial(),
      model: device.model(),
    }),
    close: async () => {
      try {
        await context.close();
      } finally {
        await device.close();
      }
    },
  };
}

async function wait(driver, predicate, arg) {
  const limit = Date.now() + 30000;
  do {
    if (await driver.evaluate(predicate, arg)) return;
    await sleep(120);
  } while (Date.now() < limit);
  throw Error("Condition timed out: " + predicate.toString() + " " + JSON.stringify(arg));
}
// This predicate is serialized into SafariDriver and Playwright. Hydration can
// finish while the router is still displaying an accessible loading heading.
export function renderedPageReady({ path, theme }, doc = document) {
  const heading = doc.querySelector(path === "/" ? "main h1#public-home-title" : "main h1");
  return Boolean(
    doc.documentElement.dataset.kovaHydration === "ready" &&
    doc.defaultView.getComputedStyle(doc.documentElement).colorScheme === theme &&
    doc.fonts.status === "loaded" &&
    heading?.getClientRects().length &&
    !heading.closest(
      '[aria-busy="true"],[inert],[data-kova-home-route-loading],[data-kova-loading-destination]',
    ) &&
    (path !== "/" || doc.querySelector("#public-sign-in-email")?.getClientRects().length),
  );
}

export async function checkRoute(driver, route, theme) {
  const path = route.split("#")[0];
  await driver.go(origin + path);
  await wait(driver, renderedPageReady, { path, theme });
  if (route.includes("#compare-plans")) {
    await driver.click(panel + " > summary");
    await wait(
      driver,
      () =>
        !!document.querySelector("details[open] .pricing-detail-feature")?.getClientRects().length,
    );
  }
  const state = await driver.evaluate(() => ({
    url: location.href,
    agent: navigator.userAgent,
    touch: navigator.maxTouchPoints,
    heading: document
      .querySelector(location.pathname === "/" ? "main h1#public-home-title" : "main h1")
      .innerText.trim(),
    error: !!document.querySelector("#not-found-title,#route-error-title"),
    width: innerWidth,
    height: innerHeight,
    dpr: devicePixelRatio,
    screen: [screen.width, screen.height],
    motion: matchMedia("(prefers-reduced-motion:reduce)").matches,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    controls: document.querySelectorAll(
      "main a[href],main button,main input,main select,main summary",
    ).length,
  }));
  assert.equal(new URL(state.url).origin, origin);
  assert.equal(new URL(state.url).pathname, path);
  assert.ok(
    !state.error && state.heading && state.overflow <= 1 && state.width > 0 && state.height > 0,
    JSON.stringify(state),
  );
  assert.doesNotMatch(state.heading, /^loading(?:\s|…|\.|$)/i);
  assert.ok(
    await driver.evaluate(renderedPageReady, { path, theme }),
    "Page returned to a loading state",
  );
  const pixels = await driver.screenshot();
  assert.ok(
    await driver.evaluate(renderedPageReady, { path, theme }),
    "Page changed during capture",
  );
  const { width, height } = await sharp(pixels).metadata();
  assert.ok(width >= state.width - 1 && height >= state.height - 1, "Incomplete native viewport");
  state.image = await inspectFrame(pixels, width, height);
  state.actions = [];
  if (await driver.evaluate((s) => !!document.querySelector(s)?.getClientRects().length, menu)) {
    await driver.click(menu);
    await wait(
      driver,
      (s) =>
        document.querySelector(s).getAttribute("aria-expanded") === "true" &&
        !!document.querySelector("#public-mobile-navigation")?.getClientRects().length,
      menu,
    );
    await driver.click(menu);
    await wait(
      driver,
      (s) =>
        document.querySelector(s).getAttribute("aria-expanded") === "false" &&
        !document.querySelector("#public-mobile-navigation"),
      menu,
    );
    state.actions.push("open and close navigation");
  }
  if (path === "/contact-support") {
    await driver.click(search);
    await wait(driver, (s) => document.activeElement === document.querySelector(s), search);
    await driver.type(search, "billing");
    await wait(
      driver,
      () => !!document.querySelector(".kova-support-answer")?.getClientRects().length,
    );
    await driver.click('button[aria-label="Clear search"]');
    await wait(
      driver,
      (s) =>
        document.querySelector(s).value === "" &&
        document.activeElement === document.querySelector(s),
      search,
    );
    state.actions.push("search, clear and return focus");
  }
  if (path === "/") {
    await driver.click(".public-home-launch");
    await wait(driver, (s) => document.activeElement === document.querySelector(s), email);
    state.actions.push("focus sign-in email");
  }
  if (route.includes("#compare-plans")) {
    await driver.click(panel + " > summary");
    await wait(driver, (s) => !document.querySelector(s).open, panel);
    state.actions.push("open and close comparison");
  }
  return state;
}

export async function runNative(driver, target, sha) {
  mkdirSync(output, { recursive: true });
  const file = output + "/" + target + ".jsonl";
  writeFileSync(file, "");
  const passed = new Set(),
    failures = [];
  try {
    await driver.go(origin + "/terms");
    for (const theme of themes) {
      await driver.evaluate((t) => localStorage.setItem("kova-theme-mode", t), theme);
      for (const [i, route] of routes.entries()) {
        const row = { target, environment: driver.identity, sha, theme, route, page: i + 1 };
        try {
          row.state = await checkRoute(driver, route, theme);
          if (target === "Android") assert.match(row.state.agent, /Android.*Chrome\//);
          else assert.match(row.state.agent, /Version\/.+Safari\//);
          if (target !== "Mac") assert.ok(row.state.touch > 0);
          passed.add(theme + " " + route);
        } catch (error) {
          row.failure = error.message;
          failures.push(theme + " " + route + " " + error.message);
          console.error(failures.at(-1));
          const screenshot = await driver.screenshot().catch(() => null);
          if (screenshot)
            writeFileSync(output + "/" + target + "-" + theme + "-" + (i + 1) + ".png", screenshot);
        }
        appendFileSync(file, JSON.stringify(row) + "\n");
      }
    }
    assert.deepEqual(failures, []);
    assert.equal(passed.size, 100);
    console.log("Completed", passed.size, "native browser checks for", target);
  } finally {
    await driver.close();
  }
}
if (import.meta.main) {
  const { NATIVE_TARGET: target, KOVA_BUILD_SHA: sha } = process.env;
  assert.match(sha, /^[a-f0-9]{40}$/);
  await runNative(target === "Android" ? await android() : await safari(target), target, sha);
}
