import assert from "node:assert/strict";
import { verifySpeech } from "./speech.mjs";

export function inventory() {
  const stops = [...document.querySelectorAll("main *")].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled") &&
      !el.closest("[inert]") &&
      el.getClientRects().length &&
      getComputedStyle(el).visibility === "visible",
  );
  return { stops, visited: new Set() };
}

export function verifyTraversal({ count, controls }) {
  assert.ok(Number.isInteger(count) && count >= 0);
  assert.equal(controls.length, count);
  const seen = new Set();
  for (const { index, name, speech } of controls) {
    assert.ok(Number.isInteger(index) && index >= 0 && index < count);
    assert.ok(!seen.has(index), "Repeated tab stop");
    seen.add(index);
    verifySpeech(speech, name);
  }
}

export async function traverse(page, evidence, advance) {
  const handle = await page.evaluateHandle(inventory);
  try {
    const count = await handle.evaluate(({ stops }) => stops.length);
    const controls = [];
    evidence.traversal = { count, controls };
    while (controls.length < count) {
      const index = await handle.evaluate(({ stops, visited }) => {
        const active = document.activeElement;
        if (!active || active === document.body || visited.has(active))
          throw Error("Focus lost or trapped before reaching every main control");
        visited.add(active);
        return stops.indexOf(active);
      });
      const stop = await advance(index, controls.length + 1 < count || index < 0);
      if (index >= 0) controls.push({ index, ...stop });
    }
    verifyTraversal(evidence.traversal);
  } finally {
    await handle.dispose();
  }
}
