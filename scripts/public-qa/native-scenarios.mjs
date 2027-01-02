import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { authMode, archives, faqTopics, mainTargets } from "./paths.mjs";
import { interceptLink } from "./native-navigation.mjs";

const read = (file) =>
  JSON.parse(readFileSync(new URL("../../src/lib/" + file, import.meta.url), "utf8"));
const drafts = read("editorial-drafts.json");
const topics = read("public-faq.json");
const origin = "http://127.0.0.1:4189";
const panel = "details.pricing-detailed-comparison";
const summary = panel + " > summary";
const field = panel + ' input[type="search"]';
const emptyQuery = "zzqanoresult";
const pricing = [
  "Memory capacity",
  "Chat usage limits",
  "Image generation",
  "Image editing",
  "File uploads",
  "Document analysis",
  "Data analysis",
  "Canvas",
  "Projects",
  "Library",
  "Search",
  "Connections",
  "Conversation history",
  "Voice",
  "Multi-factor authentication",
  "Scheduled execution",
];
const different = ["Memory capacity", "Image generation", "File uploads"];

// Each step has a driver action and an independently pinned result. Neither a
// missing filter nor a smaller DOM can reduce what the collector must prove.
function* archiveSteps() {
  const filters = Object.keys(archives);
  assert.equal(drafts.length, archives.All);
  assert.equal(new Set(drafts.map((item) => item.slug)).size, archives.All);
  for (const name of [...filters.slice(1), "All"]) {
    const articles = name === "All" ? drafts : drafts.filter((item) => item.category === name);
    assert.equal(articles.length, archives[name]);
    const last = Math.ceil(articles.length / 9);
    const step = (page, click) => ({
      click,
      expected: {
        selected: [name],
        category: name,
        count: articles.length + " articles",
        page,
        current: [String(page)],
        bounds: [page === 1, page === last],
        cards: articles
          .slice(9 * (page - 1), 9 * page)
          .map((item) => ["/changelog/" + item.slug, item.title, item.category]),
      },
    });
    yield step(1, ".editorial-filters button:nth-child(" + (filters.indexOf(name) + 1) + ")");
    for (let page = 2; page <= last; page++)
      yield step(page, '.editorial-pagination button[aria-label="Next page"]');
    for (let page = last - 1; page >= 1; page--)
      yield step(page, '.editorial-pagination button[aria-label="Previous page"]');
  }
}

function* faqSteps() {
  const questions = topics.flatMap((topic) => topic.questions);
  assert.equal(questions.length, 23);
  const all = "All questions";
  const search = ".kova-faq-search input";
  const state = (topic, items, expanded = false, query = "") => ({
    selected: [topic],
    title: topic,
    count: items.length + (items.length === 1 ? " question" : " questions"),
    query,
    empty: !items.length,
    disabled: [expanded || !items.length, !expanded || !items.length],
    rows: items.map((item) => [item.question, expanded, expanded ? item.answer : "", item.href]),
  });
  for (const topic of faqTopics) {
    const index = topics.findIndex((entry) => entry.category === topic);
    const items = topic === all ? questions : topics[index].questions;
    const query = items[0].question.toLowerCase().match(/[a-z]{4,}/)[0];
    const matches = items.filter((item) =>
      [
        topic === all ? topics.find((g) => g.questions.includes(item)).category : topic,
        item.question,
        item.answer,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
    assert.ok(matches.length && matches.length < items.length, "FAQ query must narrow " + topic);
    yield {
      click: ".kova-faq-cats button:nth-child(" + (index + 2) + ")",
      expected: state(topic, items),
    };
    yield { click: ".kova-faq-tools button:first-child", expected: state(topic, items, true) };
    yield { click: search, type: query, expected: state(topic, matches, true, query) };
    yield { click: ".kova-faq-clear", focus: search, expected: state(topic, items, true) };
    yield { click: ".kova-faq-tools button:last-child", expected: state(topic, items) };
    yield { click: search, type: emptyQuery, expected: state(topic, [], false, emptyQuery) };
    yield { click: ".kova-faq-empty button", focus: search, expected: state(all, questions) };
  }
}

function* actions(route, buildMode = authMode) {
  if (route === "/changelog") yield* archiveSteps();
  if (route === "/resources/faq") yield* faqSteps();
  if (route === "/") {
    const draft = "qa@example.invalid";
    if (buildMode === "supabase") {
      const home = {
        label: "Use a password instead",
        draft,
        url: origin + "/",
        type: "button",
        switches: 0,
      };
      const auth = (shown) => ({
        label: shown ? "Hide password" : "Show password",
        draft,
        url: origin + "/auth",
        mode: "sign-in",
        query: draft,
        type: shown ? "text" : "password",
        pressed: String(shown),
      });
      yield { click: "#public-sign-in-email", type: draft, expected: home };
      yield { click: '.public-sign-in form button[type="button"]', expected: auth(false) };
      yield { click: 'button[aria-label="Show password"]', expected: auth(true) };
      yield { click: 'button[aria-label="Hide password"]', expected: auth(false) };
      yield { back: true, expected: { url: origin + "/", ready: true } };
      return;
    }
    const click = ".public-auth-switch button";
    const mode = (label) => ({ label, draft, url: origin + "/", type: "button" });
    yield { click: "#public-sign-in-email", type: draft, expected: mode("Create an account") };
    yield { click, expected: mode("Log in") };
    yield { click, expected: mode("Create an account") };
  }
  if (route === "/legal") {
    const search = '.kova-legal-directory input[type="search"]';
    const state = (query, links) => ({
      query,
      links,
      status: links.length + (links.length === 1 ? " result" : " results"),
      empty: !links.length,
      clear: !!query,
    });
    const restored = state("", [...mainTargets[route]].sort());
    const query = "refund billing";
    yield { click: search, type: query, expected: state(query, ["/refund"]) };
    yield { click: 'button[aria-label="Clear policy search"]', focus: search, expected: restored };
    yield { click: search, type: emptyQuery, expected: state(emptyQuery, []) };
    yield { click: ".kova-legal-directory-empty button", focus: search, expected: restored };
  }
  if (route === "/pricing" || route === "/pricing#compare-plans") {
    const opened = route.includes("#");
    const state = (rows, checked = false, query = "") => ({
      rows,
      checked,
      query,
      open: true,
      count: rows.length + (rows.length === 1 ? " feature" : " features"),
      different: rows.filter((name) => different.includes(name)),
      empty: !rows.length,
    });
    const all = state(pricing);
    const closed = { ...all, open: false };
    yield { expected: opened ? all : closed };
    if (!opened) yield { click: summary, expected: all };
    yield { click: panel + ' input[type="checkbox"]', expected: state(different, true) };
    yield { click: field, type: "memory", expected: state(["Memory capacity"], true, "memory") };
    // Append while the caret is still at the end. Never synthesize a DOM value.
    yield { type: emptyQuery, input: field, expected: state([], true, "memory" + emptyQuery) };
    yield { click: ".pricing-detail-empty button", focus: field, expected: all };
    yield { click: summary, expected: closed };
    yield { click: summary, expected: all };
    if (!opened) yield { click: summary, expected: closed };
  }
}

// Standalone synchronous function for SafariDriver's execute/sync endpoint.
function inspect({ route, focus, back, buildMode }) {
  const el = (selector) => document.querySelector(selector);
  const text = (node) => node.textContent.trim();
  const map = (selector, fn) => Array.from(document.querySelectorAll(selector), fn);
  if (focus && document.activeElement !== el(focus)) return null;
  if (route === "/changelog") {
    const params = new URL(location.href).searchParams;
    return {
      selected: map('.editorial-filter[aria-pressed="true"]', text),
      category: params.get("category") || "All",
      count: text(el(".editorial-count")),
      page: Number(params.get("page") || 1),
      current: map('.editorial-pagination [aria-current="page"]', text),
      bounds: map(".editorial-page-arrow", (node) => node.disabled),
      cards: map(".editorial-card", (node) => [
        node.getAttribute("href"),
        text(node.querySelector("h2")),
        text(node.querySelector(".editorial-meta span")),
      ]),
    };
  }
  if (route === "/resources/faq")
    return {
      selected: map('.kova-faq-category[aria-pressed="true"] span:first-child', text),
      title: text(el("#faq-results-title")),
      count: text(el(".kova-faq-count")),
      query: el(".kova-faq-search input").value,
      empty: !!el(".kova-faq-empty button"),
      disabled: map(".kova-faq-tools button", (node) => node.disabled),
      rows: map(".kova-faq-row", (row) => {
        const answer = row.querySelector(".kova-faq-answer p");
        return [
          text(row.querySelector(".kova-faq-question")),
          row.open,
          row.open && answer.getClientRects().length ? text(answer) : "",
          row.querySelector("a").getAttribute("href"),
        ];
      }),
    };
  if (route === "/") {
    if (buildMode === "supabase") {
      if (
        el('dialog[aria-label="Checking account"][open]') ||
        el('.public-sign-in [data-provider-state="pending"]')
      )
        return null;
      if (back)
        return {
          url: location.href,
          ready:
            !!el("#public-home-title")?.getClientRects().length &&
            !!el("#public-sign-in-email")?.getClientRects().length,
        };
      if (location.pathname === "/auth") {
        const toggle = el('button[aria-label="Show password"],button[aria-label="Hide password"]');
        const field = el("#kova-auth-page-password");
        const params = new URL(location.href).searchParams;
        if (!toggle?.getClientRects().length || !field?.getClientRects().length) return null;
        return {
          label: toggle.getAttribute("aria-label"),
          draft: el("#kova-auth-page-email")?.value,
          url: location.origin + location.pathname,
          mode: params.get("mode"),
          query: params.get("email"),
          type: field.type,
          pressed: toggle.getAttribute("aria-pressed"),
        };
      }
      const buttons = document.querySelectorAll('.public-sign-in form button[type="button"]');
      if (buttons.length !== 1 || !buttons[0].getClientRects().length) return null;
      return {
        label: text(buttons[0]),
        draft: el("#public-sign-in-email")?.value,
        url: location.href,
        type: buttons[0].type,
        switches: document.querySelectorAll(".public-auth-switch").length,
      };
    }
    const button = el(".public-auth-switch button");
    return {
      label: text(button),
      draft: el("#public-sign-in-email").value,
      url: location.href,
      type: button.type,
    };
  }
  if (route === "/legal")
    return {
      query: el('.kova-legal-directory input[type="search"]').value,
      links: map(".kova-legal-directory-link", (node) => node.getAttribute("href")).sort(),
      status: text(el('.kova-legal-directory [role="status"][aria-live="polite"]')),
      empty: el(".kova-legal-directory-empty h2")?.textContent === "No matching policies",
      clear: !!el('button[aria-label="Clear policy search"]'),
    };
  const panel = el("details.pricing-detailed-comparison");
  const different = [];
  const rows = map(".pricing-detail-feature", (row) => {
    const name = text(row.querySelector("[role=rowheader]"));
    const values = Array.from(row.querySelectorAll("[role=cell]"), (cell) =>
      cell.getAttribute("aria-label").split(": ").slice(1).join(": "),
    );
    if (values.length !== 3 || !values.every(Boolean))
      throw Error("Missing plan values for " + name);
    if (new Set(values).size > 1) different.push(name);
    return name;
  });
  return {
    rows,
    different,
    open: panel.open,
    checked: panel.querySelector('input[type="checkbox"]').checked,
    query: panel.querySelector('input[type="search"]').value,
    count: text(el(".pricing-detail-count")),
    empty: el(".pricing-detail-empty p")?.textContent === "No matching features.",
  };
}

export function expectedScenarios(route, buildMode = authMode) {
  return {
    steps: Array.from(actions(route, buildMode), ({ expected }) => expected),
    articles:
      route === "/changelog"
        ? drafts.map(({ slug }) => ({
            href: origin + "/changelog/" + slug,
            trusted: true,
            intercepted: true,
            onTarget: true,
          }))
        : [],
  };
}

export async function nativeScenarios(driver, route, capture) {
  const steps = [],
    articles = [];
  for (const { click, type, input, expected, focus, back } of actions(route)) {
    if (back)
      await driver.evaluate(() => {
        history.back();
        return true;
      });
    if (click) await driver.clickLink(click);
    if (type) await driver.type(input ?? click, type);
    const deadline = Date.now() + 10000;
    let observed;
    do {
      observed = await driver.evaluate(inspect, {
        route,
        focus: focus ?? null,
        back: !!back,
        buildMode: authMode,
      });
      if (isDeepStrictEqual(observed, expected)) break;
      await sleep(80);
    } while (Date.now() < deadline);
    assert.deepEqual(observed, expected, route + " after " + (click ?? input ?? "load"));
    steps.push(observed);
    if (observed.category === "All" && articles.length === (observed.page - 1) * 9) {
      for (const [path] of observed.cards)
        articles.push(
          await interceptLink(driver, '.editorial-card[href="' + path + '"]', origin + path),
        );
    }
    if (observed.cards || observed.rows?.[0]?.[1] === true) await capture();
  }
  const result = { steps, articles };
  assert.deepEqual(result, expectedScenarios(route));
  return result;
}
