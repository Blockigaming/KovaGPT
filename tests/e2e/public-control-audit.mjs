import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const routes = [
  "/contact-support",
  "/help",
  "/status",
  "/privacy",
  "/terms",
  "/refund",
  "/legal",
  "/",
  "/about",
  "/overview",
  "/features",
  "/pricing",
  "/pricing#compare-plans",
  "/download",
  "/getting-started",
  "/use-cases",
  "/changelog",
  "/resources/faq",
  "/resources/supported-countries",
  "/resources/supported-languages",
  "/contact",
  "/academy",
  "/features/chat",
  "/modes",
  "/features/search",
  "/gpts",
  "/features/reasoning",
  "/features/images",
  "/features/files",
  "/features/projects",
  "/features/library",
  "/features/memory",
  "/features/personalization",
  "/features/security",
  "/features/mobile",
  "/connections/github",
  "/connections/google-drive",
  "/connections/gmail",
  "/connections/google-calendar",
  "/connections/notion",
  "/connections/linear",
  "/connections/microsoft-teams",
  "/connections/sharepoint",
  "/connections/outlook",
  "/connections/outlook-calendar",
  "/connections/onedrive",
  "/connections/slack",
  "/connections/android-health-connect",
  "/connections/apple-health",
  "/connections/etoro",
];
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
const shard = Number(process.env.PART);
const width = Number(process.env.WIDTH);
const touch = width < 1024;
const height = { 390: 844, 820: 1180, 1440: 900 }[width];
const sha = process.env.KOVA_BUILD_SHA;
const dir = "public-interactions";
mkdirSync(dir, { recursive: true });
const digest = (s) => createHash("sha256").update(s).digest("hex");
const reviewRows = readFileSync("docs/public-destination-review.md", "utf8")
  .split(/\r?\n/)
  .filter((line) => /^- \[[ xX]\]/.test(line));
const destinationList = [
  ...new Set(
    reviewRows.flatMap((line) => [...line.matchAll(/\x60(\/[^\s\x60]*)\x60/g)].map((m) => m[1])),
  ),
];
const unlinked = reviewRows.filter((line) => !/\x60\//.test(line));
if (!Number.isInteger(shard) || shard < 0 || shard > 9 || !height || !sha)
  throw Error("Missing audit configuration");
const protectedPath =
  /^\/(?:api|oauth|auth\/callback|logout|signout|sign-out|billing\/checkout)(?:\/|$)/i;
async function ready(page) {
  await expect(page.locator("html")).toHaveAttribute("data-kova-hydration", "ready", {
    timeout: 30000,
  });
  await expect(page.locator("body")).not.toHaveText("");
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
        chapter: e.matches('button[aria-controls="overview-product-gallery"]'),
        output: e.matches(".kova-response-output-content"),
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
        keyboard: e.matches(".sr-only,[href='#main-content']"),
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
async function publicContext(browser, browserName, theme) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width, height },
    hasTouch: touch,
    ...(browserName === "firefox" ? {} : { isMobile: touch }),
    colorScheme: theme,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  await context.addInitScript((t) => {
    if (location.origin === "http://127.0.0.1:4189") localStorage.setItem("kova-theme-mode", t);
  }, theme);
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
async function auditDirectory(page, path, data, save) {
  const help = path === "/help";
  const rows = page.locator(help ? ".kova-help-faq-toggle" : ".country-option");
  await expect(rows.first()).toBeVisible();
  if (help) {
    const more = page.getByRole("button", { name: "Show more answers", exact: true });
    const total = Number(
      (await page.locator(".kova-help-answers-header span").last().innerText()).replace(/\D/g, ""),
    );
    expect(total).toBeGreaterThan(0);
    while ((await rows.count()) < total) {
      const count = await rows.count();
      if (touch) await more.tap();
      else await more.click();
      await expect.poll(() => rows.count()).toBeGreaterThan(count);
      data.actions.push({
        key: "Show more answers after " + count,
        kind: "pagination",
        completed: true,
      });
    }
    await expect(rows).toHaveCount(total);
    await expect(more).toBeHidden();
  }
  const labels = await rows.evaluateAll((nodes) => nodes.map((el) => el.innerText));
  expect(new Set(labels).size).toBe(labels.length);
  for (const method of ["pointer", "keyboard"]) {
    for (const [index, key] of labels.entries()) {
      const el = rows.nth(index);
      const record = { key, method, kind: help ? "answer" : "country" };
      data.actions.push(record);
      await el.focus();
      await expect(el).toBeFocused();
      if (!touch && method === "pointer") await el.hover();
      const press = () =>
        method === "keyboard" ? el.press("Enter") : touch ? el.tap() : el.click();
      await press();
      if (help) {
        const panel = page.locator('[id="' + (await el.getAttribute("aria-controls")) + '"]');
        await expect(el).toHaveAttribute("aria-expanded", "true");
        await expect(panel).toBeVisible();
        await expect(panel).not.toHaveText("");
        await press();
        await expect(el).toHaveAttribute("aria-expanded", "false");
        await expect(panel).toBeHidden();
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
async function auditGallery(page, data, save) {
  const chapters = page.locator(".public-gallery-chapters button");
  const next = page.getByRole("button", { name: "Next", exact: true });
  const previous = page.getByRole("button", { name: "Previous", exact: true });
  const cards = page.locator("#overview-product-gallery .public-product-card");
  await expect(chapters).toHaveCount(4);
  await expect(cards).toHaveCount(4);
  await expect(previous).toBeDisabled();
  for (const method of ["pointer", "keyboard"]) {
    const choose = async (button, index) => {
      const action = { key: await button.innerText(), method, kind: "gallery", chapter: index + 1 };
      data.actions.push(action);
      await button.focus();
      await expect(button).toBeFocused();
      if (method === "keyboard") await button.press("Enter");
      else if (touch) await button.tap();
      else {
        await button.hover();
        await button.click();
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
async function auditQuiz(page, data, save) {
  const quiz = page.locator('[data-overview-demo="research"]');
  const disclosure = page.locator('[data-product="research"] .overview-demo-disclosure > summary');
  const button = (name) => quiz.getByRole("button", { name, exact: true });
  for (const method of ["pointer", "keyboard"]) {
    const press = async (el, radio = false) => {
      await el.focus();
      await expect(el).toBeFocused();
      if (method === "keyboard") await el.press(radio ? "Space" : "Enter");
      else if (touch) await el.tap();
      else {
        await el.hover();
        await el.click();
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
    else if (touch) await trigger.tap();
    else await trigger.click();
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
    } else if (touch) await option.tap();
    else {
      await option.hover();
      await option.click();
    }
    await closed();
    await expect(trigger).toHaveText(label);
    checked.push(label);
  }
  if (record) record.topics = checked;
}

async function modelReader(page, hash, method) {
  const reader = page.locator(".models-reader");
  await expect(reader).toHaveAttribute("data-active-model", hash.slice(1));
  await expect(reader.locator("h1")).toBeVisible();
  const slider = reader.getByRole("slider", { name: "Response effort" });
  for (const label of ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"]) {
    const button = reader
      .locator(".models-effort-labels")
      .getByRole("button", { name: label, exact: true });
    if (method === "keyboard") await button.press("Enter");
    else if (touch) await button.tap();
    else await button.click();
    await expect(slider).toHaveAttribute("aria-valuetext", label);
    await expect(reader.locator(".models-config-content")).toHaveAttribute(
      "data-configuration",
      label,
    );
    await expect(reader.locator("[data-try-selection]")).toContainText(label);
  }
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "Ultra");
  const more = reader.locator("[data-model-article]");
  await expect(more).toHaveCount(6);
  for (let n = 0; n < 6; n++) {
    const other = more.nth(n);
    const id = await other.getAttribute("data-model-article");
    await expect(other).toHaveAttribute("href", "#" + id);
    if (method === "keyboard") await other.press("Enter");
    else if (touch) await other.tap();
    else await other.click();
    await expect(reader).toHaveAttribute("data-active-model", id);
    await page.goBack();
    await expect(reader).toHaveAttribute("data-active-model", hash.slice(1));
  }
  await reader.locator(".models-back").click();
  await expect(page.locator(".models-card")).toHaveCount(7);
}

for (const [i, route] of routes.entries()) {
  if (i % 10 !== shard) continue;
  for (const theme of ["light", "dark"]) {
    test("Controls " + (i + 1) + " " + route + " " + theme, async ({ browser, browserName }) => {
      test.setTimeout(2400000);
      const ctx = await publicContext(browser, browserName, theme);
      let page;
      const blocked = new Set();
      ctx.on("requestfailed", (request) => {
        const url = new URL(request.url());
        if (url.origin !== origin || !["GET", "HEAD"].includes(request.method()))
          blocked.add(request.method() + " " + url.origin + url.pathname);
      });
      const path = route.split("#")[0];
      const file = dir + "/" + (i + 1) + "-" + theme + ".json";
      const data = {
        sha,
        route,
        theme,
        width,
        browserName,
        actions: [],
        disabled: [],
        issues: [],
        keyboard: [],
        done: false,
      };
      const save = () => writeFileSync(file, JSON.stringify({ ...data, blocked: [...blocked] }));
      const issue = (key, reason) => {
        data.issues.push({ key, reason: String(reason).slice(0, 600) });
      };
      const queue = [],
        keys = new Set();
      const discover = async (chain) => {
        const list = await inventory(page);
        for (const row of list) {
          if (path === "/overview" && row.chapter) continue;
          if (row.directoryRow && (path === "/help" || path === "/resources/supported-countries"))
            continue;
          if (row.disabled) {
            if (!data.disabled.includes(row.key)) data.disabled.push(row.key);
            continue;
          }
          const values =
            row.options || (row.type === "range" ? ["Home", "End", "ArrowLeft"] : [null]);
          const keyAction =
            row.tabIndex >= 0 &&
            !row.keyboard &&
            (row.href !== null ||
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
              ["submit", "button", "checkbox", "radio"].includes(row.type));
          const methods =
            row.type === "range"
              ? ["keyboard"]
              : keyAction
                ? ["pointer", "keyboard"]
                : [row.keyboard ? "keyboard" : "pointer"];
          for (const value of values)
            for (const method of methods) {
              const id = JSON.stringify([row.key, value, row.state, method]);
              if (keys.has(id)) continue;
              keys.add(id);
              queue.push({ key: row.key, value, chain, state: row.state, method });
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
        await ready(page);
        await expect(page.locator("main").first()).toBeVisible({ timeout: 15000 });
        if (path === "/")
          await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
        await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
        if (path === "/academy") {
          await expect(page.getByRole("button", { name: "Next articles" })).toBeEnabled();
          await expect(page.getByRole("button", { name: "Previous articles" })).toBeDisabled();
        }
        if (path === "/status")
          await expect(page.locator(".kova-status-summary")).toHaveAttribute(
            "data-state",
            /^(responding|unverified)$/,
          );
        if (i === 12) {
          const panel = page.locator("details.pricing-detailed-comparison");
          await panel.locator("summary").click();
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
        if (step.hoverOnly) {
          await el.hover();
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
          }
          if (!touch && step.method !== "keyboard") {
            await el.hover();
            record.hover = true;
            await discover([...step.chain, { key: step.key, hoverOnly: true }]);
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
              : touch
                ? target.tap()
                : target.click();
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
          await el.selectOption({ value: step.value });
          await expect(el).toHaveValue(step.value);
          return "selection";
        }
        if (row.type === "range") {
          const [min, max, now, unit] = await el.evaluate((e) => [
            +e.min,
            +e.max,
            e.valueAsNumber,
            +e.step || 1,
          ]);
          await el.press(step.value);
          await expect(el).toHaveValue(
            String({ Home: min, End: max, ArrowLeft: Math.max(min, now - unit) }[step.value]),
          );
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
          await el.fill(value);
          if (row.tag === "textarea" || row.tag === "input") await expect(el).toHaveValue(value);
          return "field";
        }
        if (
          href &&
          (href.origin !== origin ||
            protectedPath.test(href.pathname) ||
            (await el.evaluate((e) => e.hasAttribute("download"))))
        ) {
          const native =
            path === "/download" &&
            row.label === "Open installed native app" &&
            row.href === "kovagpt://open";
          if (!native && !["https:", "mailto:", "tel:", "http:"].includes(href.protocol))
            throw Error("Unsupported URL " + href.protocol);
          await el.evaluate((e) =>
            e.addEventListener(
              "click",
              (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                e.dataset.auditClick = "yes";
              },
              { once: true, capture: true },
            ),
          );
          if (row.keyboard || step.method === "keyboard")
            await el.press(
              ["checkbox", "switch", "radio"].includes(row.kind) ||
                ["checkbox", "radio"].includes(row.type)
                ? "Space"
                : "Enter",
            );
          else if (touch) await el.tap();
          else await el.click();
          await expect(el).toHaveAttribute("data-audit-click", "yes");
          if (record) {
            record.destination = href.href;
            record.manual = true;
          }
          return "handoff-only";
        }
        if (row.keyboard || step.method === "keyboard")
          await el.press(
            ["checkbox", "switch", "radio"].includes(row.kind) ||
              ["checkbox", "radio"].includes(row.type)
              ? "Space"
              : "Enter",
          );
        else if (touch) await el.tap();
        else await el.click();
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
              new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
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
        await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
        await ready(page);
        await expect.poll(() => new URL(page.url()).pathname).toBe(path);

        await reset();
        if (path === "/help" || path === "/resources/supported-countries") {
          await auditDirectory(page, path, data, save);
          await reset();
        }
        if (path === "/overview") {
          await auditGallery(page, data, save);
          await auditQuiz(page, data, save);
          await reset();
        }
        const directoryCount = data.actions.length;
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
        await reset();
        save();
        // Bound accumulated history and retained documents. Each independent
        // action still replays its full path, including Back and Forward.
        let count = 0;
        let readerVisited = false;
        for (const step of queue) {
          // Reusing a tab after repeated model history traversals can crash
          // WebKit on the next navigation. Keep every traversal in its own replay.
          if (readerVisited || (count && count % 20 === 0)) {
            readerVisited = false;
            await page.close();
            page = await freshPage();
          }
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
            expect(row.state).toEqual(step.state);
            // A portal or expanded list can move a control's ordinal. Keep the original
            // node for state checks so a new sibling cannot impersonate the toggle.
            const control = await el.elementHandle();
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
            } else record.kind = await activate(step, record);
            const dest = ctx.pages().find((p) => p !== page && !p.isClosed()) || page;
            if (login) {
              await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
              await ready(page);
              const next = new URL(page.url()).searchParams.get("return_to");
              if (path === "/") expect(next).toContain("plan=");
              else expect(next).toMatch(/^\/features\/reasoning\?public_launch=[0-9a-f-]+$/);
              record.destination = page.url();
            } else if (path === "/" && row.href === "#public-sign-in-email") {
              await expect(page.getByRole("textbox", { name: "Email address" })).toBeFocused();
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
              await ready(dest);
              const final = new URL(dest.url());
              record.destination = final.href;
              if (final.href !== target.href) {
                record.expected = target.href;
                if (target.pathname === "/settings/general") {
                  expect(final.pathname + final.search).toBe("/?settings=general");
                  await expect(dest.locator("[data-kova-account-entry]")).toBeVisible();
                  await expect(dest.locator('[data-settings-open="true"]')).toHaveCount(0);
                } else if (
                  !["/auth", "/login"].includes(final.pathname) ||
                  !Array.from(final.searchParams.values()).some((v) => v.includes(target.pathname))
                )
                  issue(step.key, "Unexpected destination " + final.href);
              }
              if (path === "/modes" && row.modelArticle) {
                expect(final.pathname).toBe(path);
                expect(target.hash).toBe("#" + row.modelArticle);
                readerVisited = dest === page;
                await modelReader(dest, target.hash, step.method);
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
                await expect.poll(() => new URL(page.url()).pathname).toBe(path);
                await page.goForward({ waitUntil: "domcontentloaded", timeout: 15000 });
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
                await ready(page);
                record.destination = page.url();
              } else {
                if (open !== null)
                  await expect.poll(() => el.evaluate((e) => e.parentElement.open)).toBe(!open);
                if (row.type === "checkbox" || row.type === "radio") {
                  await expect(el).toBeChecked({ checked: row.type === "radio" || !row.state[4] });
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
                  await expect(page.locator('[data-overview-demo="simulation"] output')).toHaveText(
                    "y = 7",
                  );
                } else if (moving) {
                  await expect
                    .poll(async () => Math.sign((await rail.evaluate((e) => e.scrollLeft)) - left))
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
                        document.documentElement.scrollWidth - document.documentElement.clientWidth,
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
            save();
          }
        }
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
    });
  }
}

test("Independent destination register " + shard, async ({ browser, browserName }) => {
  test.setTimeout(900000);
  expect(destinationList.length).toBeGreaterThanOrEqual(161);
  const results = [],
    failures = [];

  const save = () =>
    writeFileSync(
      dir + "/destinations.json",
      JSON.stringify({ sha, browserName, width, shard, unlinked, results, failures }),
    );
  for (const theme of ["light", "dark"]) {
    const ctx = await publicContext(browser, browserName, theme);
    const page = await ctx.newPage();
    page.on("pageerror", (error) =>
      failures.push([page.url(), theme, error.message.slice(0, 420)]),
    );
    try {
      for (const [index, path] of destinationList.entries()) {
        if (index % 10 !== shard) continue;
        const entry = { path, theme };
        results.push(entry);
        try {
          const u = new URL(path, origin);
          expect(u.origin).toBe(origin);
          if (protectedPath.test(u.pathname) || path.includes("...")) {
            entry.manual = true;
            continue;
          }
          const response = await page.goto(u.href, {
            waitUntil: "domcontentloaded",
            timeout: 20000,
          });
          entry.http = response?.status();
          expect(response?.ok()).toBe(true);
          await ready(page);
          if (u.pathname === "/")
            await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          entry.final = page.url();
          expect(new URL(entry.final).origin).toBe(origin);
          if (u.hash)
            await expect
              .poll(() => page.evaluate((h) => !!document.getElementById(h.slice(1)), u.hash))
              .toBe(true);
          if (entry.final !== u.href) entry.redirectReview = true;
        } catch (err) {
          failures.push([path, theme, err.message.slice(0, 420)]);
        }
        save();
      }
    } finally {
      save();
      await ctx.close();
    }
  }
  expect(results.length).toBe(2 * destinationList.filter((_, i) => i % 10 === shard).length);
  expect(failures).toEqual([]);
});
