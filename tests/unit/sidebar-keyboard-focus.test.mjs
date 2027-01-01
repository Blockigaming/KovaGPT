import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync("src/lib/sidebar-keyboard-focus.ts", "utf8");
const compiled = ts.transpileModule(
  source.replace("export function", "function") + "\nreturn focusReopenedSidebar;",
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText;

function fixture({ initiallyReady = false } = {}) {
  let next = 0;
  let now = 0;
  let visible = initiallyReady;
  let inert = !initiallyReady;
  let accepts = true;
  const frames = new Map();
  const listeners = new Map();
  class Element {
    isConnected = true;
    closest() {
      return this === target && inert ? {} : null;
    }
    getClientRects() {
      return visible ? [{}] : [];
    }
    focus() {
      if (!accepts || inert || !visible) return;
      document.activeElement = this;
      dispatch("focusin", { target: this });
    }
  }
  const trigger = new Element();
  const target = new Element();
  const other = new Element();
  const body = new Element();
  const html = new Element();
  const dispatch = (name, event = {}) => {
    for (const callback of [...(listeners.get(name) ?? [])]) callback(event);
  };
  const document = {
    body,
    documentElement: html,
    activeElement: trigger,
    querySelector: () => target,
    addEventListener(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
    },
    removeEventListener(name, callback) {
      listeners.get(name)?.delete(callback);
    },
  };
  const dependencies = {
    document,
    Element,
    performance: { now: () => now },
    requestAnimationFrame(callback) {
      frames.set(++next, callback);
      return next;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
    getComputedStyle: () => ({ visibility: visible ? "visible" : "hidden" }),
  };
  const focusReopenedSidebar = new Function(...Object.keys(dependencies), compiled)(
    ...Object.values(dependencies),
  );
  const cancel = focusReopenedSidebar(trigger, () => target);
  return {
    document,
    trigger,
    target,
    other,
    html,
    frames,
    listeners,
    dispatch,
    cancel,
    ready() {
      visible = true;
      inert = false;
    },
    refuse() {
      accepts = false;
    },
    tick(ms = 16) {
      now += ms;
      for (const [id, callback] of [...frames]) {
        frames.delete(id);
        callback();
      }
    },
  };
}

test("keyboard handoff focuses an already interactive control before the next paint", () => {
  const f = fixture({ initiallyReady: true });
  assert.equal(f.document.activeElement, f.target);
  assert.equal(f.frames.size, 1);
  f.tick();
  assert.equal(f.document.activeElement, f.target);
  f.tick(501);
  assert.equal(f.frames.size, 0);
  assert.ok([...f.listeners.values()].every((entries) => entries.size === 0));
});

test("keyboard handoff waits for visibility and accepts the document element fallback", () => {
  const f = fixture();
  f.tick();
  assert.equal(f.document.activeElement, f.trigger);
  f.document.activeElement = f.html;
  f.tick();
  f.ready();
  f.tick();
  assert.equal(f.document.activeElement, f.target);
  assert.equal(f.frames.size, 1);
  f.tick();
  assert.equal(f.document.activeElement, f.target);
  f.tick(501);
  assert.equal(f.frames.size, 0);
  assert.ok([...f.listeners.values()].every((entries) => entries.size === 0));
});

test("new pointer or keyboard input cancels pending handoff", () => {
  for (const event of ["pointerdown", "keydown"]) {
    const f = fixture();
    const stale = [...f.frames.values()][0];
    f.dispatch(event);
    f.ready();
    stale();
    f.tick();
    assert.equal(f.document.activeElement, f.trigger);
    assert.equal(f.frames.size, 0);
  }
});

test("new focus owner is preserved", () => {
  const f = fixture();
  f.document.activeElement = f.other;
  f.dispatch("focusin", { target: f.other });
  f.ready();
  f.tick();
  assert.equal(f.document.activeElement, f.other);
  assert.equal(f.frames.size, 0);
});

test("cleanup prevents stale callbacks and focus attempts remain bounded", () => {
  const f = fixture();
  const stale = [...f.frames.values()][0];
  f.cancel();
  f.ready();
  stale();
  assert.equal(f.document.activeElement, f.trigger);
  const timed = fixture();
  timed.ready();
  timed.refuse();
  timed.tick(501);
  assert.equal(timed.frames.size, 0);
  const bounded = fixture();
  for (let index = 0; index < 80; index++) bounded.tick(0);
  assert.equal(bounded.frames.size, 0);
});

test("keyboard handoff recovers focus lost to the body during the opening commit", () => {
  const f = fixture({ initiallyReady: true });
  assert.equal(f.document.activeElement, f.target);
  f.tick(16);
  f.tick(16);
  f.document.activeElement = f.document.body;
  f.tick(7);
  assert.equal(f.document.activeElement, f.target);
  f.tick(501);
  assert.equal(f.frames.size, 0);
  assert.ok([...f.listeners.values()].every((entries) => entries.size === 0));
});

test("the post-commit check never overrides new input or a new focus owner", () => {
  for (const input of ["pointerdown", "keydown", "focusin"]) {
    const f = fixture({ initiallyReady: true });
    f.document.activeElement = input === "focusin" ? f.other : f.document.body;
    f.dispatch(input, { target: f.document.activeElement });
    f.tick();
    assert.equal(f.document.activeElement, input === "focusin" ? f.other : f.document.body);
    assert.equal(f.frames.size, 0);
  }
});
