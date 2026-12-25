import { mediaEvidence } from "../../scripts/public-qa/browser-media.mjs";
import { inspectArtwork } from "../../scripts/public-qa/artwork.mjs";
import { captureHandoff } from "../../scripts/public-qa/handoffs.mjs";
import { interactionContrast } from "../../scripts/public-qa/zoom-contrast.mjs";
import { auditScenarios, imageChat } from "../../scripts/public-qa/interaction-states.mjs";
import { requiredScenarios, transitions } from "../../scripts/public-qa/paths.mjs";
import { verifyBrand, verifyPaths } from "../../scripts/public-qa/coverage.mjs";
import { controlShards } from "../../scripts/public-qa/control-shards.mjs";
import { restoreDisplay, reloadDocument } from "../../scripts/public-qa/display.mjs";
import { test, expect, devices } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  routes,
  themes,
  tiers,
  register,
  manualPath,
  selected,
  pointers,
  methodsFor,
  primaryPointer,
} from "../../scripts/public-qa/matrix.mjs";
import { PUBLIC_WEBSITE_FOOTER } from "../../src/lib/public-website-footer.mjs";
import { installAuthenticatedFixture } from "./authenticated-fixture.ts";
const config = selected();
const { width, height, touch, iphone, screenWidth, screenHeight, dpr, motion, forced, text } =
  config;
const primary = primaryPointer(config);
const origin = "http://127.0.0.1:4189";
const selector = [
  "a[href]",
  "button",
  "summary",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "[role=button]",
  "[role=link]",
  "[role=tab]",
  "[role=menuitem]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=option]",
  "[role=slider]",
  "[contenteditable=true]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");
const sha = process.env.KOVA_BUILD_SHA;
const dir = "public-interactions";
mkdirSync(dir, { recursive: true });
const digest = (s) => createHash("sha256").update(s).digest("hex");
const { paths: destinationList, unlinked } = register(
  readFileSync("docs/public-destination-review.md", "utf8"),
);
if (!sha) throw Error("Missing audit revision");

const pinch = config.pinch / 100;
async function magnify(page) {
  if (pinch === 1) return;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: pinch });
    await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeCloseTo(pinch, 2);
    expect(
      Math.abs((await page.evaluate(() => visualViewport.width)) * pinch - width),
    ).toBeLessThan(2);
  } finally {
    await cdp.detach();
  }
}
// Touch input is relative to the visual viewport. Hit testing uses layout
// coordinates. Do not dispatch synthetic clicks or bypass a covering control.
async function pointFor(el, fractionX = 0.5) {
  await expect(el).toBeVisible();
  await expect(el).toBeEnabled();
  let point;
  await expect
    .poll(
      async () => {
        point = await el.evaluate(
          async (e, { factor, fractionX }) => {
            e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
            const v = visualViewport;
            if (!e.isConnected || Math.abs(v.scale - factor) > 0.005) return null;
            for (const r of e.getClientRects()) {
              const l = Math.max(r.left, v.offsetLeft),
                t = Math.max(r.top, v.offsetTop);
              const w = Math.min(r.right, v.offsetLeft + v.width) - l;
              const h = Math.min(r.bottom, v.offsetTop + v.height) - t;
              if (w <= 0 || h <= 0) continue;
              for (const fraction of [0.5, 0.25, 0.75]) {
                const x = l + w * fractionX,
                  y = t + h * fraction;
                if (e.contains(document.elementFromPoint(x, y)))
                  return { x: x - v.offsetLeft, y: y - v.offsetTop };
              }
            }
            return null;
          },
          { factor: pinch, fractionX },
        );
        return !!point;
      },
      { message: "No unobstructed magnified touch target for " + el },
    )
    .toBe(true);
  return point;
}
async function pointerAction(el, method) {
  if (!pointers.includes(method)) throw Error("Unexpected pointing device " + method);
  if (pinch === 1) return method === "touch" ? el.tap() : el.click();
  const { x, y } = await pointFor(el);
  const page = el.page();
  if (method === "touch") await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
async function hover(el) {
  if (pinch === 1) return el.hover();
  const { x, y } = await pointFor(el);
  await el.page().mouse.move(x, y);
}
async function exerciseTrack(el, method) {
  const page = el.page();
  const value = () => el.evaluate((e) => e.valueAsNumber);
  const minimum = await el.evaluate((e) => Number(e.min));
  await el.press("Home");
  await expect.poll(value).toBe(minimum);
  const high = await pointFor(el, 0.92);
  if (method === "touch") await page.touchscreen.tap(high.x, high.y);
  else await page.mouse.click(high.x, high.y);
  await expect.poll(value).toBeGreaterThan(minimum);
  const atHigh = await value();
  const low = await pointFor(el, 0.08);
  if (method === "mouse") {
    await page.mouse.move(high.x, high.y);
    await page.mouse.down();
    try {
      await page.mouse.move(low.x, low.y, { steps: 10 });
    } finally {
      await page.mouse.up();
    }
  } else if (config.browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    try {
      const send = (type, point) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
      await send("touchStart", high);
      for (let i = 1; i <= 8; i++)
        await send("touchMove", { x: high.x + ((low.x - high.x) * i) / 8, y: low.y });
      await send("touchEnd");
    } finally {
      await cdp.detach();
    }
  } else await page.touchscreen.tap(low.x, low.y);
  await expect.poll(value).toBeLessThan(atHigh);
  expect(await el.evaluate((e) => e.validity.valid)).toBe(true);
}
async function auditFooter(page, input, data) {
  const nav = page.locator(".kova-public-footer .kova-footer-nav");
  await expect(nav).toBeVisible();
  const sections = nav.locator(":scope > div");
  const buttons = nav.locator("button.kova-footer-group-toggle");
  const n = PUBLIC_WEBSITE_FOOTER.length;
  await expect(sections).toHaveCount(n);
  await expect(buttons).toHaveCount(n);
  await expect(buttons).toHaveText(PUBLIC_WEBSITE_FOOTER.map((g) => g.label));
  const collapsed = await page.evaluate(
    () =>
      matchMedia(
        "(max-width: 767px), (max-width: 1023px) and (max-height: 500px) and (pointer: coarse)",
      ).matches,
  );
  const visible = async () =>
    nav.evaluate((el) =>
      [...el.querySelectorAll("ul")].flatMap((list, index) =>
        list.getClientRects().length && getComputedStyle(list).visibility === "visible"
          ? [index]
          : [],
      ),
    );
  if (!collapsed) {
    await expect(buttons.first()).toBeHidden();
    expect(await visible()).toEqual(PUBLIC_WEBSITE_FOOTER.map((_, i) => i));
    data.footerMode = "links";
    return;
  }
  data.footerMode = "accordion";
  await expect(buttons.first()).toBeVisible();
  expect(await visible()).toEqual([]);
  for (const method of methodsFor(config, input)) {
    const press = async (index, open) => {
      const button = buttons.nth(index);
      await choose(button, method);
      await expect(button).toHaveAttribute("aria-expanded", String(open));
      await expect.poll(visible).toEqual(open ? [index] : []);
      await expect(nav.locator("button[aria-expanded=true]")).toHaveCount(open ? 1 : 0);
    };
    let from = 0;
    await press(from, true);
    for (const to of transitions(n)) {
      await press(to, from !== to);
      data.actions.push({ kind: "footer-switch", key: from + "/" + to, completed: true, method });
      if (from === to) await press(to, true);
      from = to;
    }
    await press(from, false);
  }
}

// Taps in a narrow strip below the drawer can be retargeted to its last link.
// Use the real pointer on the exposed page and check where the event landed.
async function dismissOutside(page, toggle, drawer, input) {
  const url = page.url();
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(drawer.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(toggle).toBeFocused();
  // A pinned menu must leave space for a finger below it. A short screen
  // instead lets the entire header scroll away with the document.
  await expect
    .poll(() =>
      drawer.evaluate(
        (el) =>
          getComputedStyle(el.closest("header")).position !== "sticky" ||
          innerHeight - el.getBoundingClientRect().bottom >= 44,
      ),
    )
    .toBe(true);
  const { x, y } = await page.locator(".kova-footer-copyright").evaluate(async (el) => {
    el.scrollIntoView({ block: "end", inline: "center", behavior: "instant" });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const view = visualViewport;
    const x = Math.floor(view.width / 2);
    const y = Math.floor(view.height - 5);
    const hit = document.elementFromPoint(x + view.offsetLeft, y + view.offsetTop);
    if (
      !hit?.closest(".kova-public-footer") ||
      hit.closest("a,button,input,select,textarea,summary,[role=button]")
    )
      throw Error("Footer tap point is obstructed");
    window.__kovaDismissal = null;
    document.addEventListener(
      "pointerdown",
      (event) => {
        window.__kovaDismissal = {
          trusted: event.isTrusted,
          pointer: event.pointerType,
          footer: !!event.target.closest(".kova-public-footer"),
        };
      },
      { capture: true, once: true },
    );
    return { x, y };
  });
  await expect(drawer).toBeVisible();
  if (input === "touch") await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  const receipt = await page.evaluate(() => window.__kovaDismissal);
  expect(receipt).toEqual({ trusted: true, pointer: input, footer: true });
  await expect(drawer).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(page.url()).toBe(url);
  return receipt;
}

// Use a disposable page. Resizing can change screen metrics and reset pinch
// zoom, so the remaining checks start again in the original browser context.
async function auditDrawerExit(page, input) {
  const narrow = width < 1024 ? width : 820;
  if (width !== narrow) await page.setViewportSize({ width: narrow, height });
  const toggle = page.locator('button[aria-controls="public-mobile-navigation"]');
  const drawer = page.locator("#public-mobile-navigation");
  await expect(toggle).toBeVisible();
  await toggle.press("Enter");
  await expect(drawer).toBeVisible();
  const last = drawer.getByRole("link").last();
  await last.focus();
  await expect(last).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(drawer).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const outside = await page.evaluate(() => {
    const active = document.activeElement;
    return !!active && active !== document.body && !active.closest(".kova-public-header");
  });
  expect(outside).toBe(true);

  // Escape now belongs to the search field. The old menu listener used to
  // return focus to the toggle even when a search cleared successfully.
  const path = new URL(page.url()).pathname;
  let searchEscape = false;
  if (
    [
      "/legal",
      "/features",
      "/resources/faq",
      "/resources/supported-languages",
      "/resources/supported-countries",
    ].includes(path)
  ) {
    const search = page.locator("main input[type=search]").first();
    await search.fill("test");
    await expect(search).toHaveValue("test");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    searchEscape = true;
  }

  await choose(toggle, input);
  await expect(drawer).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.setViewportSize({ width: 1024, height });
  // Desktop WebKit can exclude the scrollbar from its media query width.
  // Check the still-open compact layout there, then use exactly 1024 CSS px.
  const gutter = await page.evaluate(() =>
    matchMedia("(min-width: 1024px)").matches
      ? 0
      : innerWidth - document.documentElement.clientWidth,
  );
  if (gutter) {
    expect(gutter).toBeGreaterThan(0);
    await expect(toggle).toBeVisible();
    await expect(drawer).toBeVisible();
    await expect(page.locator(".kova-public-desktop-links")).toBeHidden();
    await page.setViewportSize({ width: 1024 + gutter, height });
  }
  expect(await page.evaluate(() => matchMedia("(width: 1024px)").matches)).toBe(true);
  await expect(page.locator(".kova-public-desktop-links")).toBeVisible();
  await expect(toggle).toBeHidden();
  await expect(drawer).toHaveCount(0);
  const desktop = page.viewportSize().width - gutter;
  await page.setViewportSize({ width: narrow, height });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(drawer).toHaveCount(0);
  return {
    tab: outside,
    searchEscape,
    reopen: input,
    desktop,
    restored: page.viewportSize().width,
  };
}

async function auditNavigation(page, input, data) {
  const main = page.locator("main").first();
  const tree = await main.ariaSnapshot();
  expect(tree.trim().length).toBeGreaterThan(0);
  data.accessibilityTreeSize = tree.length;
  const toggle = page.locator('button[aria-controls="public-mobile-navigation"]');
  const drawer = page.locator("#public-mobile-navigation");
  const links = [
    "/about",
    "/features",
    "/use-cases",
    "/business",
    "/pricing",
    "/download",
    "/review",
  ];
  const header = page.locator(".kova-public-header");
  if (new URL(page.url()).pathname !== "/") {
    await expect(header).toBeVisible();
    await expect
      .poll(() =>
        header.evaluate(
          (node) =>
            getComputedStyle(node).position !== "sticky" ||
            node.getBoundingClientRect().height * 3 <=
              (window.visualViewport?.height || innerHeight),
        ),
      )
      .toBe(true);
    if (!(await toggle.isVisible())) {
      await expect(header.locator(".kova-public-desktop-links")).toBeVisible();
      expect(
        await header
          .locator(".kova-public-desktop-links a")
          .evaluateAll((nodes) => nodes.map((e) => e.getAttribute("href"))),
      ).toEqual(links);
    }
  } else await expect(page.locator(".public-website-header .public-website-brand")).toBeVisible();
  data.skipToMenu = null;
  data.outsideDismissal = null;
  if (await toggle.isVisible()) {
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await choose(toggle, input);
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link").first()).toBeVisible();
    await toggle.focus();
    await page.keyboard.press("Tab");
    await expect(drawer.locator(":focus")).toHaveCount(1);
    const destinations = drawer.getByRole("link");
    expect(
      await destinations.evaluateAll((nodes) => nodes.map((e) => e.getAttribute("href"))),
    ).toEqual([...links, "/"]);
    for (let n = 0; n <= links.length; n++) {
      if (n) await page.keyboard.press("Tab");
      await expect(destinations.nth(n)).toBeFocused();
    }
    for (let n = links.length - 1; n >= 0; n--) {
      await page.keyboard.press("Shift+Tab");
      await expect(destinations.nth(n)).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(toggle).toBeFocused();
    // Switching from the focused skip link to a pointer must not shift the header.
    const skip = page.locator('a.sr-only[href="#main-content"]');
    await skip.focus();
    await expect(skip).toBeFocused();
    // A pending Escape callback must not reclaim focus from the next control.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await expect(skip).toBeFocused();
    await expect(skip).toHaveCSS("position", "fixed");
    await choose(toggle, input);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(toggle).toBeFocused();
    data.skipToMenu = input;
    await toggle.press("Space");
    await expect(drawer).toBeVisible();
    await choose(toggle, input);
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    data.outsideDismissal = await dismissOutside(page, toggle, drawer, input);
    data.actions.push({
      key: "Navigation toggle, Tab, Escape, focus return and Space",
      method: input,
      kind: "navigation",
      completed: true,
    });
  } else await expect(drawer).toBeHidden();
  await auditFooter(page, input, data);
  data.navigationChecked = true;
}
async function auditSearchKeys(page, path, data) {
  const branch = {
    "/resources/supported-countries": ["Canada", ".country-option"],
    "/resources/supported-languages": ["English", ".lang-option"],
    "/features": ["Chat"],
    "/resources/faq": ["Kova"],
    "/legal": ["Privacy"],
  }[path];
  if (!branch) return;
  const [term, option] = branch;
  const field = page.locator("main input[type=search]").first();
  await expect(field).toBeVisible();
  await field.fill(term);
  await expect(field).toHaveValue(term);
  if (option) {
    const result = page.locator(option).first();
    await expect(result).toBeVisible();
    await field.press("ArrowDown");
    await expect(result).toBeFocused();
    await result.press("Enter");
    await expect(result).toHaveAttribute("aria-pressed", "true");
  }
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await field.fill("no-match-9c182ee7");
  if (option) await expect(page.locator(option)).toHaveCount(0);
  await field.press("Escape");
  await expect(field).toHaveValue("");
  if (option) await expect(page.locator(option).first()).toBeVisible();
  data.actions.push({
    key: "Search, select, escape, empty search, restore",
    method: "keyboard",
    kind: "search-keys",
    completed: true,
  });
}

async function verifyEnvironment(page, theme) {
  // Forced colors override the computed color-scheme to "light dark".
  // Check the app's own selection independently of the browser override.
  await expect
    .poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark")))
    .toBe(theme === "dark");
  await expect(page.locator("html")).toHaveCSS("color-scheme", forced ? "light dark" : theme);
  await expect(page.locator("html")).toHaveCSS("font-size", (16 * text) / 100 + "px");
  expect(page.viewportSize()).toEqual({ width, height });
  const actual = await page.evaluate(() => ({
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
    forced: matchMedia("(forced-colors: active)").matches,
    touch: navigator.maxTouchPoints > 0,
    dpr: devicePixelRatio,
    scale: visualViewport.scale,
    screen: [screen.width, screen.height],
    iphone: /iPhone/.test(navigator.userAgent),
    brands: navigator.userAgentData?.brands,
  }));
  if (process.env.KOVA_FULL_CHROME === "true") verifyBrand("chrome", actual.brands);
  if (process.env.KOVA_FULL_EDGE === "true") verifyBrand("msedge", actual.brands);
  if (pinch !== 1) expect(actual.scale).toBeCloseTo(pinch, 2);
  expect(actual.dpr).toBeCloseTo(dpr, 2);
  expect(actual).toMatchObject({
    dark: theme === "dark",
    reduce: motion === "reduced",
    forced,
    iphone,
  });
  // Firefox reports the emulated viewport as screen and maxTouchPoints=0
  // even when touch input is enabled. Verify delivery with a trusted event.
  if (config.browserName === "chromium") expect(actual.screen).toEqual([screenWidth, screenHeight]);
  if (config.browserName === "firefox") expect(actual.screen).toEqual([width, height]);
  return actual;
}
// A mobile pinch scales the visual viewport without changing the layout
// viewport. Verify actual magnification and keyboard focus at each stop.
// Chromium exposes this through CDP. Do not infer it from a CSS transform.
async function checkPinch(page) {
  const cdp = await page.context().newCDPSession(page);
  const { width } = page.viewportSize();
  const levels = [];
  try {
    for (const factor of [1.25, 1.5, 2, 3, 4]) {
      await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: factor });
      await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeCloseTo(factor, 2);
      const before = await page.evaluateHandle(() => document.activeElement);
      await page.keyboard.press("Tab");
      const state = await page.evaluate(
        (prev) => ({
          width: visualViewport.width,
          scale: visualViewport.scale,
          focus:
            document.hasFocus() &&
            document.activeElement !== prev &&
            document.activeElement !== document.body,
        }),
        before,
      );
      await before.dispose();
      expect(state.focus).toBe(true);
      expect(Math.abs(state.width * state.scale - width)).toBeLessThan(2);
      expect(state.scale).toBeCloseTo(factor, 2);
      levels.push(factor * 100);
    }
    return levels;
  } finally {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeCloseTo(1, 2);
    await cdp.detach();
  }
}

async function ready(page, theme) {
  await restoreDisplay(
    page,
    config.browserName,
    { width, height },
    theme,
    motion === "reduced" ? "reduce" : "no-preference",
  );
  await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
    timeout: 30000,
  });
  await expect(page.locator("body")).not.toHaveText("");
  await magnify(page);
  // Both fallback screens can be hydrated documents with HTTP status 200.
  await expect(page.locator("#route-error-title, #not-found-title")).toHaveCount(0);
  await expect(
    page.getByText(/^(?:404|page not found|something went wrong|application error)$/i).first(),
  ).not.toBeVisible();
}
async function inventory(page) {
  return page.locator(selector).evaluateAll((nodes) => {
    const counts = new Map();
    const rows = [];
    for (const [index, e] of nodes.entries()) {
      const style = getComputedStyle(e);
      // Closed disclosure descendants can still have layout boxes in Chromium.
      let hiddenInDetails = false;
      for (let node = e.parentElement; node; node = node.parentElement) {
        if (
          node.localName === "details" &&
          !node.open &&
          !node.querySelector(":scope > summary")?.contains(e)
        ) {
          hiddenInDetails = true;
          break;
        }
      }
      if (
        hiddenInDetails ||
        !e.getClientRects().length ||
        style.visibility === "hidden" ||
        e.closest("[inert],[aria-hidden=true]") ||
        e.matches("[data-radix-focus-guard]")
      )
        continue;
      const tag = e.localName;
      const kind = e.getAttribute("role") || tag;
      const label = (
        e.getAttribute("aria-label") ||
        e.getAttribute("title") ||
        (e.type === "range"
          ? e.labels?.[0]?.querySelector("span:not([aria-hidden])")?.innerText
          : null) ||
        e.labels?.[0]?.innerText ||
        // WebKit reports empty innerText while the skip link is clipped.
        (e.matches("a.sr-only[href='#main-content']") ? e.textContent : null) ||
        e.innerText ||
        e.getAttribute("placeholder") ||
        e.querySelector("img")?.alt ||
        e.name ||
        e.id ||
        ""
      )
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 180);
      const href = e.getAttribute("href");
      const scope = [
        ...(function* () {
          for (let node = e.parentElement; node; node = node.parentElement) {
            if (node.matches("header,footer,main,dialog,nav,[role=dialog],[role=menu],details"))
              yield [
                node.localName,
                node.getAttribute("aria-label"),
                node.querySelector(":scope > summary")?.innerText,
              ];
          }
        })(),
      ];
      const group = e
        .closest("[role=group],[role=tablist],fieldset,section")
        ?.getAttribute("aria-label");
      const base = JSON.stringify([scope, group, kind, label, href, e.type]);
      const nth = (counts.get(base) || 0) + 1;
      counts.set(base, nth);
      const key = base + ":" + nth;
      rows.push({
        key,
        footer: !!e.closest(".kova-footer-nav a"),
        main: !!e.closest("main"),
        chapter: e.matches('button[aria-controls="overview-product-gallery"]'),
        output: e.matches(".kova-response-output-content"),
        supportAnswer: e.matches(".kova-support-answer > summary"),
        supportTopic: e.id === "support-topic",
        modelArticle: e.getAttribute("data-model-article"),
        directoryRow: e.matches(".kova-help-faq-toggle,.country-option"),
        index,
        kind,
        label,
        tag,
        href,
        type: e.type,
        disabled: e.matches(":disabled,[aria-disabled=true]"),
        readOnly: e.readOnly,
        options:
          tag === "select"
            ? Array.from(e.options)
                .filter((o) => !o.disabled && !o.closest("optgroup:disabled"))
                .map((o) => o.value)
            : null,
        keyboard: e.matches(".sr-only"),
        backToTop: e.matches(".legal-endnote a[href='#main-content']"),
        sectionLink: e.matches(".legal-toc-mobile a[href]"),
        tabIndex: e.tabIndex,
        state: [
          e.getAttribute("aria-expanded"),
          e.getAttribute("aria-pressed"),
          e.getAttribute("aria-selected"),
          e.getAttribute("aria-checked"),
          e.matches("input[type=checkbox],input[type=radio]") ? e.checked : null,
          tag === "summary" ? e.parentElement.open : null,
        ],
      });
    }
    return rows;
  });
}
async function signature(page) {
  return digest(
    await page.evaluate(() =>
      JSON.stringify([
        location.href,
        document.body.innerText,
        Array.from(
          document.querySelectorAll(
            "input,textarea,select,details,[aria-expanded],[aria-pressed],[aria-selected],[aria-checked],[role=dialog],[data-state]",
          ),
          (e) => [
            e.value,
            e.checked,
            e.open,
            ...["aria-expanded", "aria-pressed", "aria-selected", "aria-checked", "data-state"].map(
              (k) => e.getAttribute(k),
            ),
          ],
        ),
      ]),
    ),
  );
}
async function publicContext(browser, browserName, theme, input = primary, localSamples = false) {
  expect(browserName).toBe(config.browserName);
  const context = await browser.newContext({
    ...(iphone ? devices["iPhone 13"] : {}),
    screen: { width: screenWidth, height: screenHeight },
    deviceScaleFactor: dpr,
    reducedMotion: motion === "reduced" ? "reduce" : "no-preference",
    ...(forced ? { forcedColors: "active" } : {}),
    baseURL: origin,
    viewport: { width, height },
    hasTouch: input === "touch",
    ...(browserName === "firefox" ? {} : { isMobile: touch }),
    colorScheme: theme,
    serviceWorkers: "block",
    acceptDownloads: localSamples,
  });
  // Every navigation and popup gets the same scale, including reloads and replay.
  await context.addInitScript(
    ({ theme, text, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem("kova-theme-mode", theme);
      if (text === 100) return;
      const scale = () =>
        document.documentElement.style.setProperty(
          "font-size",
          (16 * text) / 100 + "px",
          "important",
        );
      if (document.documentElement) scale();
      else document.addEventListener("DOMContentLoaded", scale, { once: true });
    },
    { theme, text, origin },
  );
  await context.route("**/*", async (r) => {
    const req = r.request(),
      u = new URL(req.url());
    if (
      u.origin !== origin ||
      !["GET", "HEAD"].includes(req.method()) ||
      /^\/(?:logout|signout|sign-out|oauth|auth\/callback)(?:\/|$)/.test(u.pathname)
    )
      return r.abort("blockedbyclient");
    return r.continue();
  });
  return context;
}
// Exercise long directories in place. Replaying the entire page for every row
// both loses pagination and spends most of the preview lifetime in navigation.
async function auditDirectory(page, path, data, save, input, reset) {
  const help = path === "/help";
  const rows = page.locator(help ? ".kova-help-faq-toggle" : ".country-option");
  await expect(rows.first()).toBeVisible();
  if (help) {
    const more = page.getByRole("button", { name: "Show more answers", exact: true });
    const total = Number(
      (await page.locator(".kova-help-answers-header span").last().innerText()).replace(/\D/g, ""),
    );
    expect(total).toBeGreaterThan(0);
    // Replay the whole directory from its first page for each activation.
    const activations = methodsFor(config, input).includes("keyboard")
      ? [input, "Enter", "Space"]
      : [input];
    for (const activation of activations) {
      if (activation !== input) await reset();
      await expect(rows).toHaveCount(24);
      while ((await rows.count()) < total) {
        const count = await rows.count();
        await expect(more).toBeVisible();
        if (activation === input) await choose(more, input);
        else {
          await more.focus();
          await expect(more).toBeFocused();
          await more.press(activation);
        }
        await expect.poll(() => rows.count()).toBeGreaterThan(count);
        await expect(rows).toHaveCount(Math.min(count + 24, total));
        data.actions.push({
          key: "Show more answers after " + count,
          method: activation === input ? input : "keyboard",
          activation,
          kind: "pagination",
          completed: true,
        });
      }
      await expect(rows).toHaveCount(total);
      await expect(more).toBeHidden();
      save();
    }
  }
  const labels = await rows.evaluateAll((nodes) => nodes.map((el) => el.innerText));
  expect(new Set(labels).size).toBe(labels.length);
  for (const method of methodsFor(config, input)) {
    for (const [index, key] of labels.entries()) {
      const el = rows.nth(index);
      const record = { key, method, kind: help ? "answer" : "country" };
      data.actions.push(record);
      await el.focus();
      await expect(el).toBeFocused();
      if (method === "mouse") await hover(el);
      const press = () => (method === "keyboard" ? el.press("Enter") : pointerAction(el, method));
      await press();
      if (help) {
        const panel = page.locator('[id="' + (await el.getAttribute("aria-controls")) + '"]');
        await expect(el).toHaveAttribute("aria-expanded", "true");
        await expect(panel).toBeVisible();
        await expect(panel).not.toHaveText("");
        await press();
        await expect(el).toHaveAttribute("aria-expanded", "false");
        await expect(panel).toBeHidden();
        if (method === "keyboard") {
          await el.press("Space");
          await expect(panel).toBeVisible();
          await el.press("Space");
          await expect(panel).toBeHidden();
        }
      } else {
        const name = await el.locator("span").first().innerText();
        await expect(el).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator(".countries-result h2")).toHaveText(name);
        await expect(page.locator(".country-option[aria-pressed=true]")).toHaveCount(1);
        await press();
        await expect(el).toHaveAttribute("aria-pressed", "true");
      }
      record.completed = true;
      if (index % 25 === 0) save();
    }
  }
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);
}
// Exercise the gallery in sequence. Replaying a click from a new document
// loses the previous scroll position and can leave Previous disabled.
async function auditGallery(page, data, save, input) {
  const chapters = page.locator(".public-gallery-chapters button");
  const next = page.getByRole("button", { name: "Next", exact: true });
  const previous = page.getByRole("button", { name: "Previous", exact: true });
  const cards = page.locator("#overview-product-gallery .public-product-card");
  await expect(chapters).toHaveCount(4);
  await expect(cards).toHaveCount(4);
  await expect(previous).toBeDisabled();
  for (const method of methodsFor(config, input)) {
    const choose = async (button, index) => {
      const action = { key: await button.innerText(), method, kind: "gallery", chapter: index + 1 };
      data.actions.push(action);
      await button.focus();
      await expect(button).toBeFocused();
      if (method === "keyboard") await button.press("Enter");
      else {
        if (method === "mouse") await hover(button);
        await pointerAction(button, method);
      }
      await expect(chapters.nth(index)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".public-gallery-counter")).toHaveText(index + 1 + " / 4");
      await expect
        .poll(() =>
          cards.nth(index).evaluate((card) => {
            const box = card.getBoundingClientRect(),
              rail = card.closest("#overview-product-gallery").getBoundingClientRect();
            return (
              (Math.min(box.right, rail.right) - Math.max(box.left, rail.left)) /
              Math.min(rail.width, box.width)
            );
          }),
        )
        .toBeGreaterThan(0.95);
      action.completed = true;
      save();
    };
    for (let n = 1; n < 4; n++) await choose(next, n);
    await expect(next).toBeDisabled();
    for (let n = 2; n >= 0; n--) await choose(previous, n);
    await expect(previous).toBeDisabled();
    for (const n of [0, 1, 2, 3, 0]) await choose(chapters.nth(n), n);
  }
}

// The same Check answer button appears on both questions. Reach the score
// and restart states for every answer pair, including both incorrect choices.
async function auditQuiz(page, data, save, input) {
  const quiz = page.locator('[data-overview-demo="research"]');
  const disclosure = page.locator('[data-product="research"] .overview-demo-disclosure > summary');
  const button = (name) => quiz.getByRole("button", { name, exact: true });
  for (const method of methodsFor(config, input)) {
    const press = async (el, radio = false) => {
      await el.focus();
      await expect(el).toBeFocused();
      if (method === "keyboard") await el.press(radio ? "Space" : "Enter");
      else {
        if (method === "mouse") await hover(el);
        await pointerAction(el, method);
      }
    };
    await press(disclosure);
    await press(button("Try a quiz"));
    const check = button("Check answer");
    for (const first of ["Photosynthesis", "Wind dispersal", "Soil formation"]) {
      for (const second of ["Verify the evidence", "Make the source shorter"]) {
        const record = { kind: "quiz", key: [first, second].join(" / "), method };
        data.actions.push(record);
        let score = 0;
        for (const [i, name] of [first, second].entries()) {
          await expect(
            quiz.getByText("Question " + (i + 1) + " of 2", { exact: true }),
          ).toBeVisible();
          await expect(check).toBeDisabled();
          const answer = quiz.getByRole("radio", { name, exact: true });
          await press(answer, true);
          await expect(answer).toBeChecked();
          await press(check);
          const correct = name === (i === 0 ? "Photosynthesis" : "Verify the evidence");
          if (correct) score++;
          await expect(
            quiz.getByRole("status").getByText(correct ? "Correct" : "Incorrect", { exact: true }),
          ).toBeVisible();
          await press(button(i === 0 ? "Next question" : "See score"));
        }
        await expect(quiz.getByRole("status")).toHaveText(score + " of 2 correct");
        await press(button("Start over"));
        await expect(check).toBeDisabled();
        record.completed = true;
        save();
      }
    }
    await press(button("Inspect sources"));
    await expect(quiz.locator(".overview-source-sample")).toBeVisible();
    await press(disclosure);
  }
}

// The support picker keeps focus on its search input. The highlighted
// option and the screen-reader "Selected" text change as the menu is used.
// Exercise it as one widget instead of replaying transient portal ordinals.
async function auditSupportTopics(page, trigger, method, record) {
  const input = page.getByRole("combobox", { name: "Search support topics" });
  const options = page.getByRole("listbox").getByRole("option");
  const open = async () => {
    if (method === "keyboard") await trigger.press("Enter");
    else await pointerAction(trigger, method);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(input).toBeFocused();
    await expect(options).toHaveCount(11);
  };
  const closed = async () => {
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(input).toHaveCount(0);
  };
  await open();
  const labels = await options.evaluateAll((items) =>
    items.map((item) => item.querySelector("span:not(.sr-only)")?.innerText.trim()),
  );
  expect(labels.every(Boolean)).toBe(true);
  expect(new Set(labels).size).toBe(labels.length);
  await input.fill("project");
  await expect(input).toHaveValue("project");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("Projects");
  await input.fill("no-such-support-topic");
  await expect(options).toHaveCount(0);
  await expect(page.getByText("No options found.", { exact: true })).toBeVisible();
  await input.fill("");
  await expect(options).toHaveCount(labels.length);
  await input.press("Escape");
  await closed();
  const checked = [];
  for (const [index, label] of labels.entries()) {
    await open();
    const option = options.nth(index);
    await expect(option).toContainText(label);
    if (method === "keyboard") {
      await input.fill(label);
      await expect(options).toHaveCount(1);
      await expect(options.first()).toHaveAttribute("aria-selected", "true");
      await input.press("Enter");
    } else {
      if (method === "mouse") await hover(option);
      await pointerAction(option, method);
    }
    await closed();
    await expect(trigger).toHaveText(label);
    checked.push(label);
  }
  if (record) record.topics = checked;
}

async function modelReader(page, hash, method, theme) {
  const reader = page.locator(".models-reader");
  await expect(reader).toHaveAttribute("data-active-model", hash.slice(1));
  await expect(reader.locator("h1")).toBeVisible();
  await expect(reader.locator("h1")).toBeFocused();
  const field = reader.locator("form.public-try-composer textarea");
  const add = reader.getByRole("button", { name: "Insert example prompt", exact: true });
  const send = reader.locator(".public-try-send");
  const examples = [];
  const prompts = new Set();
  let draft = "";
  await expect(field).toHaveValue("");
  await expect(send).toBeDisabled();
  const slider = reader.getByRole("slider", { name: "Response effort" });
  for (const label of ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"]) {
    const button = reader
      .locator(".models-effort-labels")
      .getByRole("button", { name: label, exact: true });
    if (method === "keyboard") await button.press("Enter");
    else await pointerAction(button, method);
    await expect(slider).toHaveAttribute("aria-valuetext", label);
    await expect(reader.locator(".models-config-content")).toHaveAttribute(
      "data-configuration",
      label,
    );
    await expect(reader.locator("[data-try-selection]")).toContainText(label);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(reader.locator(".models-effort-labels [aria-pressed=true]")).toHaveCount(1);
    // The directory composer uses a generic prompt. Each article must insert
    // its own current example without losing earlier text or submitting it.
    const example = reader.locator(".models-example p");
    await expect(example).toBeVisible();
    const prompt = (await example.textContent()).trim();
    expect(prompt.length).toBeGreaterThan(10);
    expect(prompts.has(prompt)).toBe(false);
    prompts.add(prompt);
    await expect(field).toHaveValue(draft);
    await choose(add, method);
    draft = draft ? draft + "\n\n" + prompt : prompt;
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(draft);
    await expect(send).toBeEnabled();
    examples.push(label);
  }
  await field.fill("");
  await expect(send).toBeDisabled();
  if (method !== "keyboard") await exerciseTrack(slider, method);
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
  if (method === "keyboard") {
    for (const [key, label] of [
      ["ArrowRight", "Medium"],
      ["ArrowUp", "High"],
      ["ArrowLeft", "Medium"],
      ["ArrowDown", "Lite"],
    ]) {
      await slider.press(key);
      await expect(slider).toHaveAttribute("aria-valuetext", label);
      await expect(reader.locator(".models-config-content")).toHaveAttribute(
        "data-configuration",
        label,
      );
    }
    await slider.press("PageUp");
    expect(await slider.evaluate((e) => e.valueAsNumber)).toBeGreaterThan(0);
    await slider.press("End");
    await slider.press("PageDown");
    expect(await slider.evaluate((e) => e.valueAsNumber)).toBeLessThan(5);
  }
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "Ultra");
  const more = reader.locator("[data-model-article]");
  await expect(more).toHaveCount(6);
  for (let n = 0; n < 6; n++) {
    const other = more.nth(n);
    const id = await other.getAttribute("data-model-article");
    await expect(other).toHaveAttribute("href", "#" + id);
    if (method === "keyboard") await other.press("Enter");
    else await pointerAction(other, method);
    await expect(reader).toHaveAttribute("data-active-model", id);
    await page.goBack();
    await expect(reader).toHaveAttribute("data-active-model", hash.slice(1));
  }
  const compare = reader.getByRole("link", { name: "Compare plans", exact: true });
  await expect(compare).toHaveAttribute("href", "/pricing");
  await choose(compare, method);
  await page.waitForURL(origin + "/pricing", { waitUntil: "domcontentloaded", timeout: 15000 });
  await expect(page).toHaveURL(origin + "/pricing");
  await ready(page, theme);
  await expect(page.locator("main h1#pricing-title")).toBeVisible();
  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(origin + "/modes" + hash);
  await ready(page, theme);
  await expect(reader).toHaveAttribute("data-active-model", hash.slice(1));
  const crumb = page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Models", exact: true });
  await expect(crumb).toHaveAttribute("href", "/modes");
  await choose(crumb, method);
  await expect(page.locator(".models-card")).toHaveCount(7);
  await expect(page.locator(".models-hero h1")).toBeFocused();
  await choose(page.locator('.models-card a[href="' + hash + '"]'), method);
  await expect(reader).toHaveAttribute("data-active-model", hash.slice(1));
  await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
  await choose(reader.locator(".models-back"), method);
  await expect(page.locator(".models-card")).toHaveCount(7);
  await expect(page.locator(".models-hero h1")).toBeFocused();
  return { examples, pricingReturn: true, breadcrumb: true, allModels: true };
}

const choose = (el, method) =>
  method === "keyboard" ? el.press("Enter") : pointerAction(el, method);

async function libraryCombinations(page, data, input) {
  const library = page.locator(".library-sample");
  for (const method of methodsFor(config, input))
    for (const layout of ["Grid", "List"]) {
      const view = library.getByRole("button", { name: layout + " view" });
      await choose(view, method);
      await expect(view).toHaveAttribute("aria-pressed", "true");
      for (const [category, kind] of Object.entries({
        All: null,
        Chats: "Conversation",
        Images: "Image",
        Files: "File",
        Text: "Text",
      })) {
        const filter = library.getByRole("button", { name: category, exact: true });
        await choose(filter, method);
        await expect(filter).toHaveAttribute("aria-pressed", "true");
        const items = library.locator(".library-items.is-" + layout.toLowerCase() + " article");
        await expect(items).toHaveCount(5);
        await expect(items.locator("p")).toHaveText(
          kind ? Array(5).fill(kind) : ["Conversation", "Image", "File", "Text", "Conversation"],
        );
        data.actions.push({
          key: layout + "/" + category,
          method,
          kind: "library",
          completed: true,
        });
      }
    }
}

// A repeated "Show more" has the same accessible name on every page of
// results. Traverse each topic in place, including every last partial page.
async function supportDirectory(page, data, save, input) {
  const topics = page.locator(".kova-support-topic");
  await expect(topics).toHaveCount(9);
  const search = page.getByRole("searchbox", { name: "Search support" });
  const checkFocus = async () => {
    await expect(search).toBeFocused();
    await expect(search).toBeInViewport();
    await expect(search).toBeVisible();
    const field = page.locator(".kova-support-search-field");
    await expect(field).toHaveCSS("outline-style", "solid");
    await expect(field).toHaveCSS("outline-width", "2px");
    expect(
      await field.evaluate((el) => {
        const css = getComputedStyle(el);
        return (
          css.outlineColor !== getComputedStyle(document.body).backgroundColor &&
          css.outlineColor !== "rgba(0, 0, 0, 0)"
        );
      }),
    ).toBe(true);
  };
  for (const method of methodsFor(config, input)) {
    if (method !== "keyboard") await choose(search, method);
    else {
      await search.press("Tab");
      await page.keyboard.press("Shift+Tab");
    }
    await checkFocus();
    await search.fill("billing");
    await expect(search).toHaveValue("billing");
    await checkFocus();
    const result = page.locator(".kova-support-answer summary").first();
    await choose(result, method);
    await expect(page.locator(".kova-support-answer[open]").first()).toBeVisible();
    await choose(result, method);
    await search.fill("noresultsqzx987");
    await expect(search).toHaveValue("noresultsqzx987");
    await checkFocus();
    await expect(page.locator(".kova-support-results [role=status]")).toHaveText("0 answers");
    await expect(page.locator(".kova-support-answer")).toHaveCount(0);
    await expect(page.locator(".kova-support-empty")).toBeVisible();
    await choose(page.getByRole("button", { name: "Browse all topics" }), method);
    await expect(search).toHaveValue("");
    await checkFocus();
    data.actions.push({
      key: "Search, no results and clear",
      method,
      kind: "search-focus",
      completed: true,
    });
    const questions = new Set();
    for (let i = 0; i < 9; i++) {
      const topic = topics.nth(i);
      const name = await topic.locator("span").nth(0).innerText();
      await choose(topic, method);
      await expect(page.locator("#support-topics-heading")).toHaveText(name);
      const total = Number(
        (await page.locator(".kova-support-results [role=status]").innerText()).replace(/\D/g, ""),
      );
      expect(total).toBeGreaterThan(0);
      const answers = page.locator(".kova-support-answer");
      const more = page.getByRole("button", { name: "Show more answers" });
      while ((await answers.count()) < total) {
        const count = await answers.count();
        await choose(more, method);
        await expect(answers).toHaveCount(Math.min(total, count + 12));
      }
      await expect(answers).toHaveCount(total);
      await expect(more).toBeHidden();
      for (let j = 0; j < total; j++) {
        const answer = answers.nth(j),
          summary = answer.locator("summary"),
          body = answer.locator("p");
        const key = await summary.innerText();
        questions.add(key);
        await choose(summary, method);
        await expect(body).toBeVisible();
        await expect(body).not.toHaveText("");
        await choose(summary, method);
        await expect(body).toBeHidden();
        if (method === "keyboard") {
          await summary.press("Space");
          await expect(body).toBeVisible();
          await summary.press("Space");
          await expect(body).toBeHidden();
        }
        data.actions.push({ key, method, kind: "support-answer", completed: true });
      }
      await choose(page.getByRole("button", { name: "All topics", exact: true }), method);
      await expect(topics).toHaveCount(9);
      save();
    }
    expect(questions.size).toBeGreaterThanOrEqual(1000);
  }
}

const pages = [];
const fixtures = [];
const planPage = (index, theme, input, title, run) =>
  pages.push({ index, theme, input, title, run });
const plan = (title, run) => fixtures.push({ title, run });

for (const input of pointers)
  for (const [i, route] of routes.entries()) {
    for (const theme of themes) {
      planPage(
        i,
        theme,
        input,
        "Controls " + (i + 1) + " " + route + " " + theme + " " + input,
        async ({ browser, browserName }) => {
          test.setTimeout(5400000);
          const ctx = await publicContext(browser, browserName, theme, input);
          let page;
          const blocked = new Set();
          const inputEvents = new Set();
          await ctx.exposeBinding("recordPublicInput", (_, type) => {
            inputEvents.add(type);
          });
          await ctx.addInitScript(() => {
            for (const type of ["touchstart", "mousedown", "keydown", "pointerdown"])
              document.addEventListener(
                type,
                (e) => {
                  if (e.isTrusted)
                    void window.recordPublicInput(
                      type === "pointerdown" ? "pointer-" + e.pointerType : type,
                    );
                },
                { capture: true, once: true },
              );
          });
          ctx.on("requestfailed", (request) => {
            const url = new URL(request.url());
            if (url.origin !== origin || !["GET", "HEAD"].includes(request.method()))
              blocked.add(request.method() + " " + url.origin + url.pathname);
          });
          const path = route.split("#")[0];
          const file = dir + "/" + (i + 1) + "-" + theme + "-" + input + ".json";
          const data = {
            sha,
            route,
            theme,
            input,
            config,
            browserName,
            actions: [],
            disabled: [],
            issues: [],
            keyboard: [],
            done: false,
          };
          const save = () =>
            writeFileSync(file, JSON.stringify({ ...data, blocked: [...blocked] }));
          const issue = (key, reason) => {
            data.issues.push({ key, reason: String(reason).slice(0, 600) });
          };
          const queue = [],
            keys = new Set();
          const images = new Map();
          const scanImages = async () => {
            for (const row of await page.evaluate(inspectArtwork))
              images.set(JSON.stringify(row), row);
            data.artwork = [...images.values()];
          };
          const discover = async (chain) => {
            await scanImages();
            const list = await inventory(page);
            for (const row of list) {
              if (path === "/overview" && row.chapter) continue;
              if (path === "/contact-support" && row.supportAnswer) continue;
              if (
                row.directoryRow &&
                (path === "/help" || path === "/resources/supported-countries")
              )
                continue;
              if (row.disabled) {
                if (!data.disabled.includes(row.key)) data.disabled.push(row.key);
                continue;
              }
              const values =
                row.options ||
                (row.type === "range"
                  ? [
                      "Home",
                      "End",
                      "ArrowLeft",
                      "ArrowRight",
                      "ArrowUp",
                      "ArrowDown",
                      "PageUp",
                      "PageDown",
                      "track",
                    ]
                  : [null]);
              const keyAction =
                row.tabIndex >= 0 &&
                !row.keyboard &&
                (row.tag === "select" ||
                  row.href !== null ||
                  [
                    "button",
                    "summary",
                    "link",
                    "tab",
                    "menuitem",
                    "switch",
                    "checkbox",
                    "radio",
                    "option",
                  ].includes(row.kind) ||
                  [
                    "submit",
                    "button",
                    "checkbox",
                    "radio",
                    "text",
                    "search",
                    "email",
                    "textarea",
                    "url",
                    "tel",
                    "number",
                    "password",
                  ].includes(row.type));
              for (const value of values) {
                // Preserve keyboard replay in both contexts and also exercise
                // the visible endnote link using the actual pointer.
                const methods = row.backToTop
                  ? [input, "keyboard"]
                  : row.type === "range"
                    ? value === "track"
                      ? [input]
                      : input === primary
                        ? ["keyboard"]
                        : []
                    : keyAction
                      ? methodsFor(config, input)
                      : [row.keyboard ? "keyboard" : input];
                for (const method of methods) {
                  // Native buttons and summaries support both Enter and Space.
                  // Preserve a separate replay chain for each activation.
                  const bothKeys =
                    method === "keyboard" &&
                    value === null &&
                    ((row.tag === "button" && row.kind === "button") || row.tag === "summary");
                  for (const activation of bothKeys ? [value, "Space"] : [value]) {
                    const id = JSON.stringify([row.key, activation, row.state, method]);
                    if (keys.has(id)) continue;
                    keys.add(id);
                    queue.push({
                      key: row.key,
                      value: activation,
                      chain,
                      state: row.state,
                      method,
                    });
                  }
                }
              }
            }
            return list;
          };
          const reset = async () => {
            // Reloading Academy after tabbing through its cards restores the rail
            // at the end. Start independent replays with a fresh navigation.
            if (path === "/academy" && page.url() !== "about:blank") await page.goto("about:blank");
            const res = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 30000 });
            expect(res?.ok()).toBe(true);
            await ready(page, theme);
            await expect(page.locator("main").first()).toBeVisible({ timeout: 15000 });
            if (path === "/") {
              await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
              await expect(
                page.locator('.public-sign-in [data-provider-state="pending"]'),
              ).toHaveCount(0, { timeout: 30000 });
              const providers = page.locator(
                '.public-sign-in [data-provider-state="available"]:enabled',
              );
              expect(
                await providers.evaluateAll((nodes) =>
                  nodes
                    .filter((el) => getComputedStyle(el).opacity !== "1")
                    .map((el) => el.textContent),
                ),
              ).toEqual([]);
            }
            data.environment = await verifyEnvironment(page, theme);
            if (!data.artwork) await scanImages();
            if (path === "/academy") {
              await expect(page.getByRole("button", { name: "Next articles" })).toBeEnabled();
              await expect(page.getByRole("button", { name: "Previous articles" })).toBeDisabled();
            }
            if (path === "/status")
              await expect(page.locator(".kova-status-summary")).toHaveAttribute(
                "data-state",
                /^(responding|unverified)$/,
              );
            if (route === "/pricing#compare-plans") {
              const panel = page.locator("details.pricing-detailed-comparison");
              await choose(panel.locator("summary"), input);
              await expect(panel.locator(".pricing-detail-feature").first()).toBeVisible();
            }
          };
          const locate = async (key) => {
            let row;
            await expect
              .poll(
                async () => {
                  row = (await inventory(page)).find((r) => r.key === key && !r.disabled);
                  return !!row;
                },
                { timeout: 3000, message: "Replay " + key },
              )
              .toBe(true);
            if (!row) throw Error("Control missing on replay " + key);
            return { row, el: page.locator(selector).nth(row.index) };
          };
          const activate = async (step, record) => {
            const { el, row } = await locate(step.key);
            if (step.hoverOnly && step.paginationSetup) {
              const other = page.getByRole("button", { name: step.paginationSetup, exact: true });
              await choose(other, step.method);
              await expect(other).toHaveAttribute("aria-current", "page");
            }
            if (step.hoverOnly) {
              await hover(el);
              return "hover";
            }
            const copyAgain =
              (["/getting-started", "/use-cases"].includes(path) &&
                ["Try again", "Copied"].includes(row.label)) ||
              (path === "/overview" && ["Couldn’t copy. Retry", "Copied"].includes(row.label));
            // The fallback content loses its tabIndex on success, shifting the
            // ordinal of the button in the inventory. Keep its original node.
            const copyButton = copyAgain ? await el.elementHandle() : null;
            if (copyButton)
              await page.evaluate((repeat) => {
                // Simulate a grant after denial. On repeated success retain the
                // browser implementation and observe the actual new write.
                const original = navigator.clipboard.writeText.bind(navigator.clipboard);
                delete document.documentElement.dataset.retryCopy;
                Object.defineProperty(navigator.clipboard, "writeText", {
                  configurable: true,
                  value: async (text) => {
                    if (repeat) await original(text);
                    document.documentElement.dataset.retryCopy = text;
                  },
                });
              }, row.label === "Copied");
            const href = row.href === null ? null : new URL(row.href, page.url());
            if (path === "/overview" && ["Apply draft", "Discard changes"].includes(row.label)) {
              // The timeline lives inside a horizontally scrollable card. Bring
              // both scroll axes to rest before transferring focus from the editor.
              await el.evaluate((e) =>
                e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }),
              );
              await el.scrollIntoViewIfNeeded();
            }
            if (record) {
              if (row.tabIndex >= 0) {
                await el.focus();
                await expect(el).toBeFocused({ timeout: 1500 });
                record.focus = true;
                record.focusContrast = await interactionContrast(
                  page,
                  "focus",
                  await el.elementHandle(),
                );
              }
              if (step.method === "mouse") {
                await hover(el);
                record.hover = true;
                record.hoverContrast = await interactionContrast(
                  page,
                  "hover",
                  await el.elementHandle(),
                );
                await discover([
                  ...step.chain,
                  {
                    key: step.key,
                    hoverOnly: true,
                    paginationSetup: step.paginationSetup,
                    method: step.method,
                  },
                ]);
              }
            }
            if (path === "/help" && row.supportTopic) {
              await auditSupportTopics(page, page.locator("#support-topic"), step.method, record);
              return "support-topics";
            }
            if (row.output) {
              await el.focus();
              await expect(el).toBeFocused();
              await expect(el).not.toHaveAttribute("data-collapsed", "true");
              return "focus-output";
            }
            if (path === "/overview" && row.kind === "combobox") {
              const choose = async (target) =>
                step.method === "keyboard"
                  ? target.press("Enter")
                  : pointerAction(target, step.method);
              const trigger = page.getByRole("combobox", { name: row.label, exact: true });
              const options = page.getByRole("listbox").getByRole("option");
              for (const name of ["Planned", "In progress", "Done"]) {
                await choose(trigger);
                await expect(options).toHaveCount(3);
                await choose(page.getByRole("option", { name, exact: true }));
                await expect(trigger).toHaveAttribute("aria-expanded", "false");
                await expect(trigger).toHaveText(name);
              }
              return "milestone-status";
            }
            if (row.type === "date") {
              const date = await el.evaluate((e) => {
                const value = e.valueAsNumber + (e.max ? -1 : 1) * 86400000;
                return new Date(value).toISOString().slice(0, 10);
              });
              await el.fill(date);
              await expect(el).toHaveValue(date);
              expect(await el.evaluate((e) => e.validity.valid)).toBe(true);
              return "date";
            }
            if (row.kind === "region") {
              await expect(el).toBeFocused();
              await expect(el).toHaveAccessibleName(row.label);
              await el.press("ArrowRight");
              return "focus-region";
            }
            if (row.readOnly) {
              await expect(el).not.toBeEditable();
              return "read-only";
            }
            if (row.type === "file") {
              await el.setInputFiles({
                name: "example.txt",
                mimeType: "text/plain",
                buffer: Buffer.from("Example"),
              });
              return "fixture-file";
            }
            if (row.tag === "select") {
              // Guided Help prepends an out-of-filter selection and removes it
              // when another issue is chosen. The option value survives reordering.
              if (step.method === "keyboard") {
                const options = await el.evaluate((e) =>
                  Array.from(e.options)
                    .filter((o) => !o.disabled && !o.closest("optgroup:disabled"))
                    .map((o) => o.value),
                );
                const index = options.indexOf(step.value);
                expect(index).toBeGreaterThanOrEqual(0);
                await el.press("Home");
                for (let n = 0; n < index; n++) await el.press("ArrowDown");
                await el.press("Enter");
              } else {
                await pointerAction(el, step.method);
                await el.press("Escape");
                await el.selectOption({ value: step.value });
              }
              await expect(el).toHaveValue(step.value);
              return "selection";
            }
            if (row.type === "range") {
              if (step.value === "track") {
                await exerciseTrack(el, step.method);
                return "range-track";
              }
              const [min, max, now, unit] = await el.evaluate((e) => [
                +e.min,
                +e.max,
                e.valueAsNumber,
                +e.step || 1,
              ]);
              if (step.value === "PageUp") await el.press("Home");
              if (step.value === "PageDown") await el.press("End");
              await el.press(step.value);
              if (step.value === "PageUp" || step.value === "PageDown") {
                const after = await el.evaluate((e) => e.valueAsNumber);
                expect(after).toBeGreaterThanOrEqual(min);
                expect(after).toBeLessThanOrEqual(max);
                if (step.value === "PageUp") expect(after).toBeGreaterThan(min);
                else expect(after).toBeLessThan(max);
              } else {
                const decrement = ["ArrowLeft", "ArrowDown"].includes(step.value);
                const next =
                  step.value === "Home"
                    ? min
                    : step.value === "End"
                      ? max
                      : Math.min(max, Math.max(min, now + (decrement ? -unit : unit)));
                await expect(el).toHaveValue(String(next));
              }
              return "slider";
            }
            if (
              row.tag === "textarea" ||
              (await el.evaluate((e) => e.isContentEditable)) ||
              (row.tag === "input" &&
                ["email", "search", "text", "number", "tel", "url", "password"].includes(row.type))
            ) {
              const value =
                {
                  email: "qa@example.invalid",
                  number: "2",
                  tel: "5550100",
                  url: "https://example.invalid/",
                }[row.type] || "project";
              if (step.clear) {
                await el.fill("");
                return "clear";
              }
              if (step.method !== "keyboard") {
                await pointerAction(el, step.method);
                await expect(el).toBeFocused();
              }
              if (
                step.method === "keyboard" &&
                ["search", "text", "email", "textarea"].includes(row.type)
              ) {
                await el.fill("");
                await el.pressSequentially(value);
              } else await el.fill(value);
              if (row.tag === "textarea" || row.tag === "input")
                await expect(el).toHaveValue(value);
              return "field";
            }
            if (
              href &&
              (href.origin !== origin ||
                manualPath(href.pathname) ||
                (await el.evaluate((e) => e.hasAttribute("download"))))
            ) {
              const native =
                path === "/download" &&
                row.label === "Open installed native app" &&
                row.href === "kovagpt://open";
              if (!native && !["https:", "mailto:", "tel:", "http:"].includes(href.protocol))
                throw Error("Unsupported URL " + href.protocol);
              const intent = await captureHandoff(el, href.href, step.method, async () => {
                if (row.keyboard || step.method === "keyboard")
                  await el.press(
                    ["checkbox", "switch", "radio"].includes(row.kind) ||
                      ["checkbox", "radio"].includes(row.type)
                      ? "Space"
                      : "Enter",
                  );
                else await pointerAction(el, step.method);
              });
              await expect(el).toHaveAttribute("data-audit-click", "yes");
              if (record) {
                record.destination = href.href;
                record.manual = true;
                record.handoff = intent;
              }
              return "handoff-only";
            }
            if (row.keyboard || step.method === "keyboard")
              await el.press(
                step.value === "Space" ||
                  ["checkbox", "switch", "radio"].includes(row.kind) ||
                  ["checkbox", "radio"].includes(row.type)
                  ? "Space"
                  : "Enter",
              );
            else await pointerAction(el, step.method);
            if (copyButton) {
              const text = await copyButton.evaluate(
                (e) =>
                  e.closest(".kova-response-output")?.querySelector(".kova-response-output-inner")
                    ?.textContent ??
                  document.querySelector("#ex-prompt,.gs-prompt-copy blockquote")?.textContent,
              );
              expect(text?.trim()).toBeTruthy();
              await expect(page.locator("html")).toHaveAttribute("data-retry-copy", text);
              if (path === "/overview")
                await expect.poll(() => copyButton.getAttribute("aria-label")).toBe("Copied");
              else
                await expect(
                  page.getByText("Copied to clipboard", { exact: true }).first(),
                ).toBeVisible();
              return "repeat-copy";
            }
            if (path === "/overview" && row.label === "Select content") {
              await expect
                .poll(() =>
                  page.evaluate(() => {
                    const selected = window.getSelection()?.toString().trim();
                    return (
                      !!selected &&
                      document.activeElement.matches(".kova-response-output-content") &&
                      selected === document.activeElement.innerText.trim()
                    );
                  }),
                )
                .toBe(true);
              return "select-content";
            }
            return href ? "link" : "control";
          };
          const replay = async (chain) => {
            await reset();
            for (const step of chain) {
              await activate(step);
              await page.evaluate(
                () =>
                  new Promise((r) =>
                    requestAnimationFrame(() => requestAnimationFrame(() => r(true))),
                  ),
              );
            }
          };
          const freshPage = async () => {
            const tab = await ctx.newPage();
            tab.setDefaultTimeout(4500);
            tab.on("pageerror", (err) => issue("page", err.message));
            tab.on("crash", () => issue("page", "Browser renderer crashed"));
            return tab;
          };
          page = await freshPage();
          try {
            await reset();
            await reloadDocument(page, browserName, 30000);
            await ready(page, theme);
            await expect(page.locator("main").first()).toBeVisible({ timeout: 15000 });
            if (path === "/")
              await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
            await expect.poll(() => new URL(page.url()).pathname).toBe(path);
            await verifyEnvironment(page, theme);
            // A generic div or span cannot expose an accessible name. Check the
            // rendered tree as well as the presence of labels in the markup.
            await expect(
              page.locator("main :is(div, span)[aria-label]:not([role]):visible"),
            ).toHaveCount(0);
            if (path === "/") {
              await expect(page.locator(".public-sign-in")).toHaveAccessibleName(
                "Sign in to KovaGPT",
              );
            }
            if (path === "/overview") {
              await expect(page.locator(".public-gallery-controls")).toHaveAccessibleName(
                "Product gallery controls",
              );
              await expect(page.locator(".public-gallery-chapters")).toHaveAccessibleName(
                "Choose a product chapter",
              );
            }
            data.reloaded = true;
            data.pinch = [];
            if (input === primary && touch && browserName === "chromium" && pinch === 1) {
              // Reload closes disclosures, including the second Pricing state.
              if (route === "/pricing#compare-plans") await reset();
              data.pinch = await checkPinch(page);
              await page.close();
              page = await freshPage();
            }

            data.drawerExit = null;
            if (path !== "/") {
              await reset();
              data.drawerExit = await auditDrawerExit(page, input);
              await page.close();
              page = await freshPage();
            }
            await reset();
            await auditNavigation(page, input, data);
            if (requiredScenarios(route, config, input).length) {
              await auditScenarios(page, route, config, input, data, choose, pointFor);
              save();
              await reset();
            }
            if (route === "/getting-started" || route === "/features/images") {
              for (const method of methodsFor(config, input)) {
                const launch = await imageChat(page, route, method, choose, async (tab) => {
                  await ready(tab, theme);
                  await verifyEnvironment(tab, theme);
                });
                data.actions.push(...launch);
                save();
                await reset();
              }
            }
            await auditSearchKeys(page, path, data);
            if (path === "/help" || path === "/resources/supported-countries") {
              await auditDirectory(page, path, data, save, input, reset);
              await reset();
            }
            if (path === "/overview") {
              // Keep ordinary handoff tests in their original download-blocked context.
              const local = await publicContext(browser, browserName, theme, input, true);
              try {
                const demo = await local.newPage();
                const errors = [];
                demo.on("pageerror", (err) => errors.push(err.message));
                const response = await demo.goto("/overview", { waitUntil: "domcontentloaded" });
                expect(response?.ok()).toBe(true);
                await ready(demo, theme);
                await verifyEnvironment(demo, theme);
                for (const method of methodsFor(config, input)) {
                  const evidence = await mediaEvidence(demo, (el) => choose(el, method));
                  data.actions.push({
                    kind: "local-media",
                    key: "download-playback-replay",
                    method,
                    completed: true,
                    ...evidence,
                  });
                }
                expect(errors).toEqual([]);
              } finally {
                await local.close();
              }
              await auditGallery(page, data, save, input);
              await auditQuiz(page, data, save, input);
              await reset();
            }
            if (path === "/contact-support") {
              await supportDirectory(page, data, save, input);
              await reset();
            }
            if (path === "/features/library") {
              await libraryCombinations(page, data, input);
              await reset();
            }
            const directoryCount = data.actions.length;
            data.specialActions = directoryCount;
            data.footer = await page.locator(".kova-public-footer").count();
            expect(data.footer).toBe(1);
            const initial = await discover([]);
            expect(initial.length).toBeGreaterThan(0);
            if (path === "/modes")
              expect(
                new Set(initial.filter((r) => r.modelArticle).map((r) => r.modelArticle)).size,
              ).toBe(7);
            if (path === "/help") expect(initial.filter((r) => r.supportTopic)).toHaveLength(1);
            const visited = new Set();
            for (let j = 0; j <= initial.length + 1; j++) {
              await page.keyboard.press("Tab");
              const idx = await page.evaluate(
                (sel) => Array.from(document.querySelectorAll(sel)).indexOf(document.activeElement),
                selector,
              );
              if (idx < 0) continue;
              if (visited.has(idx)) break;
              visited.add(idx);
              data.keyboard.push(initial.find((r) => r.index === idx)?.key || idx);
            }
            if (!visited.size) issue("keyboard", "No focusable controls reached by Tab");
            const reverse = new Set();
            for (let j = 0; j <= initial.length + 1; j++) {
              await page.keyboard.press("Shift+Tab");
              const idx = await page.evaluate(
                (sel) => Array.from(document.querySelectorAll(sel)).indexOf(document.activeElement),
                selector,
              );
              if (idx < 0) continue;
              if (reverse.has(idx)) break;
              reverse.add(idx);
            }
            data.reverseKeyboard = [...reverse].map(
              (idx) => initial.find((row) => row.index === idx)?.key || idx,
            );
            if (!reverse.size) issue("keyboard", "No focusable controls reached by Shift+Tab");
            await reset();
            save();
            // Isolate every independent replay. Keep its complete navigation
            // chain, Back and Forward in one tab, then discard that tab. A crash
            // is still a failure but cannot invalidate subsequent controls.
            let count = 0;
            for (const step of queue) {
              if (!page.isClosed()) await page.close();
              page = await freshPage();
              count++;
              const record = {
                key: step.key,
                value: step.value,
                state: step.state,
                method: step.method,
                via: step.chain.map((x) => x.key),
              };
              data.actions.push(record);
              try {
                await replay(step.chain);
                const { el, row } = await locate(step.key);
                if (pinch !== 1) {
                  record.scale = await page.evaluate(() => visualViewport.scale);
                  expect(record.scale).toBeCloseTo(pinch, 2);
                }
                expect(row.state).toEqual(step.state);
                if (row.main) record.mainTarget = row.href ?? row.label;
                if (
                  step.method === "keyboard" &&
                  ((row.tag === "button" && row.kind === "button") || row.tag === "summary")
                )
                  record.activation = step.value === "Space" ? "Space" : "Enter";
                if (row.footer) {
                  record.footer = true;
                  record.href = row.href;
                }
                // A portal or expanded list can move a control's ordinal. Keep the original
                // node for state checks so a new sibling cannot impersonate the toggle.
                const control = await el.elementHandle();
                // Clicking the current page is idempotent. The archive audit checks
                // that separately. Start its replay one page away, so this action
                // must also make a real transition and restore the requested page.
                const pageNumber = path === "/changelog" && /^Page [0-9]+$/.test(row.label);
                let paginationSetup;
                if (pageNumber && (await el.getAttribute("aria-current")) === "page") {
                  const other = page.getByRole("button", {
                    name: row.label === "Page 1" ? "Page 2" : "Page 1",
                    exact: true,
                  });
                  paginationSetup = row.label === "Page 1" ? "Page 2" : "Page 1";
                  await choose(other, step.method);
                  await expect(other).toHaveAttribute("aria-current", "page");
                  await expect(el).not.toHaveAttribute("aria-current", "page");
                }
                const before = await signature(page);
                const expanded = await el.getAttribute("aria-expanded");
                const pressed = await el.getAttribute("aria-pressed");
                const selected = await el.getAttribute("aria-selected");
                const open =
                  row.tag === "summary" ? await el.evaluate((e) => e.parentElement.open) : null;
                const action = { key: step.key, value: step.value, method: step.method };
                const rail = page.locator(".academy-rail");
                const moving =
                  path === "/academy" && ["Next articles", "Previous articles"].includes(row.label);
                const left = moving ? await rail.evaluate((e) => e.scrollLeft) : null;
                const invalid =
                  row.type === "submit" &&
                  (await el.evaluate(
                    (e) => !!e.form && !e.form.noValidate && !!e.form.querySelector(":invalid"),
                  ));
                const refresh = path === "/status" && row.label === "Check again";
                const login =
                  (path === "/" && /^Get Kova (Plus|Pro)$/.test(row.label)) ||
                  (path === "/features/reasoning" && row.label === "Send prompt to KovaGPT");
                const simulationReset = path === "/overview" && row.label === "Reset";
                if (simulationReset) {
                  const plot = page.locator('[data-overview-demo="simulation"]');
                  await plot.locator("input[type=range]").first().fill("3");
                  await expect(plot.locator("output")).toHaveText("y = 10");
                }
                if (refresh) {
                  const [response, kind] = await Promise.all([
                    page.waitForResponse((r) => new URL(r.url()).pathname === "/api/health"),
                    activate(step, record),
                  ]);
                  expect(response.ok()).toBe(true);
                  await expect(page.locator(".kova-status-summary")).toHaveAttribute(
                    "data-state",
                    /^(responding|unverified)$/,
                  );
                  record.kind = kind;
                } else record.kind = await activate({ ...step, paginationSetup }, record);
                if (pageNumber)
                  await expect(
                    page.getByRole("button", { name: row.label, exact: true }),
                  ).toHaveAttribute("aria-current", "page");
                const dest = ctx.pages().find((p) => p !== page && !p.isClosed()) || page;
                if (login) {
                  await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
                  await ready(page, theme);
                  const next = new URL(page.url()).searchParams.get("return_to");
                  if (path === "/") expect(next).toContain("plan=");
                  else expect(next).toMatch(/^\/features\/reasoning\?public_launch=[0-9a-f-]+$/);
                  record.destination = page.url();
                } else if (path === "/" && row.href === "#public-sign-in-email") {
                  const email = page.getByRole("textbox", { name: "Email address" });
                  await expect(email).toBeFocused();
                  const legal = page.locator('.public-auth-legal a[href="/terms"]');
                  const position = () =>
                    legal.evaluate((link) => [link.offsetLeft, link.offsetTop]);
                  const beforeBlur = await position();
                  await email.blur();
                  await expect(page.locator("#public-email-error")).toBeVisible();
                  expect(await position()).toEqual(beforeBlur);
                  record.destination = page.url();
                } else if (path === "/academy" && row.href === "#academy-principles") {
                  await expect(page.locator("#academy-principles")).toBeInViewport();
                  record.destination = page.url();
                } else if (record.kind === "link") {
                  const target = new URL(row.href, origin + path);
                  await expect
                    .poll(() => dest.url(), { timeout: 6000 })
                    .toMatch(/^http:\/\/127\.0\.0\.1:4189\//);
                  await expect
                    .poll(() => dest.url() === target.href || dest.url() !== origin + path, {
                      timeout: 5000,
                    })
                    .toBe(true);
                  await ready(dest, theme);
                  const final = new URL(dest.url());
                  record.destination = final.href;
                  if (row.href === "#main-content") {
                    // Resolving the fragment alone does not establish keyboard focus.
                    expect(record.focus).toBe(true);
                    expect(final.href).toBe(target.href);
                    await expect(
                      page.getByRole("link", { name: "Skip to content", exact: true }),
                    ).toHaveCount(1);
                    await expect(page.locator("main")).toHaveCount(1);
                    await expect(page.locator("main#main-content")).toBeFocused();
                    if (row.backToTop) {
                      expect(row.label).toBe("Back to top");
                      await expect(
                        page.getByRole("link", { name: "Back to top", exact: true }),
                      ).toHaveCount(1);
                      record.backToTop = true;
                    } else {
                      expect(row.label).toBe("Skip to content");
                      expect(step.method).toBe("keyboard");
                      record.skipFocus = true;
                    }
                  }
                  if (row.sectionLink) {
                    expect(final.href).toBe(target.href);
                    await expect(page.locator("details.legal-toc-mobile")).toHaveJSProperty(
                      "open",
                      false,
                    );
                  }
                  if (final.href !== target.href) {
                    record.expected = target.href;
                    if (target.pathname === "/settings/general") {
                      expect(final.pathname + final.search).toBe("/?settings=general");
                      await expect(dest.locator("[data-kova-account-entry]")).toBeVisible();
                      await expect(dest.locator('[data-settings-open="true"]')).toHaveCount(0);
                    } else if (
                      !["/auth", "/login"].includes(final.pathname) ||
                      !Array.from(final.searchParams.values()).some((v) =>
                        v.includes(target.pathname),
                      )
                    )
                      issue(step.key, "Unexpected destination " + final.href);
                  }
                  if (path === "/modes" && row.modelArticle) {
                    expect(final.pathname).toBe(path);
                    expect(target.hash).toBe("#" + row.modelArticle);
                    record.reader = await modelReader(dest, target.hash, step.method, theme);
                  } else if (target.hash && final.pathname === target.pathname)
                    await expect
                      .poll(() =>
                        dest.evaluate(
                          (h) => !!document.getElementById(decodeURIComponent(h.slice(1))),
                          target.hash,
                        ),
                      )
                      .toBe(true);
                  if (dest === page && final.pathname !== path) {
                    await page.goBack({ waitUntil: "domcontentloaded", timeout: 15000 });
                    await restoreDisplay(
                      page,
                      browserName,
                      { width, height },
                      theme,
                      motion === "reduced" ? "reduce" : "no-preference",
                    );
                    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
                    await page.goForward({ waitUntil: "domcontentloaded", timeout: 15000 });
                    await restoreDisplay(
                      page,
                      browserName,
                      { width, height },
                      theme,
                      motion === "reduced" ? "reduce" : "no-preference",
                    );
                    await expect.poll(() => new URL(page.url()).pathname).toBe(final.pathname);
                  }
                } else if (record.kind !== "handoff-only") {
                  await page.evaluate(
                    () =>
                      new Promise((r) =>
                        requestAnimationFrame(() => requestAnimationFrame(() => r(true))),
                      ),
                  );
                  if (new URL(page.url()).pathname !== path) {
                    await ready(page, theme);
                    record.destination = page.url();
                  } else {
                    if (open !== null)
                      await expect.poll(() => el.evaluate((e) => e.parentElement.open)).toBe(!open);
                    if (row.type === "checkbox" || row.type === "radio") {
                      await expect(el).toBeChecked({
                        checked: row.type === "radio" || !row.state[4],
                      });
                    }
                    if (row.state[3] !== null && row.state[3] !== "mixed" && (await el.count()))
                      await expect(el).toHaveAttribute(
                        "aria-checked",
                        String(row.kind === "radio" || row.state[3] !== "true"),
                      );
                    if (
                      expanded !== null &&
                      !["milestone-status", "support-topics"].includes(record.kind)
                    ) {
                      if (path === "/use-cases" && ["Show all", "Show less"].includes(row.label)) {
                        await expect(
                          page.getByRole("button", {
                            name: expanded === "true" ? "Show all" : "Show less",
                            exact: true,
                          }),
                        ).toHaveAttribute("aria-expanded", String(expanded !== "true"));
                      } else
                        await expect
                          .poll(() => control.getAttribute("aria-expanded"))
                          .toBe(String(expanded !== "true"));
                    }
                    if (pressed === "false")
                      await expect.poll(() => control.getAttribute("aria-pressed")).toBe("true");
                    if (selected === "false" && (await el.count()))
                      await expect(el).toHaveAttribute("aria-selected", "true");
                    if (
                      path === "/features/library" &&
                      (row.label === "Grid view" || row.label === "List view")
                    ) {
                      await expect(page.locator(".library-items")).toHaveClass(
                        new RegExp("is-" + row.label.split(" ")[0].toLowerCase()),
                      );
                    }
                    if (invalid) {
                      const field = await control.evaluateHandle((e) =>
                        e.form.querySelector(":invalid"),
                      );
                      expect(
                        await field.evaluate((e) => !e.validity.valid && !!e.validationMessage),
                      ).toBe(true);
                      await expect
                        .poll(() => field.evaluate((e) => e === document.activeElement))
                        .toBe(true);
                      record.validation = true;
                    } else if (
                      path === "/overview" &&
                      ["Apply draft", "Discard changes"].includes(row.label)
                    ) {
                      const footer = el.locator("xpath=ancestor::footer[1]");
                      await expect(footer.getByRole("status")).toHaveText(
                        row.label === "Apply draft"
                          ? "Draft applied in this tab."
                          : "Unapplied changes discarded.",
                      );
                      await expect(el).toBeDisabled();
                    } else if (simulationReset) {
                      await expect(
                        page.locator('[data-overview-demo="simulation"] output'),
                      ).toHaveText("y = 7");
                    } else if (moving) {
                      await expect
                        .poll(async () =>
                          Math.sign((await rail.evaluate((e) => e.scrollLeft)) - left),
                        )
                        .toBe(row.label === "Next articles" ? 1 : -1);
                    } else if (
                      !refresh &&
                      record.kind === "control" &&
                      row.type !== "radio" &&
                      row.kind !== "radio" &&
                      pressed !== "true" &&
                      selected !== "true" &&
                      open === null &&
                      expanded === null
                    ) {
                      await expect.poll(() => signature(page), { timeout: 1800 }).not.toBe(before);
                    }
                    await discover([...step.chain, action]);
                    if (open !== null) {
                      await el.press("Enter");
                      await expect.poll(() => el.evaluate((e) => e.parentElement.open)).toBe(open);
                    }
                    if (record.kind === "field") {
                      await el.fill("");
                      await discover([...step.chain, action, { ...action, clear: true }]);
                    }
                    await expect
                      .poll(() =>
                        page.evaluate(
                          () =>
                            document.documentElement.scrollWidth -
                            document.documentElement.clientWidth,
                        ),
                      )
                      .toBeLessThanOrEqual(1);
                  }
                }
                record.completed = true;
              } catch (err) {
                issue(step.key, err.message);
              } finally {
                for (const popup of ctx.pages()) if (popup !== page) await popup.close();
                if (count % 10 === 0) save();
              }
            }
            data.inputs = [...inputEvents];
            expect(data.inputs).toContain(input === "touch" ? "touchstart" : "mousedown");
            expect(data.inputs).toContain("pointer-" + input);
            expect(data.inputs).toContain("keydown");
            data.discovered = keys.size;
            data.actionIds = digest([...keys].sort().join("\n"));
            // A disappearing group must not silently reduce the action count.
            const footerLinks = PUBLIC_WEBSITE_FOOTER.flatMap((group) =>
              group.links.map((link) => link.to),
            );
            if (data.footer) {
              for (const method of methodsFor(config, input)) {
                const visited = data.actions
                  .filter(
                    (a) => a.method === method && a.footer && a.kind === "link" && a.completed,
                  )
                  .map((a) => a.href);
                expect(visited.sort()).toEqual([...footerLinks].sort());
              }
            }
            verifyPaths(data, config, route, input);
            data.done =
              data.actions.length === keys.size + directoryCount &&
              keys.size > 0 &&
              data.actions.every((r) => r.completed);
            expect(data.issues).toEqual([]);
            expect(data.done).toBe(true);
          } finally {
            save();
            await ctx.close();
          }
        },
      );
    }
  }

plan("Independent destination register", async ({ browser, browserName }) => {
  test.setTimeout(1800000);
  expect(destinationList.length).toBeGreaterThanOrEqual(161);
  const results = [],
    failures = [];

  const save = () =>
    writeFileSync(
      dir + "/destinations.json",
      JSON.stringify({ sha, browserName, config, unlinked, results, failures }),
    );
  for (const theme of themes) {
    const ctx = await publicContext(browser, browserName, theme);
    // Bound accumulated history during the long register sweep. Retain failures
    // from every tab, including a crash on the last navigation in a group.
    let page;
    try {
      for (const [index, path] of destinationList.entries()) {
        if (!page || index % 16 === 0) {
          await page?.close();
          const tab = await ctx.newPage();
          tab.on("pageerror", (error) =>
            failures.push([tab.url(), theme, error.message.slice(0, 420)]),
          );
          tab.on("crash", () => failures.push([tab.url(), theme, "Destination tab crashed"]));
          page = tab;
        }
        const entry = { path, theme };
        results.push(entry);
        try {
          const u = new URL(path, origin);
          expect(u.origin).toBe(origin);
          if (manualPath(path)) {
            entry.manual = true;
            continue;
          }
          const response = await page.goto(u.href, {
            waitUntil: "domcontentloaded",
            timeout: 20000,
          });
          entry.http = response?.status();
          expect(response?.ok()).toBe(true);
          await ready(page, theme);
          if (u.pathname === "/" || u.pathname === "/images")
            await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
          if (u.pathname === "/images") await expect(page).toHaveURL(origin + "/");
          await verifyEnvironment(page, theme);
          entry.final = page.url();
          expect(new URL(entry.final).origin).toBe(origin);
          if (u.hash)
            await expect
              .poll(() => page.evaluate((h) => !!document.getElementById(h.slice(1)), u.hash))
              .toBe(true);
          if (entry.final !== u.href) entry.redirectReview = true;
        } catch (err) {
          failures.push([path, theme, err.message.slice(0, 420)]);
          await page.close();
          page = undefined;
        }
        save();
      }
    } finally {
      save();
      await ctx.close();
    }
  }
  expect(results.length).toBe(2 * destinationList.length);
  expect(failures).toEqual([]);
});

// Exercise submit, refusal, retry, acknowledgement, reset and ambiguous delivery
// against a browser-local endpoint. Nothing is sent to a live mailbox.
for (const theme of themes)
  for (const method of [...pointers, "keyboard"]) {
    plan("Support request fixture " + theme + " " + method, async ({ browser, browserName }) => {
      const ctx = await publicContext(
        browser,
        browserName,
        theme,
        method === "keyboard" ? primary : method,
      );
      try {
        const page = await ctx.newPage();
        const calls = [];
        let release;
        const pending = new Promise((resolve) => {
          release = resolve;
        });
        await page.route(origin + "/api/public/help-submit", async (route) => {
          const req = route.request();
          calls.push({ method: req.method(), ...req.postDataJSON() });
          if (calls.length === 1) await pending;
          const status = [400, 429, 200, 503][calls.length - 1] ?? 500;
          await route.fulfill({ status, json: { success: status === 200 } });
        });
        await page.goto("/help", { waitUntil: "domcontentloaded", timeout: 30000 });
        await ready(page, theme);
        await verifyEnvironment(page, theme);
        const email = page.locator("#support-email"),
          message = page.locator("#support-message");
        const send = page.locator('#support-form button[type="submit"]');
        await email.fill("bad");
        await choose(send, method);
        await expect(email).toBeFocused();
        await expect(page.locator("#support-email-error")).toBeVisible();
        await email.fill("qa@example.invalid");
        await choose(send, method);
        await expect(message).toBeFocused();
        expect(calls).toEqual([]);
        const content = "Local browser test of the support form.";
        await message.fill(content);
        for (const expected of ["Support did not accept", "Too many support requests"]) {
          await choose(send, method);
          if (expected === "Support did not accept") {
            try {
              await expect.poll(() => calls.length).toBe(1);
              await expect(send).toBeDisabled();
              await email.press("Enter");
              expect(calls).toHaveLength(1);
            } finally {
              release();
            }
          }
          await expect(page.locator('#support-form [role="alert"]')).toContainText(expected);
          await expect(message).toHaveValue(content);
        }
        await choose(send, method);
        await expect(page.locator('#support-form [role="status"]')).toContainText(
          "Request accepted",
        );
        await choose(page.getByRole("button", { name: "Send another message" }), method);
        await expect(message).toHaveValue("");
        await message.fill(content);
        await choose(send, method);
        await expect(page.locator('#support-form [role="alert"]')).toContainText(
          "no automatic retry",
        );
        await expect(send).toBeDisabled();
        await expect(message).toHaveValue(content);
        expect(calls).toHaveLength(4);
        for (const call of calls)
          expect(call).toMatchObject({
            method: "POST",
            email: "qa@example.invalid",
            message: content,
            variant: "help",
          });
      } finally {
        await ctx.close();
      }
    });
  }

// Test every supported fixture tier at the public-to-account handoff. The
// ordinary signed-out control traversal and the direct and resumed session
// paths below use separate browser storage. No model or billing service runs.
for (const theme of themes)
  for (const tier of tiers)
    for (const resume of [false, true])
      for (const method of [...pointers, "keyboard"]) {
        plan(
          "Account fixture " + [theme, tier, resume ? "resume" : "direct", method].join(" "),
          async ({ browser, browserName }) => {
            const context = await publicContext(
              browser,
              browserName,
              theme,
              pointers.includes(method) ? method : primary,
            );
            try {
              const page = await context.newPage();
              const requests = [];
              const signIn = async () => {
                await installAuthenticatedFixture(page, { tier, preserveStorageOnReload: true });
                await page.addInitScript(
                  (value) => localStorage.setItem("kova-theme-mode", value),
                  theme,
                );
              };
              if (!resume) await signIn();
              await page.route("**/api/chat", async (route) => {
                requests.push(route.request().postDataJSON());
                await route.fulfill({
                  status: 200,
                  contentType: "text/event-stream",
                  body: 'data: {"choices":[{"delta":{"content":"Thinking launch fixture response"}}]}\n\ndata: [DONE]\n\n',
                });
              });
              await page.route("**/api/title", (route) =>
                route.fulfill({ json: { title: "Thinking launch" } }),
              );
              await page.goto("/features/reasoning", {
                waitUntil: "domcontentloaded",
                timeout: 30000,
              });
              await ready(page, theme);
              await verifyEnvironment(page, theme);
              const prompt = "Compare two ways to plan this project.";
              const composer = page.locator(".public-thinking .public-try-composer textarea");
              const send = page.getByRole("button", { name: "Send prompt to KovaGPT" });
              await composer.fill("   ");
              await expect(send).toBeDisabled();
              await composer.fill(prompt);
              await composer.press("ControlOrMeta+End");
              await composer.press("Shift+Enter");
              await expect(composer).toHaveValue(prompt + "\n");
              expect(requests).toHaveLength(0);
              await composer.fill(prompt);
              await expect(send).toBeEnabled();
              if (method === "keyboard" && resume) await composer.press("Enter");
              else await choose(send, method);
              if (resume) {
                // Firefox commits the URL before the login document is ready for
                // viewport and media restoration. Wait for that document explicitly.
                await page.waitForURL((url) => url.origin === origin && url.pathname === "/login", {
                  timeout: 30000,
                  waitUntil: "domcontentloaded",
                });
                expect(requests).toHaveLength(0);
                const path = new URL(page.url()).searchParams.get("return_to");
                expect(path).toMatch(/^\/features\/reasoning\?public_launch=[0-9a-f-]+$/);
                // Wait for the signed-out page before installing the next-document
                // account fixture. Let PublicLogin follow return_to itself.
                await ready(page, theme);
                await expect(page.locator("#public-sign-in-email")).toBeVisible({ timeout: 30000 });
                expect(new URL(page.url()).pathname).toBe("/login");
                await signIn();
                const [handoff] = await Promise.all([
                  page.waitForRequest(
                    (r) =>
                      r.isNavigationRequest() &&
                      r.frame() === page.mainFrame() &&
                      r.url() === new URL(path, origin).href,
                    { timeout: 30000 },
                  ),
                  page.evaluate(() => window.location.reload()),
                ]);
                expect(handoff.method()).toBe("GET");
                await page.waitForURL((url) => url.origin === origin && url.pathname !== "/login", {
                  timeout: 30000,
                  waitUntil: "domcontentloaded",
                });
                await ready(page, theme);
              }
              await expect.poll(() => requests.length, { timeout: 30000 }).toBe(1);
              expect(requests[0].mode).toBe("thinking");
              if (tier === "free") expect(requests[0].hostedModel).toBe("kova-argon-4.6");
              expect(JSON.stringify(requests[0])).toContain(prompt);
              await expect(
                page.getByText("Thinking launch fixture response", { exact: true }),
              ).toBeVisible();
              await reloadDocument(page, browserName, 30000);
              await ready(page, theme);
              expect(requests).toHaveLength(1);
              expect(
                await page.evaluate(() =>
                  sessionStorage.getItem("kova-public-thinking-auth:v2:guest"),
                ),
              ).toBe(null);
            } finally {
              await context.close();
            }
          },
        );
      }

for (const shard of controlShards(pages, fixtures))
  for (const { title, run } of shard) test(title, run);
