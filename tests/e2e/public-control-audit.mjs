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
const destinationList = [
  ...new Set(
    [
      ...readFileSync("docs/public-destination-review.md", "utf8").matchAll(
        /^- \[ \] .(\/[^' \x60]+)\x60/gm,
      ),
    ].map((m) => m[1]),
  ),
];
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
      if (!e.getClientRects().length || style.visibility === "hidden" || e.closest("[inert]"))
        continue;
      const tag = e.localName;
      const kind = e.getAttribute("role") || tag;
      const label = (
        e.getAttribute("aria-label") ||
        e.getAttribute("title") ||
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
      const scope = e.closest("header,footer,main,dialog,nav,[role=dialog],[role=menu]")?.localName;
      const group = e
        .closest("[role=group],[role=tablist],fieldset,section")
        ?.getAttribute("aria-label");
      const base = JSON.stringify([scope, group, kind, label, href, e.type]);
      const nth = (counts.get(base) || 0) + 1;
      counts.set(base, nth);
      const key = base + ":" + nth;
      rows.push({
        key,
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
            ? Array.from(e.options, (o, i) =>
                o.disabled || o.closest("optgroup:disabled") ? null : i,
              ).filter((i) => i !== null)
            : null,
        keyboard: e.matches(".sr-only,[href='#main-content']"),
        tabIndex: e.tabIndex,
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
    localStorage.setItem("kova-theme-mode", t);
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
for (const [i, route] of routes.entries()) {
  if (i % 10 !== shard) continue;
  for (const theme of ["light", "dark"]) {
    test(
      "Controls " + (i + 1) + " " + route + " " + theme,
      async ({ browser, browserName }, info) => {
        test.setTimeout(1200000);
        const ctx = await publicContext(browser, browserName, theme);
        const page = await ctx.newPage();
        page.setDefaultTimeout(4500);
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
            if (row.disabled) {
              if (!data.disabled.includes(row.key)) data.disabled.push(row.key);
              continue;
            }
            const values =
              row.options || (row.type === "range" ? ["Home", "End", "ArrowLeft"] : [null]);
            for (const value of values) {
              const id = JSON.stringify([row.key, value]);
              if (keys.has(id)) continue;
              keys.add(id);
              queue.push({ key: row.key, value, chain });
            }
          }
          return list;
        };
        const reset = async () => {
          const res = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 30000 });
          expect(res?.ok()).toBe(true);
          await ready(page);
          await expect(page.locator("main").first()).toBeVisible({ timeout: 15000 });
          if (path === "/")
            await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
          await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
          if (i === 12) {
            const panel = page.locator("details.pricing-detailed-comparison");
            await panel.locator("summary").click();
            await expect(panel.locator(".pricing-detail-feature").first()).toBeVisible();
          }
        };
        const locate = async (key) => {
          const row = (await inventory(page)).find((r) => r.key === key && !r.disabled);
          if (!row) throw Error("Control missing on replay " + key);
          return { row, el: page.locator(selector).nth(row.index) };
        };
        const activate = async (step, record) => {
          const { el, row } = await locate(step.key);
          const href = row.href === null ? null : new URL(row.href, page.url());
          if (record) {
            if (row.tabIndex >= 0) {
              await el.focus();
              await expect(el).toBeFocused({ timeout: 1500 });
              record.focus = true;
            }
            if (!touch && !row.keyboard) {
              await el.hover();
              record.hover = true;
            }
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
            await el.selectOption({ index: step.value });
            expect(await el.evaluate((e) => e.selectedIndex)).toBe(step.value);
            return "selection";
          }
          if (row.type === "range") {
            await el.press(step.value);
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
            if (!["https:", "mailto:", "tel:", "http:"].includes(href.protocol))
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
            if (row.keyboard) await el.press("Enter");
            else if (touch) await el.tap();
            else await el.click();
            await expect(el).toHaveAttribute("data-audit-click", "yes");
            if (record) {
              record.destination = href.href;
              record.manual = true;
            }
            return "handoff-only";
          }
          if (row.keyboard) await el.press("Enter");
          else if (touch) await el.tap();
          else await el.click();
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
        page.on("pageerror", (err) => issue("page", err.message));
        try {
          await reset();
          await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
          await ready(page);
          await expect.poll(() => new URL(page.url()).pathname).toBe(path);
          if (i === 12) await reset();
          const initial = await discover([]);
          expect(initial.length).toBeGreaterThan(0);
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
          for (const step of queue) {
            const record = { key: step.key, value: step.value, via: step.chain.map((x) => x.key) };
            data.actions.push(record);
            try {
              await replay(step.chain);
              const { el, row } = await locate(step.key);
              const before = await signature(page);
              const expanded = await el.getAttribute("aria-expanded");
              const pressed = await el.getAttribute("aria-pressed");
              const selected = await el.getAttribute("aria-selected");
              const open =
                row.tag === "summary" ? await el.evaluate((e) => e.parentElement.open) : null;
              const action = { key: step.key, value: step.value };
              record.kind = await activate(step, record);
              const dest = ctx.pages().find((p) => p !== page && !p.isClosed()) || page;
              if (record.kind === "link") {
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
                  if (
                    !["/auth", "/login"].includes(final.pathname) ||
                    !Array.from(final.searchParams.values()).some((v) =>
                      v.includes(target.pathname),
                    )
                  )
                    issue(step.key, "Unexpected destination " + final.href);
                }
                if (target.hash && final.pathname === target.pathname)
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
                  if (expanded !== null && (await el.count()))
                    await expect(el).toHaveAttribute("aria-expanded", String(expanded !== "true"));
                  if (pressed === "false" && (await el.count()))
                    await expect(el).toHaveAttribute("aria-pressed", "true");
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
                  if (
                    record.kind === "control" &&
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
              save();
            }
          }
          data.done =
            data.actions.length === keys.size &&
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

test("Independent destination register " + shard, async ({ browser, browserName }) => {
  test.setTimeout(900000);
  expect(destinationList.length).toBeGreaterThan(100);
  const results = [],
    failures = [];
  const ctx = await publicContext(browser, browserName, "light");
  const page = await ctx.newPage();
  const save = () =>
    writeFileSync(dir + "/destinations.json", JSON.stringify({ sha, results, failures }));
  try {
    for (const [index, path] of destinationList.entries()) {
      if (index % 10 !== shard) continue;
      const entry = { path };
      results.push(entry);
      try {
        const u = new URL(path, origin);
        expect(u.origin).toBe(origin);
        if (protectedPath.test(u.pathname) || path.includes("...")) {
          entry.manual = true;
          continue;
        }
        const response = await page.goto(u.href, { waitUntil: "domcontentloaded", timeout: 20000 });
        entry.http = response?.status();
        expect(response?.ok()).toBe(true);
        await ready(page);
        entry.final = page.url();
        expect(new URL(entry.final).origin).toBe(origin);
        if (u.hash)
          await expect
            .poll(() => page.evaluate((h) => !!document.getElementById(h.slice(1)), u.hash))
            .toBe(true);
        if (entry.final !== u.href) entry.redirectReview = true;
      } catch (err) {
        failures.push([path, err.message.slice(0, 420)]);
      }
      save();
    }
    expect(results.length).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  } finally {
    save();
    await ctx.close();
  }
});
