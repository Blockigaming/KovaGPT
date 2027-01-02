import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

const email = "#support-email";
const message = "#support-message";
const send = '#support-form button[type="submit"]';
const reset = '#support-form [role="status"] button';
const address = "qa@example.invalid";
const draft = "Local browser test of the support form.";
const help = "http://127.0.0.1:4189/help";

// Serialized into one signed-out preview document. The transport never forwards
// a request, even if the app uses an unexpected method or URL.
export function installSupportFixture() {
  if (location.href !== "http://127.0.0.1:4189/help" || window.__qaSupport)
    throw Error("Expected a new local Help page");
  const original = window.fetch;
  const root = document.querySelector("#support-form");
  if (!root?.querySelector("form")) throw Error("Missing support form");
  const state = { calls: [], presses: [], inputs: [], duplicates: [], release: null };
  const listen = (e) => {
    if (!e.composedPath().includes(root)) return;
    const el = e.target;
    if (e.type === "submit") e.preventDefault();
    if (e.type === "input") state.inputs.push([el.id, e.isTrusted]);
    if (e.type === "keydown" && e.key === "Enter")
      state.duplicates.push([el.id, e.isTrusted, state.release !== null, state.calls.length]);
    if (e.type === "pointerdown" || e.type === "click") {
      const button = el.closest("button");
      if (!button) return;
      state.presses.push([
        e.type,
        button.textContent.trim(),
        e.isTrusted,
        e.type === "pointerdown" ? e.pointerType : "",
      ]);
    }
  };
  const events = ["submit", "input", "keydown", "pointerdown", "click"];
  for (const event of events) document.addEventListener(event, listen, true);
  const mock = async (url, init) => {
    const endpoint = new URL(url instanceof Request ? url.url : url, location.href);
    if (endpoint.href !== location.origin + "/api/public/help-submit" || init?.method !== "POST")
      throw Error("Unexpected request during local support fixture");
    const { email, message, variant, website, url: source } = JSON.parse(init.body);
    const status = [400, 429, 200, 503][state.calls.length] ?? 500;
    state.calls.push({ email, message, variant, website, source, status });
    if (state.calls.length === 1)
      await new Promise((resolve) => {
        state.release = resolve;
      });
    return Response.json({ success: status === 200 }, { status });
  };
  state.restore = () => {
    if (state.release) state.release();
    for (const event of events) document.removeEventListener(event, listen, true);
    window.fetch = original;
    delete window.__qaSupport;
  };
  window.__qaSupport = state;
  window.fetch = mock;
  if (window.fetch !== mock) throw Error("Unmocked support request");
}

// Assert the expected DOM and call count after each actual input. The records
// distinguish local validation, retryable failure and ambiguous delivery.
function snapshot(stage) {
  const root = document.querySelector("#support-form");
  const query = (selector) => root.querySelector(selector);
  const visible = (el) =>
    Boolean(el?.getClientRects().length && getComputedStyle(el).visibility === "visible");
  const input = query("#support-email");
  const message = query("#support-message");
  const send = query('button[type="submit"]');
  const alert = query('div[role="alert"]');
  const status = query('[role="status"]');
  const form = window.__qaSupport;
  const record = { stage, calls: form.calls.length };
  if (stage === "accepted") {
    return {
      ...record,
      accepted:
        visible(status) &&
        status.textContent.includes("Request accepted") &&
        status.textContent.includes("qa@example.invalid"),
      reset: visible(status?.querySelector("button")),
    };
  }
  if (!input || !message || !send) return null;
  Object.assign(record, { email: input.value, message: message.value, disabled: send.disabled });
  if (stage === "invalid" || stage === "empty") {
    const field = stage === "invalid" ? input : message;
    const error = query("#" + field.id + "-error");
    record.focus = document.activeElement === field;
    record.feedback =
      visible(error) &&
      field.getAttribute("aria-invalid") === "true" &&
      error.textContent.includes(
        stage === "invalid" ? "Enter a valid email address" : "Write a message before sending",
      );
  } else if (stage === "pending" || stage === "duplicate") {
    record.pending =
      visible(status) &&
      status.textContent.includes("Waiting for confirmation") &&
      form.release !== null;
  } else if (stage === "reset") {
    record.cleared = !alert && !query("#support-message-error");
  } else {
    record.feedback =
      visible(alert) &&
      alert.textContent.includes(
        {
          bad: "Support did not accept",
          limit: "Too many support requests",
          uncertain: "no automatic retry",
        }[stage],
      ) &&
      alert.textContent.includes("Your message is still here");
  }
  return record;
}

export function expectedNativeSupport(route, pointer) {
  if (route !== "/help") return null;
  assert.ok(["mouse", "touch"].includes(pointer));
  const row = (stage, calls, extra = {}) => ({
    stage,
    calls,
    email: address,
    message: draft,
    disabled: false,
    ...extra,
  });
  return {
    steps: [
      row("invalid", 0, { email: "qa", message: "", focus: true, feedback: true }),
      row("empty", 0, { message: "", focus: true, feedback: true }),
      row("pending", 1, { disabled: true, pending: true }),
      row("duplicate", 1, { disabled: true, pending: true }),
      row("bad", 1, { feedback: true }),
      row("limit", 2, { feedback: true }),
      { stage: "accepted", calls: 3, accepted: true, reset: true },
      row("reset", 3, { message: "", cleared: true }),
      row("uncertain", 4, { disabled: true, feedback: true }),
    ],
    calls: [400, 429, 200, 503].map((status) => ({
      email: address,
      message: draft,
      variant: "help",
      website: "",
      source: help,
      status,
    })),
    presses: Array.from({ length: 7 }, (_, i) =>
      i === 5 ? "Send another message" : "Send message",
    ).flatMap((label) => [
      ["pointerdown", label, true, pointer],
      ["click", label, true, ""],
    ]),
    duplicates: [["support-email", true, true, 1]],
    typed: ["support-email", "support-email", "support-message", "support-message"],
  };
}
export function verifyNativeSupport(record, route, pointer) {
  assert.deepEqual(
    record,
    expectedNativeSupport(route, pointer),
    "Missing or invalid native support proof",
  );
}

export async function nativeSupport(driver, route, pointer) {
  if (route !== "/help") return null;
  const expected = expectedNativeSupport(route, pointer);
  const steps = [],
    typed = [];
  const step = async () => {
    const target = expected.steps[steps.length];
    let observed;
    const deadline = Date.now() + 5000;
    do {
      observed = await driver.evaluate(snapshot, target.stage);
      if (isDeepStrictEqual(observed, target)) break;
      await sleep(80);
    } while (Date.now() < deadline);
    assert.deepEqual(observed, target);
    steps.push(observed);
  };
  const type = async (selector, value) => {
    await driver.type(selector, value);
    const events = await driver.evaluate(() => window.__qaSupport.inputs.splice(0));
    assert.ok(
      events.length &&
        events.every(([id, trusted]) => id === selector.slice(1) && trusted === true),
      "Expected trusted text input on " + selector,
    );
    typed.push(events[0][0]);
  };
  const press = async (selector = send) => {
    await driver.clickLink(selector);
    await step();
  };
  await driver.evaluate(installSupportFixture);
  try {
    await (driver.clickField ?? driver.clickLink)(email);
    await type(email, "qa");
    await press();
    await type(email, "@example.invalid");
    await press();
    await type(message, draft);
    await press();
    await (driver.clickField ?? driver.clickLink)(email);
    await driver.enter();
    await step();
    await driver.evaluate(() => {
      const state = window.__qaSupport;
      state.release();
      state.release = null;
    });
    await step();
    await press();
    await press();
    await press(reset);
    await type(message, draft);
    await press();
    const report = await driver.evaluate(() => {
      const { calls, presses, duplicates } = window.__qaSupport;
      return { calls, presses, duplicates };
    });
    const result = { steps, typed, ...report };
    verifyNativeSupport(result, route, pointer);
    return result;
  } finally {
    await driver.evaluate(() => window.__qaSupport.restore());
  }
}
