// The GitHub job always uses Apple's safaridriver. Use a single native
// session and same-origin frames so even the phone width is exact.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { startFixture, media } from "./fixture.ts";

async function safari() {
  const { Builder, Key } = createRequire(
    process.env.RUNNER_TEMP + "/safari/package.json",
  )("selenium-webdriver");
  const browser = await new Builder().forBrowser("safari").build();
  const caps = await browser.getCapabilities();
  assert.equal(caps.get("browserName").toLowerCase(), "safari");
  console.log("Native Safari", caps.get("browserVersion"));
  const execute = (fn, arg = null) =>
    browser.executeScript("return (" + fn.toString() + ")(arguments[0]);", arg);
  return {
    load: (url) => browser.get(url),
    execute,
    top: () => browser.switchTo().defaultContent(),
    frame: async () =>
      browser
        .switchTo()
        .frame(await execute(() => document.querySelector("iframe"))),
    click: (el) => el.click(),
    type: (el, value) => el.sendKeys(value),
    key: async (name) =>
      (await browser.switchTo().activeElement()).sendKeys(Key[name]),
    quit: () => browser.quit(),
  };
}

const site = await startFixture();
const b = await safari();
const js = b.execute;
async function until(desc, fn, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(120);
  }
  throw Error("Timed out waiting for " + desc);
}
const check = (desc, fn, arg) => until(desc, () => js(fn, arg));
const selector = ({ css, name, i }) =>
  Array.from(document.querySelectorAll(css)).filter(
    (el) =>
      el.getClientRects().length &&
      getComputedStyle(el).visibility !== "hidden" &&
      (!name ||
        el.getAttribute("aria-label") === name ||
        el.innerText?.trim() === name),
  )[i] || null;
async function element(css, name = "", i = 0) {
  return check(css + " " + name + " " + i, selector, { css, name, i });
}
async function click(css, name = "", i = 0) {
  const target = await element(css, name, i);
  await js(
    (el) =>
      el.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: "instant",
      }),
    target,
  );
  // Responsive headers and the signed-in shell can finish mounting
  // between finding a target and the first WebDriver click.
  try {
    await b.click(target);
  } catch (e) {
    if (
      !/stale element|not attached|no longer attached|StaleElementReference/i.test(
        e.name + " " + e.message,
      )
    )
      throw e;
    await b.click(await element(css, name, i));
  }
}
const button = (name) => click("button", name);
const input = ".kova-support-search";
const type = async (css, value) => b.type(await element(css), value);

async function visit(path, options = {}) {
  site.configure({ theme, signedIn: true, ...options });
  await b.top();
  await js(
    ({ width, height, path }) => {
      const frame = document.createElement("iframe");
      frame.width = width;
      frame.height = height;
      frame.style = "border:none;display:block";
      frame.src = path;
      document.body.replaceChildren(frame);
    },
    { width, height, path },
  );
  const expected = ["/images", "/imagine"].includes(path.split("?")[0])
    ? "/"
    : path;
  await check(
    "hydrated " + expected + " " + width + " " + theme,
    ({ expected, width, height, theme }) => {
      const w = document.querySelector("iframe").contentWindow;
      const root = w.document.documentElement;
      return (
        w.location.pathname === expected &&
        w.innerWidth === width &&
        w.innerHeight === height &&
        root?.dataset.kovaHydration === "ready" &&
        root.classList.contains("dark") === (theme === "dark")
      );
    },
    { expected, width, height, theme },
  );
  await b.frame();
  assert.equal(
    await js(() => document.querySelectorAll('a[href="/images"]').length),
    0,
  );
}
async function focus(value) {
  await check(
    "visible and focused search " + value,
    (value) => {
      const el = document.querySelector(".kova-support-search");
      const r = el.getBoundingClientRect(),
        c = getComputedStyle(el),
        p = getComputedStyle(el.parentElement);
      return (
        document.activeElement === el &&
        el.value === value &&
        r.top >= 0 &&
        r.bottom <= innerHeight &&
        r.left > 4 &&
        r.right < innerWidth - 4 &&
        r.height > 0 &&
        r.width > 0 &&
        p.outlineStyle === "solid" &&
        p.outlineWidth === "2px" &&
        p.opacity === "1" &&
        c.opacity === "1" &&
        [c.color, c.caretColor, p.outlineColor].every(
          (v) => v !== "rgba(0, 0, 0, 0)" && v !== p.backgroundColor,
        ) &&
        document.documentElement.scrollWidth <= innerWidth + 1
      );
    },
    value,
  );
}
async function support() {
  console.log("Support focus, typing, FAQ, clear, topics, search recovery");
  await visit("/contact-support");
  await click(input);
  await focus("");
  await type(input, "billing");
  await focus("billing");
  const faq = ".kova-support-answer summary";
  await click(faq);
  await element(".kova-support-answer[open]");
  await click(faq);
  await check(
    "closed answer",
    () => !document.querySelector(".kova-support-answer[open]"),
  );
  await button("Clear search");
  await focus("");
  await type(input, "the");
  await focus("the");
  await check(
    "first 12 results",
    () => document.querySelectorAll(".kova-support-answer").length === 12,
  );
  await button("Show more answers");
  await check(
    "additional results",
    () => document.querySelectorAll(".kova-support-answer").length > 12,
  );
  await button("All topics");
  await focus("");
  await type(input, "zzznomatch843");
  await focus("zzznomatch843");
  await check("empty results", () =>
    document.body.innerText.includes("No matching answers"),
  );
  await button("Browse all topics");
  await focus("");
  await check(
    "nine topics",
    () => document.querySelectorAll(".kova-support-topic").length === 9,
  );
  for (let i = 0; i < 9; i++) {
    await click(".kova-support-topic", "", i);
    await element(faq);
    await button("All topics");
    await focus("");
  }
  const popular = ".kova-support-popular button";
  if (width >= 768) {
    for (let i = 0; i < 3; i++) {
      const name = await js(
        (e) => e.innerText.trim(),
        await element(popular, "", i),
      );
      await click(popular, "", i);
      await focus(name);
      await element(".kova-support-answer[open]");
      await button("Clear search");
      await focus("");
    }
  } else assert.equal(await js(selector, { css: popular, i: 0 }), null);
  await type(input, "Login");
  await focus("Login");
  const clear = await element("button", "Clear search");
  // Safari's default tab order follows the macOS accessibility setting.
  // Exercise keyboard activation with focus explicitly on the clear button.
  await js((el) => el.focus(), clear);
  await check(
    "keyboard focus within search",
    (el) =>
      document.activeElement === el &&
      getComputedStyle(document.querySelector(".kova-support-search-field"))
        .outlineWidth === "2px",
    clear,
  );
  await b.key("ENTER");
  await focus("");
  await click("main h1");
  await check(
    "blur",
    () =>
      getComputedStyle(document.querySelector(".kova-support-search-field"))
        .outlineStyle !== "solid",
  );
  await click(input);
  await focus("");
  console.log("Delayed sign-in and refocus");
  await visit("/contact-support", { delayLogin: true });
  await until("account lookup", () => site.session.requested);
  await click(input);
  await type(input, "image");
  await focus("image");
  await element(faq);
  site.session.release();
  await until("account resolved", () => site.session.history);
  await focus("image");
  await type(input, "s");
  await focus("images");
  await visit("/contact-support");
  await check(
    "clean reload",
    () => document.querySelector(".kova-support-search").value === "",
  );
}
let width, height, theme;
async function navigation() {
  console.log("Bookmarked URL, responsive sidebar and command palette");
  await visit("/images?old=bookmark#history");
  await check(
    "ready sidebar",
    () =>
      document.querySelector('.kova-assistant[data-sidebar-ready="true"]') &&
      !document.querySelector(".kova-auth-authority-loading[open]") &&
      !!document.querySelector("#kova-primary-navigation[data-state]"),
  );
  if (
    await js(
      () =>
        document.querySelector("#kova-primary-navigation").dataset.state ===
        "closed",
    )
  ) {
    await click(
      'button[aria-label="Open menu"],button[aria-label="Open sidebar"],button[aria-label="Expand sidebar"],button[aria-label="Toggle sidebar"]',
    );
  }
  await element('#kova-primary-navigation[data-state="open"]');
  assert.equal(
    await js(() =>
      Array.from(document.querySelectorAll("#kova-primary-navigation *")).some(
        (el) =>
          el.textContent.trim() === "Images" ||
          el.getAttribute("aria-label") === "Images" ||
          el.getAttribute("href") === "/images",
      ),
    ),
    false,
  );
  if (width < 1024) {
    await click('#kova-primary-navigation button[aria-label="Close sidebar"]');
    await check(
      "closed drawer",
      () =>
        document.querySelector("#kova-primary-navigation").dataset.state ===
        "closed",
    );
  }
  // Test the app shortcuts without invoking macOS or Safari shortcuts.
  await js(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "k",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  const palette = '[aria-label="Search workspace, commands, and chats"]';
  await type(palette, "Generate image");
  await check(
    "command search",
    (css) => document.querySelector(css)?.value === "Generate image",
    palette,
  );
  assert.equal(
    await js(() =>
      Array.from(document.querySelectorAll('[role="option"]')).some((e) =>
        /Generate image|Open Images/.test(e.innerText),
      ),
    ),
    false,
  );
  await b.key("ESCAPE");
  await check(
    "palette closed",
    (css) => !document.querySelector(css)?.getClientRects().length,
    palette,
  );
  console.log("Chat composer image creation without generation");
  await button("Attach");
  await button("Create an image");
  const composer = 'textarea[aria-label="Message KovaGPT"]';
  await type(composer, "Paint a winter lake");
  await check(
    "image prompt in chat",
    (css) =>
      location.pathname === "/" &&
      document.querySelector(css)?.value === "Paint a winter lake",
    composer,
  );
  console.log("Summary, mixed Library results, Images and All");
  await visit("/summary", { populated: true });
  await check("summary rows", () =>
    ["No recent chats yet.", "No projects yet.", "No images yet."].every((v) =>
      document.body.innerText.includes(v),
    ),
  );
  assert.equal(
    await js(() => document.body.innerText.split("\n").includes("New image")),
    false,
  );
  const link =
    'section:has(button[aria-label="Hide Recent images"]) a[href="/library"]';
  await click(link, "Open Library");
  await check("library location", () => location.pathname === "/library");
  await until("all items request", () => site.filters.at(-1) === "all");
  const note = 'button[aria-label="Actions for Release notes"]',
    pic = 'button[aria-label="Actions for Winter lake"]';
  await element(note);
  await element(pic);
  await js(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "i",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await button("Images");
  await until("images request", () => site.filters.at(-1) === "images");
  await element(pic);
  await check("document excluded", (css) => !document.querySelector(css), note);
  assert.equal(
    await js(
      (el) => el.getAttribute("aria-pressed"),
      await element("button", "Images"),
    ),
    "true",
  );
  await button("All");
  await until("all request", () => site.filters.at(-1) === "all");
  await element(note);
  await element(pic);
  assert.equal(
    await js(
      (el) => el.getAttribute("aria-pressed"),
      await element("button", "All"),
    ),
    "true",
  );
  assert.equal(await js(() => location.pathname), "/library");
  assert.equal(
    await js(() => document.querySelectorAll('a[href="/images"]').length),
    0,
  );
  await visit("/library");
  for (const name of ["Images", "All"]) {
    await button(name);
    await check(
      "selected filter " + name,
      (el) => el.getAttribute("aria-pressed") === "true",
      await element("button", name),
    );
  }
}
async function links() {
  console.log("Signed-out redirects and image handoffs");
  const guest = { signedIn: false };
  async function chat() {
    await check("chat destination", () => location.pathname === "/");
    await element("button", "Continue with email");
  }
  for (const path of ["/imagine", "/images"]) {
    await visit(path, guest);
    await chat();
  }
  for (let i = 0; i < 3; i++) {
    await visit("/features/images", guest);
    await click('main a[href="/"]', "", i);
    await chat();
  }
  await visit("/getting-started", guest);
  await click("#prompts button", "Images");
  await click('#prompts h3 a[href="/"]');
  await chat();
  let count = 0;
  for (const path of [
    "/ai-image-generator",
    "/academy/image-generation",
    ...media,
  ]) {
    await visit(path, guest);
    assert.equal(
      await js(() =>
        /the current images page/i.test(
          document.querySelector("main").innerText,
        ),
      ),
      false,
    );
    await click('a[href="/"]', "Open chat");
    await chat();
    count++;
    if (count % 12 === 0) console.log("Image and media links to chat", count);
  }
  assert.equal(count, 48);
}
try {
  await b.load(site.home + "/__host");
  assert.equal(media.length, 46);
  for ([width, height] of [
    [390, 844],
    [820, 1180],
    [1440, 900],
  ]) {
    for (theme of ["light", "dark"]) {
      console.log("Testing", width, height, theme);
      await support();
      await navigation();
      await links();
      console.log("Passed", width, height, theme);
    }
  }
} catch (error) {
  console.error(error);
  try {
    console.error(
      await js(() => [
        location.pathname,
        document.body.innerText.slice(0, 450),
        document.activeElement?.outerHTML.slice(0, 150),
      ]),
    );
  } catch {}
  process.exitCode = 1;
} finally {
  site.close();
  await b.quit();
}
