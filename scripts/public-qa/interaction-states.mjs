import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { methodsFor } from "./matrix.mjs";
import { groupOutput, sharedOutputs } from "./group-output.mjs";
import {
  groupDisclosures,
  groups,
  transitions,
  switchbacks,
  triples,
  archives,
  faqTopics,
  mainTargets,
} from "./paths.mjs";
import { interactionContrast } from "./zoom-contrast.mjs";
import { overviewHandoffs } from "./handoffs.mjs";
import { connectorExamples } from "./examples.mjs";

const languages = [
  ["en", "/"],
  ["es", "/es-ES"],
  ["fr", "/fr-FR"],
  ["de", "/de-DE"],
  ["pt-BR", "/pt-BR"],
  ["ja", "/ja-JP"],
  ["ko", "/ko-KR"],
  ["ar", "/ar"],
];
const hints = {
  ".personalization-options": [
    "container with drainage",
    "drainage holes",
    "Fill a draining container",
  ],
  ".security-controls-options": ["passkey", "sign out the old laptop", "read-only access"],
  ".mobile-web-options": ["Open the conversation", "attachment button", "microphone access"],
};

async function preview(page, route, selector, index, label) {
  if (sharedOutputs.has(selector)) {
    await expect
      .poll(() => page.evaluate(groupOutput, { selector, index, label }), {
        message: route + " " + selector + " should show " + label,
      })
      .toBe(true);
    return;
  }
  const at = (s) => page.locator(s);
  const title = async (s, expected) => {
    await expect(at(s)).toBeVisible();
    await expect(at(s)).toHaveText(expected);
  };
  if (connectorExamples[route]) {
    const articles = at("main [aria-live=polite] article");
    const expected = connectorExamples[route][label];
    await expect(articles).toHaveCount(3);
    await expect(articles.locator("h2")).toHaveText(expected.map(([question]) => question));
    await expect(articles.locator("section p:last-child")).toHaveText(
      expected.map(([, answer]) => answer),
    );
    expect(
      await articles.evaluateAll((els) =>
        els.every((el) =>
          ["h2", "section p:last-child"].every((css) => {
            const node = el.querySelector(css);
            return (
              node?.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible"
            );
          }),
        ),
      ),
    ).toBe(true);
    return;
  }
  switch (selector) {
    case ".download-platforms":
      await title("#download-guide-title", "Install on " + label);
      await expect(at(".download-step h3")).toHaveCount(3);
      await expect(at(".download-step h3").nth(1)).toHaveText(
        ["Add the app", "Install from the browser", "Use the Share menu", "Open the browser menu"][
          index
        ],
      );
      break;
    case ".gs-steps":
      await title("#gs-step-title", label);
      await expect(at(".gs-detail-bottom a")).toHaveAttribute(
        "href",
        ["/", "/modes", "/login", "/ai-image-generator", "/pricing", "/help"][index],
      );
      await expect(at(".gs-move button").first()).toBeEnabled({ enabled: index !== 0 });
      await expect(at(".gs-move button").last()).toBeEnabled({ enabled: index !== 5 });
      break;
    case ".gs-categories":
      await title(
        ".gs-prompt-card h3",
        [
          "Make your ideas clearer",
          "Understand something new",
          "Work through a coding problem",
          "Explore a question",
          "Describe a visual idea",
        ][index],
      );
      await expect(at(".gs-prompt-card a")).toHaveAttribute(
        "href",
        ["/ai-writer", "/study-assistant", "/code-helper", "/research-assistant", "/"][index],
      );
      await expect(at(".gs-prompt-copy blockquote")).not.toBeEmpty();
      break;
    case ".demo .tabs":
      await title(
        "#ex-title",
        [
          "Make a first draft better",
          "Learn something new",
          "Work through a bug",
          "Investigate a question",
          "Organize your next trip",
        ][index],
      );
      await expect(at("#ex-prompt")).not.toBeEmpty();
      await expect(at("#ex-approach li").first()).toBeVisible();
      break;
    case ".lang-list": {
      const [code, href] = languages[index];
      await title("#lang-preview-name", label);
      await expect(at("#lang-localized")).toHaveAttribute("lang", code);
      await expect(at("#lang-localized")).toHaveAttribute("dir", code === "ar" ? "rtl" : "ltr");
      await expect(at("#lang-visit")).toHaveAttribute("href", href);
      await expect(at("#lang-title")).not.toBeEmpty();
      await expect(at("#lang-description")).not.toBeEmpty();
      break;
    }
    case ".thinking-options":
      await title(".thinking-selection h3", label);
      await title(
        ".thinking-selection span",
        "Available on " + (index <= 1 ? "Free, Plus and Pro" : index <= 4 ? "Plus and Pro" : "Pro"),
      );
      await title(".public-try-effort", label);
      break;
    case ".create-images-grid":
      await title(".create-images-prompt h3", label);
      await expect(at(".create-images-prompt-text")).toContainText(
        [
          "futuristic city",
          "3D character",
          "watercolor mountain",
          "sunlit living room",
          "rocket launching",
        ][index],
      );
      await expect(at(".create-images-grid button").nth(index).locator("img")).toBeVisible();
      break;
    case ".files-example-options":
      await title(
        ".files-example-filename span",
        ["project-brief.pdf", "weekly-budget.xlsx", "project-overview.pptx"][index],
      );
      await expect(at(".files-example-question h3")).toContainText(
        ["Summarize", "highest expense", "key points"][index],
      );
      break;
    case ".projects-example-options":
      await title(".projects-example-preview h3", label);
      await title(
        ".projects-example-copy h3",
        ["Pick up where you left off.", "Keep your sources close.", "Set the direction once."][
          index
        ],
      );
      break;
    case ".memory-options":
      await title(
        ".memory-state",
        index === 0 ? "Available to this example" : "Not used in this example",
      );
      await expect(at(".memory-answer")).toContainText(
        index === 0 ? "30 cm planter" : "suitable containers",
      );
      break;
    default: {
      const prefix = selector.replace(/-options$/, "");
      await title(prefix + "-state", label);
      await expect(at(prefix + "-answer")).toContainText(hints[selector][index]);
    }
  }
}

export async function switches(page, route, method, choose, record) {
  for (const [selector, names] of groups[route] ?? []) {
    const disclosure = groupDisclosures[selector] && page.locator(groupDisclosures[selector]);
    const closed = disclosure && !(await disclosure.evaluate((el) => el.open));
    if (closed) {
      await choose(disclosure.locator(":scope > summary"), method);
      await expect(disclosure).toHaveJSProperty("open", true);
    }
    const buttons = page.locator(selector).locator("button[aria-pressed]");
    await expect(buttons).toHaveCount(names.length);
    const active = () =>
      buttons.evaluateAll((els) =>
        els.flatMap((el, n) => (el.getAttribute("aria-pressed") === "true" ? [n] : [])),
      );
    const start = await active();
    expect(start).toHaveLength(1);
    for (const [i, name] of names.entries()) {
      const button = buttons.nth(i);
      if (selector === ".lang-list" || selector === ".download-platforms")
        await expect(button.locator("span").filter({ hasText: name }).first()).toHaveText(name);
      else if (selector === ".kova-faq-cats") {
        // The compact category rail hides the count from the accessibility tree.
        const count = button.locator(".kova-faq-num");
        const expectedCount = String([23, 5, 5, 5, 4, 4][i]);
        await expect(count).toHaveText(expectedCount);
        await expect(button).toHaveAccessibleName(
          (await count.isVisible()) ? name + " " + expectedCount : name,
        );
      } else await expect(button).toHaveAccessibleName(name);
    }
    let from = start[0];
    await preview(page, route, selector, from, names[from]);
    const select = async (to) => {
      const button = buttons.nth(to);
      if (method === "keyboard" && from === to) await button.press("Space");
      else await choose(button, method);
      await expect.poll(active).toEqual([to]);
      await preview(page, route, selector, to, names[to]);
    };
    const scanned = new Set();
    for (const to of transitions(names.length, from)) {
      await select(to);
      record("transition", JSON.stringify([selector, names[from], names[to]]));
      if (!scanned.has(to)) {
        const contrast = await interactionContrast(page, "selection", selector);
        await expect.poll(active).toEqual([to]);
        record("selection-contrast", JSON.stringify([selector, names[to]]), { contrast });
        scanned.add(to);
      }
      from = to;
    }
    expect(from).toBe(start[0]);
    const history = [];
    for (const to of triples(names.length, from)) {
      await select(to);
      history.push(names[to]);
      if (history.length === 3) {
        record("triple", JSON.stringify([selector, ...history]));
        history.shift();
      }
      from = to;
    }
    expect(history).toEqual([names[start[0]], names[start[0]]]);
    for (const path of switchbacks(names.length)) {
      for (const next of path) {
        await select(next);
        from = next;
      }
      record("switchback", JSON.stringify([selector, ...path.map((i) => names[i])]));
    }
    await select(start[0]);
    expect(await active()).toEqual(start);
    if (closed) {
      await choose(disclosure.locator(":scope > summary"), method);
      await expect(disclosure).toHaveJSProperty("open", false);
    }
    if (route === "/pricing#compare-plans") {
      // The business panel unmounts the individual-plan comparison.
      // Enter the expanded state again through the actual disclosure.
      const compare = page.locator("details.pricing-detailed-comparison");
      if (!(await compare.evaluate((el) => el.open)))
        await choose(compare.locator(":scope > summary"), method);
      await expect(compare).toHaveJSProperty("open", true);
      await expect(compare.locator(".pricing-detail-feature").first()).toBeVisible();
    }
  }
}

// The standalone Images workspace was retired. Exercise each entry point,
// including the two identically named links in different sections.
export async function imageChat(page, route, method, choose, ready) {
  const origin = "http://127.0.0.1:4189";
  const entries =
    route === "/getting-started"
      ? [["prompt", ".gs-prompt-card", "Describe a visual idea"]]
      : [
          ["intro", ".about-intro", "Create in chat"],
          ["principles", ".about-principles", "Open chat"],
          ["closing", ".about-closing", "Create in chat"],
        ];
  const evidence = [];
  for (const [key, selector, label] of entries) {
    await expect(page).toHaveURL(origin + route);
    await expect(page.locator('main a[href="/images"]')).toHaveCount(0);
    if (key === "prompt") {
      const choice = page
        .locator(".gs-categories")
        .getByRole("button", { name: "Images", exact: true });
      await choose(choice, method);
      await expect(choice).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".gs-prompt-copy blockquote")).toHaveText(
        "Create an illustration of a quiet city at sunrise, with soft colors and a clean editorial style.",
      );
    }
    const link = page.locator("main " + selector).getByRole("link", { name: label, exact: true });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", "/");
    await link.evaluate((el) => {
      sessionStorage.removeItem("qa-image-chat");
      // Firefox can report a nonzero click count for Enter on a link.
      // Capture the actual trusted input on this anchor before navigation.
      let input;
      const note = (event) => {
        if (!event.isTrusted || !event.composedPath().includes(el)) return;
        if (event.type === "pointerdown") input = event.pointerType;
        if (event.type === "keydown" && event.key === "Enter") input = "keyboard";
      };
      el.addEventListener("pointerdown", note, true);
      el.addEventListener("keydown", note, true);
      el.addEventListener(
        "click",
        (event) => {
          el.removeEventListener("pointerdown", note, true);
          el.removeEventListener("keydown", note, true);
          sessionStorage.setItem(
            "qa-image-chat",
            JSON.stringify({
              trusted: event.isTrusted && event.composedPath().includes(el),
              input,
              href: el.href,
            }),
          );
        },
        { capture: true, once: true },
      );
    });
    await choose(link, method);
    await expect(page).toHaveURL(origin + "/");
    await ready(page);
    await expect(page.locator("#public-home-title")).toBeVisible({ timeout: 30000 });
    const click = await page.evaluate(() => {
      const raw = sessionStorage.getItem("qa-image-chat");
      sessionStorage.removeItem("qa-image-chat");
      return JSON.parse(raw);
    });
    expect(click).toEqual({ trusted: true, input: method, href: origin + "/" });
    await page.goBack({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(origin + route);
    await ready(page);
    await expect(page.locator("main " + selector)).toBeVisible();
    evidence.push({ kind: "image-chat", key, method, completed: true, click, back: page.url() });
  }
  return evidence;
}

// Force both clipboard outcomes without writing to the runner's clipboard.
async function clipboard(page, method, choose, record) {
  await page.evaluate(() => {
    const writes = [];
    window.testPromptWrites = writes;
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async (value) => {
        writes.push(value);
        if (writes.length % 2) throw new DOMException("Blocked for test", "NotAllowedError");
      },
    });
  });
  const copy = page.locator(".create-images-prompt button");
  let n = 0;
  for (const name of groups["/features/images"][0][1]) {
    await choose(page.getByRole("button", { name, exact: true }), method);
    const expected = await page.locator(".create-images-prompt-text").textContent();
    expect(expected.trim()).toBeTruthy();
    await expect(copy).toHaveText("Copy prompt");
    await choose(copy, method);
    await expect(page.locator(".create-images-prompt [role=alert]")).toContainText(
      "Could not copy",
    );
    await choose(copy, method);
    await expect(copy).toHaveText("Copied");
    await expect(page.locator(".create-images-prompt [role=alert]")).toHaveCount(0);
    const writes = await page.evaluate(() => window.testPromptWrites);
    expect(writes.slice(n)).toEqual([expected, expected]);
    n += 2;
    record("clipboard-fixture", name);
  }
}

async function composer(page, method, choose, record) {
  const form = page.locator("form.public-try-composer");
  const field = form.locator("textarea"),
    send = form.locator(".public-try-send"),
    add = form.locator(".public-try-plus");
  await expect(field).toHaveAttribute("maxlength", "8000");
  await field.fill("   ");
  await expect(send).toBeDisabled();
  await field.press("Enter");
  await expect(field).toHaveValue("   ");
  await choose(add, method);
  await expect(field).toBeFocused();
  const example = await field.inputValue();
  expect(example.trim().length).toBeGreaterThan(10);
  await expect(send).toBeEnabled();
  await field.press("ControlOrMeta+End");
  await field.press("Shift+Enter");
  await field.pressSequentially("Line 2");
  await expect(field).toHaveValue(example + "\nLine 2");
  await choose(add, method);
  await expect(field).toHaveValue(example + "\nLine 2\n\n" + example);
  const limit = "x".repeat(8000 - example.length - 2);
  await field.fill(limit);
  await expect(add).toBeEnabled();
  await choose(add, method);
  const full = limit + "\n\n" + example;
  await expect(field).toHaveValue(full);
  await expect(add).toBeDisabled();
  await field.press("End");
  await field.press("x");
  await expect(field).toHaveValue(full);
  await field.fill("");
  await expect(send).toBeDisabled();
  await expect(add).toBeEnabled();
  record("composer", "edit");
}

async function install(page, method, choose, record) {
  const button = page.getByRole("button", { name: "Install KovaGPT", exact: true });
  const status = page.locator(".download-install-status");
  await expect(button).toHaveCount(0);
  for (const outcome of ["dismissed", "error", "accepted", "installed"]) {
    const handled = await page.evaluate((result) => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      window.testInstallCalls = 0;
      event.prompt = async () => {
        window.testInstallCalls++;
        if (result === "error") throw Error("Simulated browser rejection");
      };
      event.userChoice = Promise.resolve({ outcome: result });
      return !window.dispatchEvent(event);
    }, outcome);
    expect(handled).toBe(true);
    await expect(button).toBeVisible();
    if (outcome === "installed")
      await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    else await choose(button, method);
    await expect(button).toHaveCount(0);
    expect(await page.evaluate(() => window.testInstallCalls)).toBe(
      outcome === "installed" ? 0 : 1,
    );
    await expect(status).toHaveText(
      outcome === "error" ? "Use your browser’s install command to install KovaGPT." : "",
    );
    record("install-fixture", outcome);
  }
}

export async function auditScenarios(page, route, config, input, data, choose, pointFor) {
  for (const method of methodsFor(config, input)) {
    const record = (kind, key, details) =>
      data.actions.push({ kind, key, method, completed: true, ...details });
    await switches(page, route, method, choose, record);
    if (route === "/") await accountEntry(page, method, choose, record);
    if (route === "/overview" && method === "keyboard") await milestoneKeys(page, record);
    if (route === "/overview") await overviewHandoffs(page, method, choose, record);
    if (route === "/legal") await policySearch(page, method, choose, record);
    if (route === "/changelog") await archive(page, method, choose, record);
    if (route === "/resources/faq") await faq(page, method, choose, record);
    if (route === "/features/images") await clipboard(page, method, choose, record);
    if (route === "/download") await install(page, method, choose, record);
    if (["/modes", "/features/search", "/features/reasoning"].includes(route))
      await composer(page, method, choose, record);
    if (route.startsWith("/pricing")) await comparison(page, route, method, choose, record);
    if (route === "/features") await chapters(page, method, choose, record, pointFor, config);
  }
}

// Drive keys through the active element. Pressing a locator directly would
// refocus it and conceal a scroll-induced loss of keyboard focus.
async function milestoneKeys(page, record) {
  const disclosure = page.locator('[data-product="workspace"] details.overview-demo-disclosure');
  const summary = disclosure.locator("summary");
  await expect(disclosure).toHaveJSProperty("open", false);
  await summary.press("Enter");
  await expect(disclosure).toHaveJSProperty("open", true);
  const timeline = disclosure.locator('[data-overview-demo="timeline"]');
  const list = page.getByRole("listbox");
  const labels = ["Planned", "In progress", "Done"];
  await expect(timeline.getByRole("combobox")).toHaveCount(3);
  for (const [i, initial] of ["Done", "In progress", "Planned"].entries()) {
    const trigger = timeline.getByRole("combobox", {
      name: "Status for milestone " + (i + 1),
      exact: true,
    });
    await expect(trigger).toHaveText(initial);
    await trigger.focus();
    await expect(trigger).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(list.getByRole("option")).toHaveText(labels);
    await expect(list.getByRole("option", { name: initial, exact: true })).toBeFocused();
    for (const [key, index] of [
      ["End", 2],
      ["Home", 0],
      ["End", 2],
      ["ArrowUp", 1],
      ["ArrowDown", 2],
    ]) {
      await page.keyboard.press(key);
      await expect(list.getByRole("option").nth(index)).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText(initial);
    await page.keyboard.press("Enter");
    await expect(list.getByRole("option", { name: initial, exact: true })).toBeFocused();
    const next = initial === "Done" ? 0 : 2;
    await page.keyboard.press(next === 0 ? "Home" : "End");
    await expect(list.getByRole("option").nth(next)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText(labels[next]);
    record("milestone-keys", String(i + 1));
  }
  await summary.press("Enter");
  await expect(disclosure).toHaveJSProperty("open", false);
}

async function policySearch(page, method, choose, record) {
  const directory = page.locator("main.kova-legal-directory");
  const field = directory.getByRole("searchbox", { name: "Search policies" });
  const clear = directory.getByRole("button", { name: "Clear policy search", exact: true });
  const empty = directory.getByRole("heading", { name: "No matching policies" });
  const reset = directory.getByRole("button", { name: "Clear search", exact: true });
  const status = directory.getByRole("status");
  const links = directory.locator(".kova-legal-directory-link");
  const results = async (expected) => {
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toHaveText(
      expected.length + (expected.length === 1 ? " result" : " results"),
    );
    await expect
      .poll(() => links.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("href")).sort()))
      .toEqual([...expected].sort());
  };
  const query = async (value) => {
    if (method === "keyboard") await field.pressSequentially(value);
    else {
      await choose(field, method);
      await expect(field).toBeFocused();
      await field.fill(value);
    }
    await expect(field).toHaveValue(value);
    await expect(clear).toBeVisible();
  };
  const restored = async (button, key) => {
    await choose(button, method);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await expect(clear).toHaveCount(0);
    await expect(empty).toHaveCount(0);
    await expect(reset).toHaveCount(0);
    await results(mainTargets["/legal"]);
    record("policy-search", key);
  };
  await results(mainTargets["/legal"]);
  // Both terms must match across title and description, regardless of case or spacing.
  await query("ReFuNd  billing");
  await results(["/refund"]);
  await expect(links).toBeVisible();
  await expect(empty).toHaveCount(0);
  record("policy-search", "match");
  await restored(clear, "clear");
  await query("unmatched-policy-9c182ee7");
  await results([]);
  await expect(empty).toBeVisible();
  await expect(reset).toBeVisible();
  record("policy-search", "empty");
  await restored(reset, "restore");
}

// Both modes share one form. Keep the draft local and never submit it.
async function accountEntry(page, method, choose, record) {
  const card = page.locator(".public-sign-in");
  const email = card.getByRole("textbox", { name: "Email address" });
  const url = page.url();
  const draft = "page008-" + method + "@example.invalid";
  await email.fill(draft);
  for (const [label, next] of [
    ["Create an account", "Log in"],
    ["Log in", "Create an account"],
  ]) {
    const button = card.getByRole("button", { name: label, exact: true });
    await expect(button).toBeVisible();
    const controls = card.locator(".public-auth-legal a, .public-auth-switch button");
    await expect(controls).toHaveCount(3);
    const boxes = await controls.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { top, bottom, left, right, width, height } = node.getBoundingClientRect();
        return { top, bottom, left, right, width, height };
      }),
    );
    for (const [index, box] of boxes.entries()) {
      const min = index === 2 ? 44 : 24;
      expect(box.height).toBeGreaterThanOrEqual(min);
      expect(box.width).toBeGreaterThanOrEqual(min);
      for (const other of boxes.slice(0, index)) {
        expect(
          box.top >= other.bottom ||
            box.bottom <= other.top ||
            box.left >= other.right ||
            box.right <= other.left,
          "Overlapping legal links or account switch: " + JSON.stringify(boxes),
        ).toBe(true);
      }
    }
    await choose(button, method);
    await expect(card.getByRole("button", { name: next, exact: true })).toBeVisible();
    await expect(email).toHaveValue(draft);
    expect(page.url()).toBe(url);
    record("account-mode", label);
  }
}

async function comparison(page, route, method, choose, record) {
  const panel = page.locator("details.pricing-detailed-comparison");
  const summary = panel.locator("summary");
  const field = panel.getByRole("searchbox", { name: "Find a feature" });
  const changes = panel.getByRole("checkbox");
  const toggle = () => (method === "keyboard" ? changes.press("Space") : choose(changes, method));
  const rows = panel.locator(".pricing-detail-feature");
  const readRows = () =>
    rows.evaluateAll((items) =>
      items.map((item) => ({
        name: item.querySelector("[role=rowheader]").textContent,
        values: Array.from(item.querySelectorAll("[role=cell]"), (cell) =>
          cell.getAttribute("aria-label").split(": ").slice(1).join(": "),
        ),
      })),
    );
  const assertRows = async (list, key) => {
    await expect.poll(readRows).toEqual(list);
    await expect(panel.locator(".pricing-detail-count")).toHaveText(
      list.length + (list.length === 1 ? " feature" : " features"),
    );
    record("comparison", key);
  };
  const expanded = route === "/pricing#compare-plans";
  await expect(panel).toHaveJSProperty("open", expanded);
  if (!expanded) await choose(summary, method);
  await expect(field).toBeVisible();
  await expect(changes).not.toBeChecked();
  const all = await readRows();
  expect(all.length).toBeGreaterThanOrEqual(16);
  for (const { values } of all) {
    expect(values).toHaveLength(3);
    expect(values.every(Boolean)).toBe(true);
  }
  const differences = all.filter((row) => new Set(row.values).size > 1);
  expect(differences.length).toBeGreaterThan(0);
  expect(differences.length).toBeLessThan(all.length);
  await assertRows(all, "all");
  await toggle();
  await expect(changes).toBeChecked();
  await assertRows(differences, "changes");
  const query = differences[0].name.toUpperCase();
  if (method === "keyboard") await field.pressSequentially(query);
  else {
    await choose(field, method);
    await field.fill(query);
  }
  await assertRows(
    differences.filter((row) => row.name.toUpperCase() === query),
    "search",
  );
  await field.fill("no-results-14759");
  await assertRows([], "empty");
  await expect(panel.locator(".pricing-detail-empty")).toContainText("No matching features");
  await choose(panel.getByRole("button", { name: "Clear filters" }), method);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(changes).not.toBeChecked();
  await assertRows(all, "clear");
  await choose(summary, method);
  await expect(field).toBeHidden();
  await choose(summary, method);
  await assertRows(all, "restore");
  if (!expanded) await choose(summary, method);
}

// Mouse drags work in all engines. Chromium exposes trusted multi-point
// touch sequences. The other engines have tap coverage through the arrows.
async function artwork(page, method, pointFor, verify) {
  const art = page.locator(".feature-story-art");
  await expect(art).toBeVisible();
  const cdp = method === "touch" ? await page.context().newCDPSession(page) : null;
  const move = async (toLeft, distance, expected, cancel = false) => {
    const start = await pointFor(art, toLeft ? 0.92 : 0.08);
    const end = await pointFor(art, toLeft ? 0.08 : 0.92);
    const travel = Math.abs(start.x - end.x);
    expect(travel).toBeGreaterThan(50);
    const dx = (toLeft ? -1 : 1) * Math.min(distance, travel);
    if (cdp) {
      const send = (type, points) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
      await send("touchStart", [start]);
      for (let i = 1; i <= 8; i++)
        await send("touchMove", [{ x: start.x + (dx * i) / 8, y: start.y }]);
      await send(cancel ? "touchCancel" : "touchEnd", []);
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      try {
        await page.mouse.move(start.x + dx, start.y, { steps: 8 });
      } finally {
        await page.mouse.up();
      }
    }
    await verify(expected);
  };
  try {
    await move(true, 22, 0);
    if (cdp) await move(true, 120, 0, true);
    await move(false, 120, 0);
    for (const n of [1, 2, 3, 3]) await move(true, 120, n);
    for (const n of [2, 1, 0]) await move(false, 120, n);
  } finally {
    if (cdp) await cdp.detach();
  }
}

async function chapters(page, method, choose, record, pointFor, config) {
  const next = page.getByRole("button", { name: "Next chapter", exact: true });
  const previous = page.getByRole("button", { name: "Previous chapter", exact: true });
  const tabs = page.locator(".feature-story-tabs button");
  const categories = page.locator(".feature-category-rail button");
  const search = page.getByRole("searchbox", { name: "Search features" });
  const titles = [
    "Intelligence that moves ideas forward.",
    "Make the unfamiliar feel clearer.",
    "Give your ideas somewhere to grow.",
    "Bring your work together.",
  ];
  const filters = [
    "All",
    "Think and learn",
    "Create and communicate",
    "Make it your workspace",
    "Work and automation",
    "Access and control",
  ];
  const verify = async (index) => {
    await expect(page.locator("#features-statement")).toHaveText(titles[index]);
    await expect(page.locator("[data-chapter-count]")).toHaveText(index + 1 + " / 4");
    await expect(tabs.nth(index)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".feature-story-tabs [aria-pressed=true]")).toHaveCount(1);
    await expect(previous).toBeEnabled({ enabled: index !== 0 });
    await expect(next).toBeEnabled({ enabled: index !== 3 });
  };
  await expect(tabs).toHaveCount(4);
  await expect(categories).toHaveCount(6);
  await verify(0);
  for (const n of [1, 2, 3]) {
    await choose(next, method);
    await verify(n);
  }
  record("chapters", "forward");
  for (const n of [2, 1, 0]) {
    await choose(previous, method);
    await verify(n);
  }
  record("chapters", "backward");
  if (method === "mouse" || (method === "touch" && config.browserName === "chromium")) {
    await artwork(page, method, pointFor, verify);
    record("chapters", "gesture");
  }
  const directory = async (n) => {
    await expect(categories.nth(n)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".feature-group h3")).toHaveText(
      n === 0 ? filters.slice(1) : [filters[n]],
    );
    const links = page.locator(".feature-entry");
    await expect(links).toHaveCount(n === 0 ? 20 : 4);
    await expect(page.locator(".feature-count")).toHaveText(n === 0 ? "20 features" : "4 features");
  };
  for (const n of [1, 2, 3, 0]) {
    await choose(tabs.nth(n), method);
    await verify(n);
    await search.fill("unmatched-52835");
    await expect(page.locator(".feature-empty")).toBeVisible();
    await choose(page.locator("[data-chapter-browse]"), method);
    await expect(search).toHaveValue("");
    await directory(n);
    await expect.poll(() => new URL(page.url()).hash).toBe("#feature-directory");
  }
  record("chapters", "browse");
  for (const n of [1, 2, 3, 4, 5, 0]) {
    await choose(categories.nth(n), method);
    await directory(n);
    const first = await page.locator(".feature-entry strong").first().textContent();
    await search.fill(first);
    await expect(page.locator(".feature-entry strong").first()).toHaveText(first);
    await search.fill("unmatched-52835");
    await choose(page.locator(".feature-empty button"), method);
    await expect(search).toBeFocused();
    await directory(n);
  }
  record("chapters", "filters");
}

async function archive(page, method, choose, record) {
  const drafts = JSON.parse(readFileSync("src/lib/editorial-drafts.json", "utf8"));
  const filters = page.locator(".editorial-filters button"),
    cards = page.locator(".editorial-card");
  const pager = page.locator(".editorial-pagination");
  const next = pager.getByRole("button", { name: "Next page" }),
    previous = pager.getByRole("button", { name: "Previous page" });
  await expect(filters).toHaveText(Object.keys(archives));
  for (const [category, total] of Object.entries(archives)) {
    const items = drafts.filter((d) => category === "All" || d.category === category);
    expect(items).toHaveLength(total);
    const filter = page
      .locator(".editorial-filters")
      .getByRole("button", { name: category, exact: true });
    await choose(filter, method);
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".editorial-count")).toHaveText(total + " articles");
    const last = Math.ceil(total / 9);
    for (let n = 1; n <= last; n++) {
      if (n > 1) await choose(next, method);
      const current = pager.getByRole("button", { name: "Page " + n, exact: true });
      await expect(current).toHaveAttribute("aria-current", "page");
      await choose(current, method);
      await expect(current).toHaveAttribute("aria-current", "page");
      await expect(previous).toBeEnabled({ enabled: n > 1 });
      await expect(next).toBeEnabled({ enabled: n < last });
      const expected = items.slice((n - 1) * 9, n * 9);
      await expect(cards.locator("h2")).toHaveText(expected.map((d) => d.title));
      await expect(cards.locator(".editorial-meta span:first-child")).toHaveText(
        expected.map((d) => d.category),
      );
      expect(await cards.evaluateAll((nodes) => nodes.map((e) => e.getAttribute("href")))).toEqual(
        expected.map((d) => "/changelog/" + d.slug),
      );
      record("archive", category + "/" + n);
    }
    for (let n = last - 1; n >= 1; n--) {
      await choose(previous, method);
      await expect(pager.getByRole("button", { name: "Page " + n, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(cards.first().locator("h2")).toHaveText(items[(n - 1) * 9].title);
    }
  }
  await choose(filters.first(), method);
  await expect(filters.first()).toHaveAttribute("aria-pressed", "true");
  await expect(cards.first().locator("h2")).toHaveText(drafts[0].title);
}

async function faq(page, method, choose, record) {
  const topics = JSON.parse(readFileSync("src/lib/public-faq.json", "utf8"));
  const all = topics.flatMap((g) => g.questions);
  expect(all).toHaveLength(23);
  const search = page.getByRole("searchbox");
  const filters = page.locator(".kova-faq-category");
  const expand = page.getByRole("button", { name: "Expand all", exact: true });
  const collapse = page.getByRole("button", { name: "Collapse all", exact: true });
  const rows = page.locator("details.kova-faq-row");
  await expect(filters).toHaveCount(faqTopics.length);
  for (const name of faqTopics) {
    const items =
      name === "All questions" ? all : topics.find((g) => g.category === name).questions;
    const filter = filters.filter({ has: page.getByText(name, { exact: true }) });
    await choose(filter, method);
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#faq-results-title")).toHaveText(name);
    await expect(rows.locator(".kova-faq-question")).toHaveText(items.map((i) => i.question));
    await choose(expand, method);
    await expect(expand).toBeDisabled();
    await expect(page.locator("details.kova-faq-row[open]")).toHaveCount(items.length);
    await expect(rows.locator(".kova-faq-answer p:visible")).toHaveText(items.map((i) => i.answer));
    expect(
      await rows
        .locator(".kova-faq-answer a")
        .evaluateAll((nodes) => nodes.map((e) => e.getAttribute("href"))),
    ).toEqual(items.map((i) => i.href));
    await search.fill(items[0].question);
    await expect(rows.first().locator(".kova-faq-question")).toHaveText(items[0].question);
    await expect(rows.first().locator(".kova-faq-answer")).toBeVisible();
    await search.press("Escape");
    await expect(rows).toHaveCount(items.length);
    await choose(collapse, method);
    await expect(collapse).toBeDisabled();
    await expect(page.locator("details.kova-faq-row[open]")).toHaveCount(0);
    await search.fill("nonexistent-qa-9281");
    await expect(rows).toHaveCount(0);
    await choose(page.locator(".kova-faq-empty button"), method);
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(filters.first()).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(all.length);
    record("faq-filters", name);
  }
}
