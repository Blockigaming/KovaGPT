import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { waitForKovaHydration } from "../e2e/hydration";

// Every main page people use in the app, in every theme, contrast mode and
// signed-in state, on every screen and zoom level the config lists. Marketing
// and about pages are out of scope. Fixture runs use only synthetic account
// data; live runs read the deployed site signed out and change nothing.
const target = process.env.KOVA_MAIN_PAGES_TARGET ?? "fixture";
const live = target === "live";
// The synthetic review account, project and chat from tests/e2e fixtures. The
// fixtures read the local build, so live runs never import them; fixture runs
// check below that these ids still match.
const owner = "22222222-2222-4222-8222-222222222222";
const reviewProjectId = "33333333-3333-4333-8333-333333333333";
const chatA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const liveOrigin = new URL(process.env.KOVA_MAIN_PAGES_LIVE_URL ?? "https://kovagpt.com").origin;

type Theme = "dark" | "light" | "system-dark" | "system-light";
type Contrast = "standard" | "app-high" | "more" | "forced";
type State = "signed-in" | "signed-out";
type Surface = {
  name: string;
  path: string;
  states: State[];
  // Opens a state that has no address of its own.
  open?: (page: Page) => Promise<void>;
};

const SETTINGS_SECTIONS = [
  "profile",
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

export const SURFACES: Surface[] = [
  { name: "chat with history", path: "/", states: ["signed-in"] },
  // Chat needs an account: a signed-out visitor to any app page gets the
  // welcome page (AppAccountGate), which "library" and the rest cover.
  {
    name: "new chat",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      const newChat = page.getByRole("button", { name: "New chat", exact: true });
      // Phones keep New chat inside the navigation drawer.
      if (!(await newChat.first().isVisible())) await openNavigation(page);
      await newChat.first().click();
      await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeVisible();
    },
  },
  {
    name: "temporary chat",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      await page.getByRole("button", { name: "Start temporary chat", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeVisible();
    },
  },
  { name: "library", path: "/library", states: ["signed-in", "signed-out"] },
  { name: "projects", path: "/projects", states: ["signed-in", "signed-out"] },
  { name: "project", path: `/projects/${reviewProjectId}`, states: ["signed-in"] },
  {
    name: "project chat",
    path: `/projects/${reviewProjectId}/chat/${chatA}`,
    states: ["signed-in"],
  },
  { name: "scheduled tasks", path: "/scheduled-tasks", states: ["signed-in", "signed-out"] },
  { name: "connections", path: "/apps", states: ["signed-in", "signed-out"] },
  { name: "images", path: "/images", states: ["signed-in", "signed-out"] },
  { name: "files", path: "/files", states: ["signed-in", "signed-out"] },
  ...SETTINGS_SECTIONS.map((section): Surface => ({
    name: `settings ${section}`,
    path: `/settings/${section}`,
    states: ["signed-in"],
  })),
  { name: "log in", path: "/login", states: ["signed-out"] },
  { name: "sign up", path: "/signup", states: ["signed-out"] },
  { name: "reset password", path: "/reset-password", states: ["signed-out"] },
  {
    name: "missing shared chat",
    path: "/share/00000000-0000-4000-8000-000000000000",
    states: ["signed-out"],
  },
];

const THEMES: Theme[] = ["dark", "light", "system-dark", "system-light"];
// Live runs read production, so they keep to the two visible themes and the
// two contrast modes a signed-out visitor's browser can bring.
const CONTRASTS: Contrast[] = live
  ? ["standard", "forced"]
  : ["standard", "app-high", "more", "forced"];
const LIVE_THEMES: Theme[] = ["dark", "light"];

async function openNavigation(page: Page) {
  for (const name of ["Open navigation", "Open menu", "Expand sidebar"]) {
    const button = page.getByRole("button", { name, exact: true });
    if (await button.first().isVisible()) {
      await button.first().click();
      return true;
    }
  }
  return false;
}

// Pages show a short loading state after hydration. Wait for it to end, the
// way a person waits, and report a page that never finishes loading.
async function settle(page: Page): Promise<Finding[]> {
  const ready = () =>
    page.evaluate(() => {
      const shown = (node: Element) => {
        const box = node.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          !node.closest("[aria-hidden='true'], [inert], [hidden]")
        );
      };
      const loading = [
        ...document.querySelectorAll("[aria-busy='true'], [role=status], [role=dialog]"),
      ]
        .filter(shown)
        .map((node) => (node.textContent ?? "").trim().replace(/\s+/g, " "))
        .find((text) => /^(loading|checking)\b/i.test(text));
      const mains = [...document.querySelectorAll("main")].filter(shown).length;
      return { done: mains === 1 && !loading, loading: loading?.slice(0, 60) ?? "" };
    });
  const deadline = Date.now() + 15000;
  let state = await ready();
  while (!state.done && Date.now() < deadline) {
    await page.waitForTimeout(250);
    state = await ready();
  }
  // Let entrance transitions finish before colors are measured.
  await page.waitForTimeout(400);
  return state.loading ? [{ check: "loading", detail: `still "${state.loading}" after 15 s` }] : [];
}

// The shared chat page and the API it reads: /share/<token>, /api/chat-share/<token>.
const sharedChatApi = /\/(?:api\/chat-)?share\//;

function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (error) => {
    // WebKit reports this benign layout notification as a page error.
    if (/^ResizeObserver loop/.test(error.message)) return;
    problems.push(`page error: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Fixture services that are not connected answer 503 on purpose.
    if (!live && /Failed to load resource|status of 503/.test(text)) return;
    // Blocked third-party requests in fixture runs are the test's own doing.
    if (!live && /ERR_BLOCKED_BY_CLIENT|blockedbyclient|NS_ERROR/.test(text)) return;
    // Firefox words a blocked cross-origin call to the auth service as CORS.
    if (!live && /Cross-Origin Request Blocked.*\.supabase\.co\//.test(text)) return;
    // The browser logs the missing shared chat's own 404 (checked below).
    if (/status of 404/.test(text) && sharedChatApi.test(message.location().url)) return;
    // Long enough to keep the source file and line Firefox puts at the end.
    problems.push(`console error: ${text.slice(0, 1000)}`);
  });
  if (live)
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.origin !== liveOrigin) return;
      // A missing shared chat answering 404 is that page's correct state.
      if (
        response.status() >= 400 &&
        !(response.status() === 404 && sharedChatApi.test(url.pathname))
      )
        problems.push(`HTTP ${response.status()} for ${url.pathname}`);
    });
  return problems;
}

function systemScheme(theme: Theme) {
  return theme === "system-light" || theme === "light" ? "light" : "dark";
}

async function prepare(page: Page, state: State, theme: Theme, contrast: Contrast) {
  const mode = theme.startsWith("system") ? "system" : theme;
  await page.emulateMedia({
    colorScheme: systemScheme(theme),
    reducedMotion: "reduce",
    forcedColors: contrast === "forced" ? "active" : "none",
    contrast: contrast === "more" ? "more" : "no-preference",
  });
  if (!live) {
    const core = await import("../e2e/core-app-fixture");
    const app = await import("../e2e/actual-app-fixture");
    expect([app.owner, core.reviewProject.id, app.chatA]).toEqual([owner, reviewProjectId, chatA]);
    const base = mode === "light" ? "light" : "dark";
    if (state === "signed-in") await core.coreFixture(page, base, "plus");
    else await app.fixture(page, base, false);
  }
  await page.addInitScript(
    ({ mode, contrast, owner }) => {
      localStorage.setItem("kova-theme-mode", mode);
      // Only signed-in tests use the app's own high contrast (see the matrix below).
      if (contrast === "app-high") {
        const key = `nova-gpt-settings-v1:${owner}`;
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        localStorage.setItem(key, JSON.stringify({ ...saved, contrast: "high", mode }));
      }
    },
    { mode, contrast, owner },
  );
}

type Finding = { check: string; detail: string };

// Runs in the page. Everything a person sees or can reach on one screen.
async function inspect(page: Page, expectDark: boolean, contrast: Contrast, touch: boolean) {
  return page.evaluate(
    ({ expectDark, contrast, touch }) => {
      const findings: { check: string; detail: string }[] = [];
      const add = (check: string, detail: string) => findings.push({ check, detail });
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;
      const describe = (node: Element) => {
        const label =
          node.getAttribute("aria-label") ||
          node.getAttribute("title") ||
          (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
        const id = node.id ? `#${node.id}` : "";
        return `${node.tagName.toLowerCase()}${id} "${label}"`;
      };
      const shown = (node: Element) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return (
          box.width > 0 &&
          box.height > 0 &&
          style.visibility === "visible" &&
          Number(style.opacity) > 0.05 &&
          !node.closest("[aria-hidden='true'], [inert], [hidden]")
        );
      };

      // Theme: the page uses the theme the person chose.
      const isDark = document.documentElement.classList.contains("dark");
      if (isDark !== expectDark)
        add(
          "theme",
          `expected ${expectDark ? "dark" : "light"}, page is ${isDark ? "dark" : "light"}`,
        );

      // Landmarks and headings.
      const mains = [...document.querySelectorAll("main")].filter(shown);
      if (mains.length !== 1) {
        const why = [...document.querySelectorAll("main")].map((main) => {
          const box = main.getBoundingClientRect();
          const hider = main.closest("[aria-hidden='true'], [inert], [hidden]");
          return hider
            ? `hidden by ${describe(hider).slice(0, 60)}`
            : `${Math.round(box.width)}x${Math.round(box.height)}`;
        });
        add("landmark", `${mains.length} visible main landmarks (${why.join("; ") || "none"})`);
      }
      const headings = [...document.querySelectorAll("h1")].filter(shown);
      if (headings.length === 0) add("heading", "no visible page heading (h1)");
      if (headings.length > 1)
        add("heading", `${headings.length} visible h1: ${headings.map(describe).join(", ")}`);

      // Nothing pans sideways and no control sits outside the screen.
      if (document.documentElement.scrollWidth > viewportWidth + 1)
        add(
          "overflow",
          `page is ${document.documentElement.scrollWidth}px wide in ${viewportWidth}px`,
        );
      const interactive = [
        ...document.querySelectorAll(
          "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=radio], [tabindex]:not([tabindex='-1'])",
        ),
      ].filter(shown);
      for (const node of interactive) {
        const box = node.getBoundingClientRect();
        let clipped = false;
        for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (
            /^(auto|scroll|hidden|clip)$/.test(style.overflowX) &&
            up.scrollWidth > up.clientWidth + 1
          ) {
            clipped = true;
            break;
          }
        }
        if (!clipped && (box.left < -1 || box.right > viewportWidth + 1))
          add(
            "offscreen",
            `${describe(node)} at ${Math.round(box.left)}..${Math.round(box.right)}`,
          );
      }

      // Every control has a name a screen reader can say.
      for (const node of interactive) {
        if (node.matches("input[type=hidden]")) continue;
        const labelled =
          (node.getAttribute("aria-label") ?? "").trim() ||
          (node.getAttribute("aria-labelledby") ?? "")
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim())
            .join("") ||
          (node.textContent ?? "").trim() ||
          (node.getAttribute("title") ?? "").trim() ||
          (node.getAttribute("placeholder") ?? "").trim() ||
          node.querySelector("img[alt]:not([alt=''])")?.getAttribute("alt") ||
          ((node as HTMLInputElement).labels?.[0]?.textContent ?? "").trim() ||
          (node.matches("input[type=submit], input[type=button]")
            ? (node as HTMLInputElement).value
            : "");
        if (!labelled) add("name", `${describe(node)} has no accessible name`);
      }

      // Images say what they are or are marked decorative.
      for (const image of [...document.querySelectorAll("img")].filter(shown))
        if (!image.hasAttribute("alt"))
          add("alt", `img ${image.getAttribute("src")?.slice(0, 80)} has no alt`);

      // Touch and pointer targets (WCAG 2.5.8: 24px; DESIGN.md: 44px on touch).
      const minimum = touch ? 44 : 24;
      // Visually hidden controls, such as a skip link before it takes focus.
      const clippedAway = (node: Element) => {
        const style = getComputedStyle(node);
        return style.clip === "rect(0px, 0px, 0px, 0px)" || /inset\(50%/.test(style.clipPath);
      };
      for (const node of interactive) {
        if (node.matches("input[type=checkbox], input[type=radio], input[type=range]")) continue;
        // A drag handle is exempt under 2.5.8's "equivalent" rule when arrow
        // keys and a full-size control elsewhere (the sidebar's width slider) do its job.
        if (node.matches("[role=separator]")) continue;
        if (clippedAway(node)) continue;
        // Links inside running text are exempt.
        if (
          node.matches("a") &&
          node.closest("p, li") &&
          (node.closest("p, li")!.textContent ?? "").trim().length >
            (node.textContent ?? "").trim().length + 20
        )
          continue;
        const box = node.getBoundingClientRect();
        if (box.width + 0.5 < minimum && box.height + 0.5 < minimum)
          add(
            "target",
            `${describe(node)} is ${Math.round(box.width)}x${Math.round(box.height)} (< ${minimum})`,
          );
        else if (Math.min(box.width, box.height) + 0.5 < 24)
          add(
            "target",
            `${describe(node)} is ${Math.round(box.width)}x${Math.round(box.height)} (< 24)`,
          );
      }

      // One page background: main and body read as the same canvas.
      const parse = (value: string) => {
        const match = value.match(/rgba?\(([^)]+)\)/);
        if (!match) return null;
        const parts = match[1]
          .split(/[ ,/]+/)
          .filter(Boolean)
          .map(Number);
        return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
      };
      const backgroundOf = (node: Element | null) => {
        for (let up = node; up; up = up.parentElement) {
          const color = parse(getComputedStyle(up).backgroundColor);
          if (color && color.a > 0.95) return color;
        }
        return (
          parse(getComputedStyle(document.documentElement).backgroundColor) ?? {
            r: 255,
            g: 255,
            b: 255,
            a: 1,
          }
        );
      };
      if (contrast !== "forced" && mains[0]) {
        const bodyColor = backgroundOf(document.body);
        const mainColor = backgroundOf(mains[0]);
        const gap =
          Math.abs(bodyColor.r - mainColor.r) +
          Math.abs(bodyColor.g - mainColor.g) +
          Math.abs(bodyColor.b - mainColor.b);
        if (gap > 6)
          add(
            "background",
            `main rgb(${mainColor.r},${mainColor.g},${mainColor.b}) vs page rgb(${bodyColor.r},${bodyColor.g},${bodyColor.b})`,
          );
      }

      // Text contrast (WCAG 1.4.3). Forced colors use the system's own palette.
      if (contrast !== "forced") {
        const luminance = (c: { r: number; g: number; b: number }) => {
          const channel = (v: number) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
        };
        const ratio = (
          a: { r: number; g: number; b: number },
          b: { r: number; g: number; b: number },
        ) => {
          const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
          return (hi + 0.05) / (lo + 0.05);
        };
        const seen = new Set<Element>();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const owner = text.parentElement;
          if (!owner || seen.has(owner) || !(text.textContent ?? "").trim()) continue;
          seen.add(owner);
          if (
            !shown(owner) ||
            owner.closest("[disabled], [aria-disabled='true'], svg, canvas, video")
          )
            continue;
          const box = owner.getBoundingClientRect();
          if (
            box.bottom < 0 ||
            box.top > viewportHeight ||
            box.right < 0 ||
            box.left > viewportWidth
          )
            continue;
          // Text drawn on a picture or gradient can't be judged by color alone.
          let imaged = false;
          for (let up: Element | null = owner; up; up = up.parentElement)
            if (getComputedStyle(up).backgroundImage !== "none") {
              imaged = true;
              break;
            }
          if (imaged) continue;
          const style = getComputedStyle(owner);
          const color = parse(style.color);
          if (!color || color.a === 0) continue;
          const back = backgroundOf(owner);
          let opacity = color.a;
          for (let up: Element | null = owner; up; up = up.parentElement)
            opacity *= Number(getComputedStyle(up).opacity);
          const mixed = {
            r: color.r * opacity + back.r * (1 - opacity),
            g: color.g * opacity + back.g * (1 - opacity),
            b: color.b * opacity + back.b * (1 - opacity),
          };
          const size = parseFloat(style.fontSize);
          const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
          const needed = large ? 3 : 4.5;
          const value = ratio(mixed, back);
          if (value + 0.01 < needed)
            add("contrast", `${describe(owner)} ${value.toFixed(2)}:1 (needs ${needed}:1)`);
        }
      }
      return findings;
    },
    { expectDark, contrast, touch },
  ) as Promise<Finding[]>;
}

// Keyboard only: Tab reaches every control in order, each one is on screen with
// a visible focus ring, and focus never gets stuck.
async function tabThrough(page: Page) {
  const findings: Finding[] = [];
  // Start from the top of the page, as a person arriving by keyboard does. The
  // probe is not in the tab order, so the pass never comes back to it.
  const pageHasFocus = await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.scrollTo(0, 0);
    // Measure finished focus styles, not a transition part way through. The
    // site scrolls smoothly, and WebKit animates the scroll that brings a newly
    // focused control into view, so measure where that scroll ends, not a
    // frame part way through it.
    const still = document.createElement("style");
    still.id = "kova-main-pages-still";
    still.textContent =
      "*, *::before, *::after { transition: none !important; animation: none !important; }" +
      " html, * { scroll-behavior: auto !important; }";
    document.head.append(still);
    const probe = document.createElement("span");
    probe.id = "kova-main-pages-tab-start";
    probe.tabIndex = -1;
    document.body.prepend(probe);
    probe.focus({ preventScroll: true });
    return document.hasFocus();
  });
  const visited: string[] = [];
  let firstKey = "";
  for (let step = 0; step < 80; step += 1) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(async (watchFocus) => {
      const node = document.activeElement as HTMLElement | null;
      // Firefox keeps the last control as activeElement after Tab moves focus
      // out to the browser, but the document no longer has focus.
      if (!node || node === document.body || (watchFocus && !document.hasFocus())) return null;
      const shown = () => {
        const box = node.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          box.bottom > 0 &&
          box.right > 0 &&
          box.top < window.innerHeight &&
          box.left < window.innerWidth
        );
      };
      // WebKit can scroll a newly focused control into view a frame or two
      // after the Tab. Judge where the page settles, as a person sees it.
      for (let frame = 0; frame < 10 && !shown(); frame += 1)
        await new Promise((resolve) => requestAnimationFrame(resolve));
      // Focus is visible when focusing the control changes how it, one of its
      // pseudo-elements or a wrapper around it is drawn: a ring, shadow,
      // border or fill. Compare the focused look with the resting look.
      const look = () => {
        const parts: string[] = [];
        let up: Element | null = node;
        for (let depth = 0; up && up !== document.body && depth < 6; depth += 1) {
          for (const pseudo of [null, "::before", "::after"]) {
            const s = getComputedStyle(up, pseudo);
            // A pseudo-element without content draws nothing.
            if (pseudo && (s.content === "none" || s.content === "normal")) continue;
            // Only parts that are actually drawn count: an outline or border
            // with no width shows no color.
            const outline =
              s.outlineStyle === "none" || parseFloat(s.outlineWidth) === 0
                ? "none"
                : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
            const borders = ["top", "right", "bottom", "left"].map((side) =>
              parseFloat(s.getPropertyValue(`border-${side}-width`)) > 0
                ? s.getPropertyValue(`border-${side}-color`)
                : "none",
            );
            parts.push(
              [outline, s.boxShadow, ...borders, s.backgroundColor, s.textDecorationLine].join("|"),
            );
          }
          up = up.parentElement;
        }
        return parts.join(";");
      };
      const focused = look();
      document.getElementById("kova-main-pages-tab-start")?.focus({ preventScroll: true });
      const resting = look();
      node.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      const ring = focused !== resting;
      const label =
        node.getAttribute("aria-label") ||
        (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50) ||
        node.tagName.toLowerCase();
      const path: string[] = [];
      for (let up: Element | null = node; up && up !== document.body; up = up.parentElement)
        path.unshift(`${up.tagName}:${[...(up.parentElement?.children ?? [])].indexOf(up)}`);
      return {
        key: path.join("/"),
        label,
        tag: node.tagName.toLowerCase(),
        ring,
        inView: shown(),
        hiddenAncestor: Boolean(node.closest("[aria-hidden='true'], [inert]")),
      };
    }, pageHasFocus);
    if (!focus) {
      if (step > 0) break; // Focus left the page: one full pass is done.
      continue;
    }
    if (!firstKey) {
      firstKey = focus.key;
      if (!/skip to content/i.test(focus.label))
        findings.push({
          check: "keyboard",
          detail: `first Tab lands on "${focus.label}", not Skip to content`,
        });
    } else if (focus.key === firstKey) break;
    if (visited.length > 3 && visited.slice(-3).every((key) => key === focus.key)) {
      // Firefox can keep focus on the page's last control when Tab has
      // nowhere left to go. That is the end of the page, not a trap.
      const lastControl = await page.evaluate(() => {
        const controls = [
          ...document.querySelectorAll<HTMLElement>(
            "a[href], button, input, select, textarea, summary, [tabindex]",
          ),
        ].filter((node) => {
          const box = node.getBoundingClientRect();
          return (
            node.tabIndex >= 0 &&
            !node.matches(":disabled") &&
            box.width > 0 &&
            box.height > 0 &&
            !node.closest("[inert], [hidden]")
          );
        });
        return controls.at(-1) === document.activeElement;
      });
      if (!lastControl)
        findings.push({ check: "keyboard", detail: `focus is stuck on "${focus.label}"` });
      break;
    }
    visited.push(focus.key);
    if (!focus.inView)
      findings.push({ check: "keyboard", detail: `"${focus.label}" takes focus off screen` });
    if (!focus.ring)
      findings.push({ check: "keyboard", detail: `"${focus.label}" has no visible focus ring` });
    if (focus.hiddenAncestor)
      findings.push({
        check: "keyboard",
        detail: `"${focus.label}" takes focus inside hidden content`,
      });
  }
  // Every page has at least Skip to content, so a pass that reached nothing
  // means the check itself did not run.
  if (!visited.length) findings.push({ check: "keyboard", detail: "Tab reached no control" });
  await page.evaluate(() => {
    document.getElementById("kova-main-pages-tab-start")?.remove();
    document.getElementById("kova-main-pages-still")?.remove();
  });
  return findings;
}

function report(info: TestInfo, findings: Finding[]) {
  const unique = [...new Map(findings.map((f) => [`${f.check}|${f.detail}`, f])).values()];
  if (unique.length)
    info.annotations.push({
      type: "main-pages-findings",
      description: JSON.stringify(unique),
    });
  // One line per finding, so CI logs can be searched without artifacts.
  for (const finding of unique)
    console.log(
      `[main-pages] ${info.project.name} | ${info.title} | ${finding.check} | ${finding.detail}`,
    );
  expect(unique, "every main page check passes").toEqual([]);
}

test.describe.configure({ mode: "parallel" });

for (const surface of SURFACES) {
  for (const state of surface.states) {
    if (live && state === "signed-in") continue;
    for (const theme of live ? LIVE_THEMES : THEMES) {
      // Firefox showed every system-dark page light when only the page emulated
      // the scheme, so the system theme is also set on the browser context.
      test.describe(() => {
        test.use({ colorScheme: systemScheme(theme) });
        for (const contrast of CONTRASTS) {
          // Signed-out settings offer only the theme, so a visitor can't turn on
          // the app's own high contrast. Their browser's contrast modes still run.
          if (state === "signed-out" && contrast === "app-high") continue;
          test(`${surface.name} | ${state} | ${theme} | ${contrast}`, async ({ page }, info) => {
            const problems = watchProblems(page);
            await prepare(page, state, theme, contrast);
            const response = await page.goto(surface.path, { waitUntil: "domcontentloaded" });
            const status = response?.status() ?? 0;
            const findings: Finding[] = [];
            const allowedMissing = surface.name === "missing shared chat" && status === 404;
            if ((status < 200 || status >= 400) && !allowedMissing)
              findings.push({ check: "status", detail: `HTTP ${status}` });
            await waitForKovaHydration(page);
            await surface.open?.(page);
            findings.push(...(await settle(page)));
            if (contrast === "forced")
              test.skip(
                !(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)),
                "This engine did not apply forced colors.",
              );
            if (contrast === "app-high")
              await expect(
                page.locator("html"),
                "the app's own high contrast is on",
              ).toHaveAttribute("data-kova-contrast", "high");
            const schemeApplied = await page.evaluate(
              (scheme) => matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
              systemScheme(theme),
            );
            // Tells a browser that ignored the emulated setting apart from a page bug.
            if (!schemeApplied)
              findings.push({
                check: "setup",
                detail: `the browser did not apply a ${systemScheme(theme)} system color scheme`,
              });
            await page.evaluate(() => document.fonts.ready);
            const expectDark = theme === "dark" || theme === "system-dark";
            const touch = Boolean((info.project.metadata as { touch?: boolean }).touch);
            findings.push(...(await inspect(page, expectDark, contrast, touch)));
            if (contrast === "standard") findings.push(...(await tabThrough(page)));
            findings.push(...problems.map((detail) => ({ check: "errors", detail })));
            await info.attach("screen", {
              body: await page.screenshot({ fullPage: false }),
              contentType: "image/png",
            });
            report(info, findings);
          });
        }
      });
    }
  }
}
