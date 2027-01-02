import assert from "node:assert/strict";
import {
  groups,
  groupDisclosures,
  transitions,
  switchbacks,
  extendSwitchback,
  triples,
} from "./paths.mjs";
import { groupOutput, expectedOutput } from "./group-output.mjs";
import { interceptLink } from "./native-navigation.mjs";

export function verifyPresets(presets) {
  const names = groups["/overview"].find(([selector]) => selector === ".overview-image-options")[1];
  assert.equal(presets.length, names.length);
  for (const [i, name] of names.entries()) {
    const slug = name.toLowerCase().replaceAll(" ", "-");
    const { href } = presets[i];
    assert.match(
      href,
      new RegExp("^http://127\\.0\\.0\\.1:4189/assets/" + slug + "-[\\w-]+\\.jpg$"),
    );
    assert.deepEqual(presets[i], {
      name,
      href,
      source: href,
      filename: "kova-" + slug + ".jpg",
      trusted: true,
      intercepted: true,
      onTarget: true,
    });
  }
}

export async function nativeGroups(driver, route, capture) {
  const rows = [];
  for (const [selector, names] of groups[route] ?? []) {
    const disclosure = groupDisclosures[selector];
    const open = (s) => document.querySelector(s).open;
    const compare = route === "/pricing#compare-plans" && "details.pricing-detailed-comparison";
    if (compare) assert.equal(await driver.evaluate(open, compare), true);
    const closed = disclosure && !(await driver.evaluate(open, disclosure));
    if (closed) {
      await driver.clickLink(disclosure + " > summary");
      assert.equal(await driver.evaluate(open, disclosure), true, selector);
    }
    let outputs = 0;
    const buttons = selector + " button[aria-pressed]";
    const active = (query) =>
      Array.from(document.querySelectorAll(query)).flatMap((button, i) =>
        button.getAttribute("aria-pressed") === "true" ? [i] : [],
      );
    const initial = await driver.evaluate(active, buttons);
    assert.equal(initial.length, 1, selector);
    const [start] = initial;
    const labels = await driver.evaluate(
      (query) =>
        Array.from(document.querySelectorAll(query), (button) =>
          (button.getAttribute("aria-label") || button.innerText).trim(),
        ),
      buttons,
    );
    assert.equal(labels.length, names.length, selector);
    for (const [i, name] of names.entries()) {
      assert.ok(
        labels[i].toLowerCase().includes(name.toLowerCase()),
        selector + " " + labels[i] + " expected " + name,
      );
    }
    const sampled = new Set();
    const presets = [];
    const checkOutput = async (index) => {
      const expected = expectedOutput(route, selector, index, names[index]);
      const deadline = Date.now() + 5000;
      // Wait only for the result of this input, never repeat the input.
      while (!(await driver.evaluate(groupOutput, expected))) {
        if (Date.now() >= deadline)
          throw Error("Wrong native output: " + route + " " + selector + " " + names[index]);
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      if (!sampled.has(index)) {
        await capture();
        if (selector === ".overview-image-options") {
          const link = ".overview-image-download";
          const image = await driver.evaluate(() => ({
            name: document
              .querySelector('.overview-image-options [aria-pressed="true"]')
              .textContent.trim(),
            source: document.querySelector(".overview-image-stage img").src,
            filename: document.querySelector(".overview-image-download").download,
          }));
          presets[index] = { ...image, ...(await interceptLink(driver, link, image.source)) };
        }
        sampled.add(index);
      }
      outputs++;
    };
    await checkOutput(start);
    const select = async (index) => {
      const target = await driver.evaluate(
        ({ query, index }) => {
          const node = document.querySelectorAll(query)[index];
          node.dataset.qaChoice = "selected";
          return query + '[data-qa-choice="selected"]';
        },
        { query: buttons, index },
      );
      try {
        await driver.clickLink(target);
        assert.deepEqual(
          await driver.evaluate(active, buttons),
          [index],
          selector + " " + names[index],
        );
        await checkOutput(index);
      } finally {
        await driver.evaluate(
          (s) =>
            document.querySelectorAll(s).forEach((node) => node.removeAttribute("data-qa-choice")),
          target,
        );
      }
    };
    const pairs = [],
      sequences = [];
    let from = start;
    for (const to of transitions(names.length, start)) {
      await select(to);
      pairs.push([from, to]);
      from = to;
    }
    assert.equal(from, start);
    const history = [];
    for (const to of triples(names.length, start)) {
      await select(to);
      history.push(to);
      if (history.length === 3) {
        sequences.push([...history]);
        history.shift();
      }
    }
    assert.deepEqual(history, [start, start]);
    assert.equal(new Set(pairs.map(String)).size, names.length ** 2);
    assert.equal(new Set(sequences.map(String)).size, names.length ** 3);
    const returns = [],
      alternating = [];
    for (const path of switchbacks(names.length)) {
      for (const next of path) await select(next);
      returns.push(path);
      const trace = await extendSwitchback(path, select);
      if (trace) alternating.push(trace);
    }
    await select(start);
    if (closed) {
      await driver.clickLink(disclosure + " > summary");
      assert.equal(await driver.evaluate(open, disclosure), false, selector);
    }
    let comparisonRestored;
    if (compare) {
      if (!(await driver.evaluate(open, compare))) await driver.clickLink(compare + " > summary");
      comparisonRestored = await driver.evaluate(
        (s) =>
          document.querySelector(s).open &&
          !!document.querySelector(s + " .pricing-detail-feature")?.getClientRects().length,
        compare,
      );
      assert.equal(comparisonRestored, true);
    }
    if (selector === ".overview-image-options") verifyPresets(presets);
    rows.push({
      selector,
      names,
      pairs,
      sequences,
      returns,
      alternating,
      outputs,
      comparisonRestored,
      presets,
    });
  }
  return rows;
}
