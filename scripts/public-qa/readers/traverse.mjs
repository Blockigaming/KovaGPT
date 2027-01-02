import { JSON_SCHEMA, load } from "js-yaml";
import assert from "node:assert/strict";
import { verifySpeech } from "./speech.mjs";

// Playwright serializes summary nodes as text and quotes YAML keys with colons.
// The caller must still verify this exact name against the browser and OS speech.
export function snapshotName(snapshot) {
  const [root] = load(snapshot, { schema: JSON_SCHEMA }) ?? [];
  if (typeof root?.text === "string" && root.text.trim()) return root.text.trim();
  const key = typeof root === "string" ? root : Object.keys(root ?? {})[0];
  const match = key?.match(/^[\w-]+ "(.+?)"(?:$| \[)/u);
  assert.ok(match, "Expected a named focused control, found " + snapshot.slice(0, 240));
  return match[1];
}

export function inventory() {
  const discover = (root) =>
    [...root.querySelectorAll("*")].filter(
      (el) =>
        el.tabIndex >= 0 &&
        !el.matches(":disabled") &&
        !el.closest("[inert]") &&
        el.getClientRects().length &&
        getComputedStyle(el).visibility === "visible",
    );
  const stops = [];
  const names = new Map();
  // A lazy example may replace its copy button after hydration. Match only
  // the same labeled action inside the same product card, never a footer twin.
  function register(el) {
    if (stops.includes(el)) return;
    const product = el.closest(".overview-replay")
      ? "conversation-example"
      : el.closest("[data-product]")?.getAttribute("data-product");
    if (product && el.matches("button.kova-response-copy-button[aria-label]")) {
      const key = JSON.stringify([product, el.getAttribute("aria-label")]);
      const earlier = names.get(key);
      if (earlier !== undefined && !stops[earlier].isConnected) {
        stops[earlier] = el;
        return;
      }
      names.set(key, stops.length);
    }
    stops.push(el);
  }
  for (const el of discover(document)) register(el);
  return { stops, discover, register, visited: new Set() };
}

export function verifyTraversal({ count, controls }) {
  assert.ok(Number.isInteger(count) && count > 0);
  assert.equal(controls.length, count);
  const seen = new Set();
  for (const { index, name, speech } of controls) {
    assert.ok(Number.isInteger(index) && index >= 0 && index < count);
    assert.ok(!seen.has(index), "Repeated tab stop");
    seen.add(index);
    verifySpeech(speech, name);
  }
}

// Browser-native media buttons share the same DOM focus host. Require speech
// from each child while the OS reader moves through the native control strip.
export async function leaveMedia(host, press) {
  const parts = [];
  for (let n = 0; n < 32; n++) {
    const phrases = await press();
    if (await host.evaluate((el) => document.activeElement !== el)) return { parts, next: phrases };
    assert.ok(
      phrases.some((s) => s.trim()),
      "Silent media control",
    );
    parts.push(phrases);
  }
  throw Error("Focus trapped in media controls");
}

export async function traverse(page, evidence, advance, openDisclosure) {
  const handle = await page.evaluateHandle(inventory);
  try {
    let count = await handle.evaluate(({ stops }) => stops.length);
    const controls = [];
    evidence.traversal = { count, controls };
    while (controls.length < count) {
      const index = await handle.evaluate(({ stops, visited, register }) => {
        const active = document.activeElement;
        if (!active || active === document.body || visited.has(active))
          throw Error("Focus lost or trapped before reaching every page control");
        visited.add(active);
        if (
          register &&
          active.matches("button.kova-response-copy-button") &&
          !stops.includes(active)
        )
          register(active);
        return stops.indexOf(active);
      });
      if (index >= count)
        evidence.traversal.count = count = await handle.evaluate(({ stops }) => stops.length);
      const disclosure =
        openDisclosure &&
        (await handle.evaluate(() =>
          document.activeElement.matches("details:not([open]) > summary"),
        ));
      if (disclosure) {
        await openDisclosure();
        const replay = page.locator(
          ".overview-example-disclosure[open] > :focus + * .overview-replay",
        );
        if (await replay.count()) {
          await replay.scrollIntoViewIfNeeded();
          await replay.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
              ),
          );
          await replay.locator(".kova-response-copy-button").waitFor({ state: "visible" });
        }
        count = await handle.evaluate(({ stops, discover, register }) => {
          const summary = document.activeElement;
          if (!summary.matches("details[open] > summary"))
            throw Error("Disclosure did not open with focus on its summary");
          for (const control of discover(summary.parentElement)) register(control);
          return stops.length;
        });
        evidence.traversal.count = count;
      }
      const stop = await advance(index, controls.length + 1 < count || index < 0);
      if (index >= 0) controls.push({ index, ...stop, opened: Boolean(disclosure) });
    }
    verifyTraversal(evidence.traversal);
  } finally {
    await handle.dispose();
  }
}
