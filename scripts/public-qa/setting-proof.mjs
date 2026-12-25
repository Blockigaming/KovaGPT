import { expectedSecondary } from "./secondary-controls.mjs";
import assert from "node:assert/strict";
import { groups, mainTargets } from "./paths.mjs";
import { artworkSummary } from "./coverage.mjs";

const origin = "http://127.0.0.1:4189";
export function pageLinks(route) {
  return mainTargets[route].filter((value) => /^(\/|#|mailto:|kovagpt:)/.test(value));
}

export function requireDestinations(links, route) {
  for (const target of pageLinks(route)) {
    const href = new URL(target, origin + route).href;
    assert.ok(
      links.some((item) => item.href === href && item.trusted && item.intercepted && item.onTarget),
      route + " missing trusted activation of " + target,
    );
  }
}

export function verifyChoices(choices, route, methods) {
  const required = (groups[route] ?? []).flatMap(([selector, names]) =>
    methods.flatMap((method) => names.map((label) => [selector, method, label])),
  );
  assert.deepEqual(
    choices.map(({ selector, method, label }) => JSON.stringify([selector, method, label])).sort(),
    required.map((row) => JSON.stringify(row)).sort(),
    "Missing, duplicate or unexpected selection on " + route,
  );
  for (const { method, trace, label } of choices) {
    assert.equal(trace.source, method);
    assert.equal(trace.clicked, true);
    assert.equal(trace.frames.length, 3);
    let previous = -1;
    for (const [time, width, height, visible, overflow] of trace.frames) {
      assert.ok(
        Number.isFinite(time) && time > previous,
        "Nonconsecutive frame times for " + label,
      );
      previous = time;
      assert.ok(
        Number.isFinite(width) &&
          Number.isFinite(height) &&
          width > 0 &&
          height > 0 &&
          visible === true,
        "Hidden control during transition: " + label,
      );
      assert.ok(
        Number.isFinite(overflow) && overflow <= 1,
        "Page overflow while activating " + label,
      );
    }
  }
}

// Recompute requirements from the planned case, independently of browser discovery.
export function verifySetting(
  proof,
  route,
  { methods, width, height, dpr, font, theme, motion, mode },
) {
  assert.equal(proof.samples.length, 2);
  for (const sample of proof.samples) {
    assert.equal(sample.width, width);
    assert.equal(sample.height, height);
    assert.ok(Math.abs(sample.dpr - dpr) < 0.005);
    assert.ok(Math.abs(sample.font - font) < 0.05);
    assert.equal(sample.dark, theme === "dark");
    assert.equal(sample.reduced, motion === "reduced");
    assert.equal(sample.more, mode === "more");
    assert.equal(sample.forced, mode === "forced");
    assert.equal(sample.path, route.split("#")[0]);
    assert.ok(Number.isFinite(sample.overflow) && sample.overflow <= 1);
    assert.equal(sample.comparison, route === "/pricing#compare-plans");
  }
  assert.deepEqual(
    proof.inputs.map((item) => item.method),
    methods,
  );
  for (const input of proof.inputs) {
    assert.deepEqual(input.skip, { focused: true, position: "fixed", visible: true });
    assert.deepEqual(input.secondary, expectedSecondary(route, width));
    requireDestinations(input.links, route);
    assert.equal(input.links.length, pageLinks(route).length);
    const expected = route === "/" ? "sign-in focus" : width < 1024 ? "menu" : "home link";
    assert.equal(input.header, expected);
    assert.equal(input.support, route === "/contact-support");
  }
  verifyChoices(proof.choices, route, methods);
  assert.deepEqual(proof.review, artworkSummary(proof.images, route));
  for (const img of proof.images) assert.ok(Math.abs(img.dpr - dpr) < 0.005);
}
