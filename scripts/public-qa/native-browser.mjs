import { secondaryControls } from "./secondary-controls.mjs";
import { inspectArtwork } from "./artwork.mjs";
import { artworkSummary } from "./coverage.mjs";
import {
  interceptLink,
  nativeHeader,
  nativeFooter,
  nativeLayoutWidth,
  verifyNavigationLinks,
} from "./native-navigation.mjs";
import { nativePages, verifyNativeSkip } from "./native-parts.mjs";
import { nativeGroups } from "./native-groups.mjs";
import { nativeSupport } from "./native-support.mjs";
import { nativeAccount } from "./native-account.mjs";
import { nativeScenarios } from "./native-scenarios.mjs";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { themes, textSizes } from "./matrix.mjs";
import { inspectFrame } from "./render.mjs";

// Native screenshots are consumed once. Do not hold their decoded
// buffers in libvips across the rest of a hosted Apple shard.
if (process.platform === "darwin" && process.env.NATIVE_TARGET) {
  sharp.cache(false);
  sharp.concurrency(1);
}

const origin = "http://127.0.0.1:4189";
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
// Use a single native finger press in iOS simulators. SafariDriver can
// acknowledge an element click even if the intended target receives no input.
// Never call element.click(), focus() or dispatchEvent() to stand in for it.
export async function simulatorTap(evaluate, perform, selector) {
  return safariPointer(evaluate, perform, selector, "touch");
}

// Use the same measured viewport point for the hit test and the actual
// WebDriver mouse action. A successful element-click command alone does
// not establish which link received the trusted event.
export async function macLinkClick(evaluate, perform, selector) {
  return safariPointer(evaluate, perform, selector, "mouse");
}

function safariPointer(evaluate, perform, selector, pointerType) {
  return verifiedTap(
    evaluate,
    (point) => perform(pointerActions(point, pointerType)),
    selector,
    pointerType,
  );
}

function pointerActions(center, pointerType) {
  const atTarget = {
    type: "pointerMove",
    duration: 0,
    origin: "viewport",
    x: center.x,
    y: center.y,
  };
  return {
    actions: [
      {
        type: "pointer",
        id: pointerType === "touch" ? "finger" : "mouse",
        parameters: { pointerType },
        actions: [
          atTarget,
          { type: "pointerDown", button: 0 },
          { type: "pause", duration: 90 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ],
  };
}

// Android Chrome runs with its own viewport and touch capabilities. Inject
// input through the browser without overriding the device's touch settings.
async function chromeTap(session, point) {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: point.x, y: point.y }],
  });
  await sleep(90);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

export async function verifiedTap(evaluate, press, selector, pointerType = "touch") {
  await evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw Error("Missing tap target: " + s);
    // Scrolling an already reachable menu item can move iOS Safari's
    // toolbar between the DOM hit test and native touch delivery.
    const box = el.getBoundingClientRect();
    const viewport = window.visualViewport;
    if (
      viewport &&
      box.top >= viewport.offsetTop &&
      box.bottom <= viewport.offsetTop + viewport.height &&
      box.left >= viewport.offsetLeft &&
      box.right <= viewport.offsetLeft + viewport.width &&
      el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
    )
      return;
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  }, selector);
  const point = (s) => {
    const el = document.querySelector(s);
    const box = el.getBoundingClientRect();
    const x = Math.floor(box.left + box.width / 2);
    const y = Math.floor(box.top + box.height / 2);
    const hit = document.elementFromPoint(x, y);
    return { x, y, reachable: !!hit && el.contains(hit), hit: hit?.localName ?? null };
  };
  // A focus transition can move the email field while Android is opening
  // the keyboard. Wait for two matching hit tests before the single press.
  const settleBy = Date.now() + 4000;
  let first,
    center = await evaluate(point, selector);
  do {
    first = center;
    await sleep(pointerType === "touch" ? 350 : 100);
    center = await evaluate(point, selector);
    if (
      center.x === first.x &&
      center.y === first.y &&
      center.hit === first.hit &&
      center.reachable === first.reachable
    )
      break;
  } while (Date.now() < settleBy);
  assert.deepEqual(center, first, "Moving tap target: " + selector);
  assert.ok(center.reachable, "Obstructed tap target: " + selector + " " + JSON.stringify(center));
  await evaluate((s) => {
    const target = document.querySelector(s);
    const events = [];
    window.__kovaNativeTap = events;
    const capture = (e) => {
      if (!e.isTrusted) return;
      events.push({
        type: e.type,
        trusted: e.isTrusted,
        pointer: e.pointerType || "",
        onTarget: e.composedPath().includes(target),
        tag: e.target.localName,
        x: Math.round(e.clientX),
        y: Math.round(e.clientY),
      });
    };
    for (const type of ["pointerdown", "click"])
      document.addEventListener(type, capture, { once: true, capture: true });
  }, selector);
  await press(center);
  let events;
  const deadline = Date.now() + 5000;
  do {
    events = await evaluate(() => window.__kovaNativeTap);
    if (events?.length === 2) break;
    await sleep(100);
  } while (Date.now() < deadline);
  assert.ok(
    events?.length === 2 &&
      events[0].pointer === pointerType &&
      events[0].type === "pointerdown" &&
      events[1].type === "click" &&
      events.every((e) => e.onTarget),
    "No trusted tap on " + selector + ": " + JSON.stringify({ center, events }),
  );
  return { selector, center, events };
}

// A booted device can take time to appear in SafariDriver. Only wait for
// discovery of the exact simulator. Never retry a page action or change hosts.
export async function openSafariSession(send, requested, pause = sleep) {
  const payload = { capabilities: { alwaysMatch: requested } };
  for (let attempt = 0; ; attempt++) {
    try {
      return await send("/session", payload);
    } catch (error) {
      if (
        !requested["safari:useSimulator"] ||
        !requested["safari:deviceUDID"] ||
        !error.message.includes(
          "Could not find any session hosts that match the requested capabilities",
        ) ||
        attempt >= 12
      )
        throw error;
      await pause(5000);
    }
  }
}

export async function safari(target) {
  assert.equal(process.platform, "darwin");
  return createSafariDriver(safariTarget(target, process.env.SIM_UDID), fetch);
}

export async function createSafariDriver(requested, request) {
  const simulator = requested["safari:useSimulator"] === true;
  let fatalSession;
  async function send(path, data) {
    if (fatalSession) throw fatalSession;
    const method = data === null ? "DELETE" : data === undefined ? "GET" : "POST";
    let response, value;
    try {
      response = await request("http://127.0.0.1:4445" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: data == null ? undefined : JSON.stringify(data),
        signal: AbortSignal.timeout(simulator ? 300000 : 120000),
      });
      ({ value } = await response.json());
      if (value?.error === "invalid session id" || value?.error === "no such window")
        throw Error(value.error);
    } catch (cause) {
      // A timed-out action may still execute. Never send more commands or
      // replay it on that session, including screenshot and cleanup requests.
      const command = path.replace(/^\/session\/[^/]+/, "/session");
      fatalSession = Error("SafariDriver " + method + " " + command + ": " + cause.message, {
        cause,
      });
      fatalSession.fatalSession = true;
      throw fatalSession;
    }
    if (!response.ok || value?.error)
      throw Error(value?.message || "SafariDriver error " + response.status);
    return value;
  }
  const { sessionId, capabilities } = await openSafariSession(send, requested);
  assert.ok(sessionId);
  const call = (path, data) => send("/session/" + sessionId + path, data);
  const evaluate = (fn, ...args) =>
    call("/execute/sync", { script: "return (" + fn.toString() + ")(...arguments)", args });
  const element = async (selector) => {
    const el = await call("/element", { using: "css selector", value: selector });
    assert.ok(el[key]);
    return "/element/" + el[key];
  };
  const press = async (payload, deferRelease = false) => {
    try {
      if (!simulator) return await call("/actions", payload);
      // Do not hold a finger down across a WebDriver round trip. On a
      // busy simulator that turns a tap into a long press. Position first,
      // then send the full down/pause/up sequence as one command.
      const [finger] = payload.actions;
      const [move, ...tap] = finger.actions;
      assert.equal(move.type, "pointerMove");
      assert.deepEqual(
        tap.map((step) => step.type),
        ["pointerDown", "pause", "pointerUp"],
      );
      const sendFinger = (actions) => call("/actions", { actions: [{ ...finger, actions }] });
      await sendFinger([move]);
      // Keep WebDriver in the native input loop through the delayed iOS
      // compatibility click before issuing any script commands.
      // A held touch can become a long press on a loaded simulator. For
      // checked controls send consecutive down/up ticks, then wait after release.
      await sendFinger(deferRelease ? [tap[0], tap[2], { type: "pause", duration: 350 }] : tap);
    } finally {
      if (simulator && !deferRelease && !fatalSession) await call("/actions", null);
    }
  };
  // Safari may acknowledge pointerUp before WebKit dispatches the click.
  // Keep the touch source alive until the trusted-event check has finished.
  const checkedTouch = async (selector) => {
    let started = false;
    try {
      return await simulatorTap(
        evaluate,
        (payload) => {
          started = true;
          return press(payload, true);
        },
        selector,
      );
    } finally {
      if (started && !fatalSession) await call("/actions", null);
    }
  };
  return {
    get fatalSession() {
      return fatalSession;
    },
    identity: {
      requested,
      browser: capabilities.browserName,
      version: capabilities.browserVersion,
      platform: capabilities.platformName,
    },
    go: (url) => call("/url", { url }),
    switchFrame: (id) => call("/frame", { id }),
    reload: () => call("/refresh", {}),
    performActions: (actions) => call("/actions", { actions }),
    releaseActions: () => call("/actions", null),
    pressPoint: (point) => press(pointerActions(point, simulator ? "touch" : "mouse")),
    enter: () =>
      call("/actions", {
        actions: [
          {
            type: "key",
            id: "keyboard",
            actions: [
              { type: "keyDown", value: "\uE007" },
              { type: "keyUp", value: "\uE007" },
            ],
          },
        ],
      }),
    evaluate,
    async inspectImages() {
      // SafariDriver must await actual load/decode promises before comparing pixels.
      const result = await call("/execute/async", {
        script:
          "const done=arguments[arguments.length-1];(" +
          inspectArtwork.toString() +
          ")().then(images=>done({images}),error=>done({failure:String(error)}))",
        args: [],
      });
      if (result.failure) throw Error(result.failure);
      return result.images;
    },
    ...(simulator
      ? {}
      : {
          // Use Safari's native element command for text fields, retaining
          // the same independent hit test and trusted mouse event receipts.
          clickField: (selector) =>
            verifiedTap(
              evaluate,
              async () => call((await element(selector)) + "/click", {}),
              selector,
              "mouse",
            ),
        }),
    clickLink: (selector) =>
      simulator ? checkedTouch(selector) : macLinkClick(evaluate, press, selector),
    click: async (selector) =>
      simulator ? checkedTouch(selector) : call((await element(selector)) + "/click", {}),
    type: async (selector, text) => call((await element(selector)) + "/value", { text }),
    screenshot: async () => Buffer.from(await call("/screenshot"), "base64"),
    close: async () => {
      if (!fatalSession) await call("", null);
    },
  };
}

export function playwrightDriver(page, identity) {
  const evaluate = (fn, arg) => page.evaluate(fn, arg);
  // Keep one input channel for the tab. Opening and detaching a session
  // on every tap churns the Android transport and can mask input failures
  // with a later detach error. Closing the tab releases its CDP sessions.
  let taps;
  const touchPoint = async (point) => {
    taps ??= page.context().newCDPSession(page);
    return chromeTap(await taps, point);
  };
  return {
    identity,
    go: async (url) => {
      const r = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      assert.ok(r?.ok());
    },
    evaluate,
    inspectImages: () => evaluate(inspectArtwork),
    reload: async () => {
      const response = await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
      assert.ok(response?.ok());
    },
    enter: () => page.keyboard.press("Enter"),
    mousePoint: ({ x, y }) => page.mouse.click(x, y),
    touchPoint,
    // A layout pass after hydration can start additional font downloads.
    // Wait for their completion before measuring, then recheck readiness.
    async settleLayout() {
      await page.waitForLoadState("load", { timeout: 30000 });
      // Allow deferred Android layout and font requests to begin before sampling.
      await sleep(350);
      await page.waitForFunction(
        async () => {
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
          await frame();
          await document.fonts.ready;
          await frame();
          return document.fonts.status === "loaded";
        },
        undefined,
        { timeout: 30000 },
      );
    },
    tap: (selector) => verifiedTap(evaluate, touchPoint, selector),
    click: (selector) => page.locator(selector).first().click({ timeout: 15000 }),
    type: (selector, text) => page.locator(selector).first().pressSequentially(text),
    screenshot: () => page.screenshot({ type: "png", timeout: 15000 }),
    close: () => page.close(),
  };
}
export async function android() {
  assert.equal(process.platform, "linux");
  const { _android } = await import("playwright-core");
  const devices = await _android.devices({ omitDriverInstall: true });
  assert.equal(devices.length, 1);
  const device = devices[0];
  assert.match(device.serial(), /^emulator-\d+$/);
  return androidDriver(device, {
    browser: "Chrome",
    serial: device.serial(),
    model: device.model(),
  });
}

export async function androidDriver(device, identity) {
  device.setDefaultTimeout(60000);
  const context = await device.launchBrowser({
    pkg: "com.android.chrome",
    viewport: null,
    acceptDownloads: false,
    serviceWorkers: "block",
  });
  await context.route("**/*", (r) =>
    [origin, "http://127.0.0.1:4191"].includes(new URL(r.request().url()).origin) &&
    ["HEAD", "GET"].includes(r.request().method())
      ? r.continue()
      : r.abort("blockedbyclient"),
  );
  const page = context.pages()[0] || (await context.newPage());
  let fatalSession;
  let closing = false;
  for (const event of ["crash", "close"]) {
    page.once(event, () => {
      if (!closing) fatalSession ??= Error("Android Chrome page " + event);
    });
  }
  await page.bringToFront();
  return {
    ...playwrightDriver(page, identity),
    get fatalSession() {
      return fatalSession;
    },
    // Magnification uses a separate channel for simultaneous finger gestures.
    touchSession: () => context.newCDPSession(page),
    close: async () => {
      closing = true;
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

// The Pixel phone must exercise its navigation even if a regression hides
// the toggle. State 008 has a sign-in launcher instead of the site header.
export function verifyAndroidTaps(route, state) {
  assert.match(state.agent, /Android.*Chrome\//);
  assert.ok(state.touch > 0 && state.width > 0 && state.width < 1024);
  verifyMobileTaps(route, state);
}

export function verifyMobileTaps(route, state) {
  const layoutWidth = nativeLayoutWidth(state);
  const compare = panel + " > summary";
  const expected = route === "/" ? [".public-home-launch"] : layoutWidth < 1024 ? [menu, menu] : [];
  if (route === "/contact-support") expected.push(search, 'button[aria-label="Clear search"]');
  if (route === "/pricing#compare-plans") {
    expected.unshift(compare);
    expected.push(compare);
  }
  assert.deepEqual(
    state.taps.map((t) => t.selector),
    expected,
    "Incomplete mobile touch path for " + route,
  );
  for (const { events, selector } of state.taps) {
    assert.deepEqual(
      events.map((e) => e.type),
      ["pointerdown", "click"],
    );
    assert.equal(events[0].pointer, "touch", selector);
    assert.ok(
      events.every((e) => e.trusted === true && e.onTarget === true),
      selector,
    );
  }
}

// Exercise visible native disclosures and record actual browser activation of
// links. Prevent navigation before it reaches the app or an external target.
export async function nativeControls(driver, parent = null, capture) {
  if (parent && driver.identity?.browser === "Chrome") {
    // Opening a disclosure exposes lazy images and new font runs. Finish
    // their layout before capturing or scrolling to a nested touch target.
    await driver.evaluate(async (selector) => {
      const disclosure = document.querySelector(selector).parentElement;
      const images = [...disclosure.querySelectorAll("img")].filter(
        (image) => image.getClientRects().length,
      );
      await Promise.all(
        images.map(async (image) => {
          image.loading = "eager";
          await image.decode();
        }),
      );
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      );
      return true;
    }, parent);
  }
  if (parent) await capture();
  const targets = await driver.evaluate(
    (scope) =>
      [...document.querySelectorAll("main a[href], main details > summary")]
        .filter((el) => {
          const owner = (el.localName === "summary" ? el.parentElement : el).parentElement.closest(
            "details",
          );
          return scope ? owner === document.querySelector(scope).parentElement : !owner;
        })
        .filter(
          (el) =>
            el.getClientRects().length &&
            getComputedStyle(el).visibility === "visible" &&
            !el.closest('[inert], [aria-disabled="true"]'),
        )
        .map((el, index) => {
          el.dataset.qaNative =
            (scope ? document.querySelector(scope).dataset.qaNative + "-" : "") + index;
          return {
            selector: '[data-qa-native="' + el.dataset.qaNative + '"]',
            href: el.localName === "a" ? el.href : null,
            open: el.parentElement.open === true,
          };
        }),
    parent,
  );
  const results = [];
  for (const target of targets) {
    const { selector, href, open } = target;
    await driver.evaluate(
      (s) =>
        document
          .querySelector(s)
          .scrollIntoView({ block: "center", inline: "center", behavior: "instant" }),
      selector,
    );
    if (href !== null) {
      if (parent && driver.identity?.browser === "Chrome") {
        // Flush the compositor after scrolling a nested disclosure. Layout
        // hit tests can settle before Android presents the scrolled frame.
        await driver.screenshot();
      }
      results.push(await interceptLink(driver, selector, href));
    } else {
      if (open) results.push(...(await nativeControls(driver, selector, capture)));
      for (const expected of [!open, open]) {
        await driver.click(selector);
        await wait(
          driver,
          ({ selector, expected }) =>
            document.querySelector(selector)?.parentElement.open === expected,
          { selector, expected },
        );
        if (!open && expected) results.push(...(await nativeControls(driver, selector, capture)));
      }
      results.push({ selector, restored: true, open });
    }
  }
  return results;
}

export function nativeInput(driver, androidTouch) {
  if (driver.identity.requested) return driver;
  assert.equal(driver.identity.browser, "Chrome");
  const activate = androidTouch ? driver.tap : driver.click;
  assert.equal(typeof activate, "function");
  return {
    ...driver,
    click: activate,
    clickLink: activate,
    pressPoint: androidTouch ? driver.touchPoint : driver.mousePoint,
  };
}

function measuredFont() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize);
}

export const skipSelector = 'a.sr-only[href="#main-content"]';

// Establish the keyboard starting point. Only the browser driver may activate
// the link or move focus to main. A URL fragment alone does not prove focus.
async function focusSkipLink(driver) {
  const ready = await driver.evaluate((s) => {
    const link = document.querySelector(s);
    if (!link || document.querySelectorAll(s).length !== 1) return false;
    link.focus({ preventScroll: true });
    const r = link.getBoundingClientRect();
    return (
      document.activeElement === link &&
      getComputedStyle(link).position === "fixed" &&
      r.width > 0 &&
      r.height > 0 &&
      r.top >= 0 &&
      r.left >= 0 &&
      r.right <= innerWidth + 1 &&
      r.bottom <= innerHeight + 1 &&
      link.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    );
  }, skipSelector);
  assert.equal(ready, true, "Skip link is hidden, obscured or moving the page");
}

export async function nativeSkipLink(input) {
  await focusSkipLink(input);
  const start = await input.evaluate((s) => {
    const link = document.querySelector(s);
    window.__qaSkip = [];
    for (const type of ["pointerdown", "click"])
      document.addEventListener(
        type,
        (e) => {
          window.__qaSkip.push({
            type: e.type,
            trusted: e.isTrusted,
            onTarget: e.composedPath().includes(link),
            ...(e.type === "pointerdown" ? { pointer: e.pointerType } : {}),
          });
        },
        { once: true, capture: true },
      );
    return location.href;
  }, skipSelector);
  await input.clickLink(skipSelector);
  await wait(
    input,
    () =>
      location.hash === "#main-content" &&
      document.querySelectorAll("main#main-content").length === 1 &&
      document.activeElement === document.querySelector("main#main-content"),
  );
  return input.evaluate((url) => {
    const result = {
      before: url,
      url: location.href,
      focus: document.activeElement.id,
      events: window.__qaSkip,
    };
    delete window.__qaSkip;
    history.replaceState(history.state, "", url);
    return result;
  }, start);
}

export async function checkRoute(
  driver,
  route,
  theme,
  { androidTouch = false, percent = 100 } = {},
) {
  const taps = [];
  const click = async (selector) => {
    const receipt = androidTouch ? await driver.tap(selector) : await driver.click(selector);
    if (androidTouch || driver.identity.requested?.["safari:useSimulator"]) {
      assert.equal(receipt?.selector, selector);
      taps.push(receipt);
    }
  };
  const path = route.split("#")[0];
  await driver.go(origin + path);
  await wait(driver, renderedPageReady, { path, theme });
  const settle = async () => {
    if (!driver.settleLayout) return;
    await driver.settleLayout();
    assert.ok(
      await driver.evaluate(renderedPageReady, { path, theme }),
      "Page changed before measurement",
    );
  };
  await settle();
  assert.ok(textSizes.includes(percent));
  const base = await driver.evaluate(measuredFont);
  const requested = (base * percent) / 100;
  // Preserve unmodified default rendering in the 100% pass.
  if (percent !== 100)
    await driver.evaluate(
      (size) => document.documentElement.style.setProperty("font-size", size + "px", "important"),
      requested,
    );
  if (percent !== 100)
    await driver.evaluate(async () => {
      document.documentElement.getBoundingClientRect();
      await document.fonts.ready;
      return true;
    });
  await wait(
    driver,
    (size) =>
      Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize) - size) < 0.05 &&
      document.fonts.status === "loaded",
    requested,
  );
  const start = await driver.evaluate(measuredFont);
  if (route.includes("#compare-plans")) {
    await click(panel + " > summary");
    await wait(
      driver,
      () =>
        !!document.querySelector("details[open] .pricing-detail-feature")?.getClientRects().length,
    );
  }
  if (percent !== 100 || route.includes("#compare-plans")) await settle();
  const state = await driver.evaluate(() => ({
    url: location.href,
    agent: navigator.userAgent,
    touch: navigator.maxTouchPoints,
    heading: document
      .querySelector(location.pathname === "/" ? "main h1#public-home-title" : "main h1")
      .innerText.trim(),
    theme: getComputedStyle(document.documentElement).colorScheme,
    framed: window !== window.top,
    error: !!document.querySelector("#not-found-title,#route-error-title"),
    width: innerWidth,
    height: innerHeight,
    layout: {
      clientWidth: document.documentElement.clientWidth,
      desktopHeader: matchMedia("(min-width: 64rem)").matches,
      tabletCards: matchMedia("(min-width: 768px) and (max-width: 1023px)").matches,
    },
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
  state.taps = taps;
  const input = nativeInput(driver, androidTouch);
  const images = new Map();
  const capture = async () => {
    for (const img of await input.inspectImages()) images.set(JSON.stringify(img), img);
  };
  await capture();
  let header;

  const layoutWidth = nativeLayoutWidth(state);
  const hasMenu = await driver.evaluate(
    (s) => !!document.querySelector(s)?.getClientRects().length,
    menu,
  );
  assert.equal(hasMenu, route !== "/" && layoutWidth < 1024, route + " navigation toggle");
  if (hasMenu) {
    await focusSkipLink(driver);
    await click(menu);
    await wait(
      driver,
      (s) =>
        document.querySelector(s).getAttribute("aria-expanded") === "true" &&
        !!document.querySelector("#public-mobile-navigation")?.getClientRects().length,
      menu,
    );
    header = await nativeHeader(input, route, layoutWidth);
    await click(menu);
    await wait(
      driver,
      (s) =>
        document.querySelector(s).getAttribute("aria-expanded") === "false" &&
        !document.querySelector("#public-mobile-navigation"),
      menu,
    );
    state.actions.push("open and close navigation");
  }
  header ??= await nativeHeader(input, route, layoutWidth);
  if (path === "/contact-support") {
    await click(search);
    await wait(driver, (s) => document.activeElement === document.querySelector(s), search);
    await driver.type(search, "billing");
    await wait(driver, (s) => document.querySelector(s).value === "billing", search);
    await wait(
      driver,
      () => !!document.querySelector(".kova-support-answer")?.getClientRects().length,
    );
    await click('button[aria-label="Clear search"]');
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
    await focusSkipLink(driver);
    await click(".public-home-launch");
    await wait(driver, (s) => document.activeElement === document.querySelector(s), email);
    state.actions.push("focus sign-in email");
  }
  await capture();
  state.secondary = await secondaryControls(input, route, layoutWidth, capture);
  state.scenarios = await nativeScenarios(input, route, capture);
  state.nativeGroups = await nativeGroups(input, route, capture);
  if (route.includes("#compare-plans")) {
    await click(panel + " > summary");
    await wait(driver, (s) => !document.querySelector(s).open, panel);
    state.actions.push("open and close comparison");
  }
  if (androidTouch) verifyAndroidTaps(route, state);
  else if (driver.identity.requested?.["safari:useSimulator"]) verifyMobileTaps(route, state);
  state.nativeControls = await nativeControls(input, null, capture);
  state.navigation = { header, ...(await nativeFooter(input)) };
  verifyNavigationLinks(state.navigation, route, layoutWidth);
  state.skip = await nativeSkipLink(input);
  const pointer =
    androidTouch || driver.identity.requested?.["safari:useSimulator"] ? "touch" : "mouse";
  verifyNativeSkip(state.skip, route, pointer);
  state.artwork = [...images.values()];
  state.review = artworkSummary(state.artwork, route);
  state.text = { base, percent, start, end: await driver.evaluate(measuredFont) };
  assert.ok(Math.abs(state.text.end - requested) < 0.05, "Text size changed during interaction");
  if (driver.safariFrame) state.afterInteractions = await driver.frameGeometry();
  // These isolated fixtures can change the form or navigate to a separate
  // loopback document. Run them only after gathering the signed-out evidence.
  state.support = await nativeSupport(input, route, pointer);
  state.account = await nativeAccount(input, route, { theme, percent, pointer });
  return state;
}

export async function runNative(driver, target, sha, output = "native-evidence") {
  mkdirSync(output, { recursive: true });
  const file = output + "/" + target + ".jsonl";
  writeFileSync(file, "");
  const pages = nativePages(target, Number(process.env.NATIVE_PART ?? 0));
  const sizes = process.env.NATIVE_PART ? textSizes : [100];
  const passed = new Set(),
    failures = [];
  try {
    await driver.go(origin + "/terms");
    for (const theme of themes) {
      await driver.evaluate((t) => localStorage.setItem("kova-theme-mode", t), theme);
      for (const percent of sizes)
        for (const [i, route] of pages) {
          const row = {
            target,
            environment: driver.identity,
            sha,
            theme,
            percent,
            route,
            page: i + 1,
          };
          try {
            row.state = await checkRoute(driver, route, theme, { percent });
            if (target === "Android") assert.match(row.state.agent, /Android.*Chrome\//);
            else assert.match(row.state.agent, /Version\/.+Safari\//);
            if (target !== "Mac") assert.ok(row.state.touch > 0);
            if (target === "Android") {
              row.touchState = await checkRoute(driver, route, theme, {
                androidTouch: true,
                percent,
              });
              assert.deepEqual(row.touchState.actions, row.state.actions);
            }
            passed.add(theme + " " + percent + " " + route);
          } catch (error) {
            row.failure = error.message;
            failures.push(theme + " " + percent + "% " + route + " " + error.message);
            console.error(failures.at(-1));
            // A dead driver cannot capture screenshots or serve more pages.
            // Preserve this exact failing row instead of masking it with
            // dozens of additional transport timeouts during diagnostics.
            if (error.fatalSession || driver.fatalSession) {
              appendFileSync(file, JSON.stringify(row) + "\n");
              throw error;
            }
            const screenshot = await driver.screenshot().catch(() => null);
            if (screenshot)
              writeFileSync(
                output + "/" + target + "-" + theme + "-" + percent + "-" + (i + 1) + ".png",
                screenshot,
              );
          }
          appendFileSync(file, JSON.stringify(row) + "\n");
        }
    }
    assert.deepEqual(failures, []);
    assert.equal(passed.size, pages.length * themes.length * sizes.length);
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
