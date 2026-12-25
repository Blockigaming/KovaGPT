import test from "node:test";
import assert from "node:assert/strict";
import {
  nativeSupport,
  expectedNativeSupport,
  verifyNativeSupport,
  installSupportFixture,
} from "../../scripts/public-qa/native-support.mjs";

test("Help requires all nine native form outcomes and evidence of trusted input", async () => {
  for (const pointer of ["mouse", "touch"]) {
    const valid = expectedNativeSupport("/help", pointer);
    verifyNativeSupport(valid, "/help", pointer);
    assert.equal(valid.steps.length, 9);
    assert.deepEqual(
      valid.calls.map((c) => c.status),
      [400, 429, 200, 503],
    );
    for (const mutate of [
      (s) => s.steps.shift(),
      (s) => (s.steps[0].focus = false),
      (s) => (s.steps[1].feedback = false),
      (s) => (s.steps[2].disabled = false),
      (s) => s.steps[3].calls++,
      (s) => (s.steps[4].message = ""),
      (s) => (s.steps[5].disabled = true),
      (s) => (s.steps[6].accepted = false),
      (s) => (s.steps[7].cleared = false),
      (s) => (s.steps[8].disabled = false),
      (s) => s.calls.reverse(),
      (s) => s.calls.pop(),
      (s) => (s.calls[0].website = "unexpected"),
      (s) => s.duplicates.pop(),
      (s) => (s.duplicates[0][2] = false),
      (s) => (s.presses[2][2] = false),
      (s) => (s.presses[0][3] = "pen"),
      (s) => s.typed.pop(),
    ]) {
      const altered = structuredClone(valid);
      mutate(altered);
      assert.throws(() => verifyNativeSupport(altered, "/help", pointer));
    }
    assert.throws(() => verifyNativeSupport(valid, "/terms", pointer));
    assert.equal(await nativeSupport(null, "/terms", pointer), null);
  }
});

test("Only the local Help document gets mock results and no request can reach the real transport", async () => {
  const setup = Function(
    "window",
    "document",
    "location",
    "return (" + installSupportFixture.toString() + ")()",
  );
  const root = { querySelector: (s) => (s === "form" ? {} : null) };
  const events = new Map();
  const document = {
    querySelector: (s) => (s === "#support-form" ? root : null),
    addEventListener: (event, fn) => events.set(event, fn),
    removeEventListener: (event, fn) => {
      assert.equal(events.get(event), fn);
      events.delete(event);
    },
  };
  let sent = 0;
  const original = () => sent++;
  const window = { fetch: original };
  for (const bad of [
    "http://127.0.0.1:4189/other",
    "https://example.invalid/help",
    "http://127.0.0.1:4189/help?x=1",
  ])
    assert.throws(() => setup(window, document, new URL(bad)), /new local Help page/);
  setup(window, document, new URL("http://127.0.0.1:4189/help"));
  const endpoint = "/api/public/help-submit";
  const init = { method: "POST", body: JSON.stringify({ variant: "help" }) };
  await assert.rejects(window.fetch("https://example.invalid" + endpoint, init));
  await assert.rejects(window.fetch(endpoint + "?live=1", init));
  await assert.rejects(window.fetch(endpoint, { ...init, method: "GET" }));
  assert.equal(window.__qaSupport.calls.length, 0);
  let pending = true;
  const first = window.fetch(endpoint, init).then((response) => {
    pending = false;
    return response;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pending, true);
  window.__qaSupport.release();
  assert.equal((await first).status, 400);
  for (const status of [429, 200, 503]) {
    const response = await window.fetch(endpoint, init);
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { success: status === 200 });
  }
  window.__qaSupport.restore();
  assert.equal(window.fetch, original);
  assert.equal(window.__qaSupport, undefined);
  assert.equal(events.size, 0);
  assert.equal(sent, 0);
});
