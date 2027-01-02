import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { groups, archives } from "./paths.mjs";
import { groupOutput, expectedOutput } from "./group-output.mjs";

const guides = {
  "/features": [".feature-story-tabs", "chapter"],
  "/getting-started": [".gs-steps", "step"],
};
const numbers = (count) => Array.from({ length: count }, (_, i) => i + 1);

// Pinned end states for controls outside the aria-pressed groups. Neither
// removing a button nor returning a partial trace can shrink the requirement.
export function expectedSecondary(route, width) {
  if (route === "/use-cases") return [18, width >= 768 && width < 1024 ? 8 : 9];
  if (route === "/academy") return [37, 15];
  if (route === "/resources/faq") return [23, 0];
  if (route === "/changelog") return [2, 1, ...numbers(Math.ceil(archives.All / 9)).reverse()];
  if (guides[route]) {
    const count = route === "/features" ? 4 : 6;
    return [...numbers(count).slice(1), ...numbers(count - 1).reverse()];
  }
  return [];
}

async function outcome(driver, predicate, arg) {
  const deadline = Date.now() + 10000;
  while (!(await driver.evaluate(predicate, arg))) {
    if (Date.now() >= deadline)
      throw Error("Missing content after activation: " + JSON.stringify(arg));
    await sleep(80);
  }
}

async function guide(driver, route, record, capture) {
  const [selector, noun] = guides[route];
  const names = groups[route].find(([key]) => key === selector)[1];
  const selected = (q) =>
    Array.from(document.querySelectorAll(q + " button[aria-pressed]")).flatMap((el, i) =>
      el.getAttribute("aria-pressed") === "true" ? [i + 1] : [],
    );
  const move = async (direction, step) => {
    await driver.clickLink('main button[aria-label="' + direction + " " + noun + '"]');
    await outcome(driver, groupOutput, expectedOutput(route, selector, step - 1, names[step - 1]));
    const active = await driver.evaluate(selected, selector);
    assert.deepEqual(active, [step]);
    record.push(active[0]);
    if (direction === "Next") await capture();
  };
  assert.deepEqual(await driver.evaluate(selected, selector), [1]);
  for (let step = 2; step <= names.length; step++) await move("Next", step);
  for (let step = names.length - 1; step >= 1; step--) await move("Previous", step);
}

async function archive(driver, record, capture) {
  const items = JSON.parse(
    readFileSync(new URL("../../src/lib/editorial-drafts.json", import.meta.url), "utf8"),
  );
  assert.equal(items.length, archives.All);
  const count = Math.ceil(items.length / 9);
  const move = async (label, page) => {
    await driver.clickLink('.editorial-pagination button[aria-label="' + label + '"]');
    const cards = items.slice((page - 1) * 9, page * 9).map((item) => "/changelog/" + item.slug);
    await outcome(
      driver,
      ({ page, cards, count }) => {
        const pager = document.querySelector(".editorial-pagination");
        const paths = Array.from(document.querySelectorAll(".editorial-card"), (el) =>
          el.getAttribute("href"),
        );
        return (
          pager?.querySelector('[aria-current="page"]')?.textContent.trim() === String(page) &&
          Number(new URL(location.href).searchParams.get("page") || 1) === page &&
          pager.querySelector('[aria-label="Next page"]')?.disabled === (page === count) &&
          pager.querySelector('[aria-label="Previous page"]')?.disabled === (page === 1) &&
          paths.length === cards.length &&
          paths.every((path, i) => path === cards[i])
        );
      },
      { page, cards, count },
    );
    record.push(
      await driver.evaluate(() =>
        Number(
          document.querySelector('.editorial-pagination [aria-current="page"]').textContent.trim(),
        ),
      ),
    );
    await capture();
  };
  await move("Next page", 2);
  await move("Previous page", 1);
  for (let page = count; page >= 1; page--) await move("Page " + page, page);
}

async function expand(driver, route, record, capture) {
  const faq = route === "/resources/faq",
    academy = route === "/academy";
  const id = academy ? "academy-more-articles" : "learn-use-case-cards";
  for (const expanded of [true, false]) {
    const button = faq
      ? ".kova-faq-tools button:" + (expanded ? "first" : "last") + "-child"
      : 'main button[aria-controls="' + id + '"]';
    await driver.clickLink(button);
    const count = () => {
      if (document.querySelector(".kova-faq-tools"))
        return document.querySelectorAll(".kova-faq-row[open]").length;
      return document.querySelectorAll(".academy-article a, #learn-use-case-cards .use-card")
        .length;
    };
    await outcome(
      driver,
      ({ button, expanded, faq }) => {
        const el = document.querySelector(button);
        if (faq)
          return (
            el?.disabled &&
            document.querySelectorAll(".kova-faq-row").length === 23 &&
            [...document.querySelectorAll(".kova-faq-row")].every((row) => row.open === expanded)
          );
        return el?.getAttribute("aria-expanded") === String(expanded);
      },
      { button, expanded, faq },
    );
    record.push(await driver.evaluate(count));
    if (expanded) await capture();
  }
}

export async function secondaryControls(driver, route, width, capture) {
  const record = [];
  if (guides[route]) await guide(driver, route, record, capture);
  if (route === "/changelog") await archive(driver, record, capture);
  if (["/academy", "/resources/faq", "/use-cases"].includes(route))
    await expand(driver, route, record, capture);
  assert.deepEqual(record, expectedSecondary(route, width), route + " secondary controls");
  return record;
}
