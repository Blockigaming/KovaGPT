import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const compiled = ts.transpileModule(readFileSync("src/lib/chat-notice-layout.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { createChatNoticeLayoutController: controller } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`
);

class TrackedTarget extends EventTarget {
  listeners = [];
  addEventListener(type, listener, options) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    this.listeners.push({ type, listener, capture });
    super.addEventListener(type, listener, { capture });
  }
  removeEventListener(type, listener, options) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    this.listeners = this.listeners.filter(
      (entry) => entry.type !== type || entry.listener !== listener || entry.capture !== capture,
    );
    super.removeEventListener(type, listener, { capture });
  }
}

// Native EventTarget dispatch with deterministic tasks and a small style/layout
// adapter. The browser regression checks real box geometry and native activation.
function fixture(initialHeight = 0, initialStyles = {}) {
  const main = new TrackedTarget();
  const window = new TrackedTarget();
  const document = new TrackedTarget();
  document.defaultView = window;
  document.visibilityState = "visible";
  const tasks = new Map();
  let nextTask = 0;
  window.setTimeout = (callback, delay) => {
    assert.equal(delay, 0, "release must be queued in a subsequent task");
    const id = ++nextTask;
    tasks.set(id, callback);
    return id;
  };
  window.clearTimeout = (id) => tasks.delete(id);
  const styles = new Map(
    Object.entries(initialStyles).map(([property, value]) => [
      property,
      typeof value === "string" ? { value, priority: "" } : value,
    ]),
  );
  let writes = 0;
  const style = {
    getPropertyValue(property) {
      return styles.get(property)?.value ?? "";
    },
    getPropertyPriority(property) {
      return styles.get(property)?.priority ?? "";
    },
    setProperty(property, value, priority = "") {
      writes++;
      styles.set(property, { value, priority });
    },
    removeProperty(property) {
      writes++;
      const previous = this.getPropertyValue(property);
      styles.delete(property);
      return previous;
    },
  };
  let content = { id: "initial", height: initialHeight };
  const frame = {
    style,
    ownerDocument: document,
    closest(selector) {
      assert.equal(selector, "main");
      return main;
    },
    getBoundingClientRect() {
      const height = style.getPropertyValue("height");
      return { height: height.endsWith("px") ? Number.parseFloat(height) : content.height };
    },
  };
  function emit(target, type, values = {}) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, {
      pointerId: 7,
      isPrimary: true,
      button: 0,
      relatedTarget: null,
      ...values,
    });
    target.dispatchEvent(event);
    return event;
  }
  return {
    main,
    window,
    document,
    frame,
    tasks,
    emit,
    down(values) {
      return emit(main, "pointerdown", values);
    },
    up(values) {
      return emit(window, "pointerup", values);
    },
    height() {
      return frame.getBoundingClientRect().height;
    },
    replace(id, height) {
      content = { id, height };
    },
    content() {
      return content;
    },
    styles() {
      return Object.fromEntries([...styles].sort(([a], [b]) => a.localeCompare(b)));
    },
    writes() {
      return writes;
    },
    flush() {
      const pending = [...tasks.values()];
      tasks.clear();
      for (const callback of pending) callback();
    },
    listenerCount() {
      return main.listeners.length + window.listeners.length + document.listeners.length;
    },
  };
}

test("an initially empty notice region holds 0px until native click has finished", async () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down();
  f.replace("history", 52);
  assert.deepEqual(f.content(), { id: "history", height: 52 }, "child state updates immediately");
  assert.equal(f.height(), 0);
  assert.equal(f.frame.style.getPropertyValue("overflow-y"), "hidden");
  f.up();
  await Promise.resolve();
  assert.equal(f.height(), 0, "a microtask must not release the press geometry");
  let clicked = false;
  f.main.addEventListener("click", () => {
    clicked = true;
    assert.equal(f.height(), 0, "the control still occupies its pressed position during click");
  });
  f.emit(f.main, "click");
  assert.equal(clicked, true);
  assert.equal(f.height(), 0);
  f.flush();
  assert.equal(f.height(), 52);
  assert.deepEqual(f.styles(), {});
  guard.dispose();
});

for (const [description, nextHeight] of [
  ["removal", 0],
  ["replacement", 88],
]) {
  test(`notice ${description} updates its content while preserving the pressed height`, () => {
    const f = fixture(52);
    const guard = controller(f.frame);
    f.down();
    f.replace("new-account-state", nextHeight);
    assert.deepEqual(f.content(), { id: "new-account-state", height: nextHeight });
    assert.equal(f.height(), 52);
    f.up();
    f.flush();
    assert.equal(f.height(), nextHeight);
    guard.dispose();
  });
}

test("restoration preserves inline values, priorities, and unrelated style updates", () => {
  const f = fixture(61.5, {
    height: { value: "auto", priority: "important" },
    "min-height": "12px",
    "max-height": "80vh",
    "box-sizing": "content-box",
    "overflow-x": { value: "clip", priority: "important" },
    "overflow-y": "scroll",
    "flex-shrink": "1",
    color: "purple",
  });
  const before = f.styles();
  const guard = controller(f.frame);
  f.down();
  assert.equal(f.frame.style.getPropertyValue("height"), "61.5px");
  assert.equal(f.frame.style.getPropertyValue("box-sizing"), "border-box");
  assert.equal(f.frame.style.getPropertyValue("flex-shrink"), "0");
  f.frame.style.setProperty("color", "green");
  f.up();
  f.flush();
  assert.deepEqual(f.styles(), { ...before, color: { value: "green", priority: "" } });
  const restoredWrites = f.writes();
  f.flush();
  guard.dispose();
  guard.dispose();
  assert.equal(f.writes(), restoredWrites, "duplicate release and disposal do not rewrite styles");
});

test("secondary buttons, secondary pointers, and presses outside the owning main are ignored", () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down({ button: 2 });
  f.down({ isPrimary: false });
  f.emit(new EventTarget(), "pointerdown");
  f.replace("notice", 52);
  assert.equal(f.height(), 52);
  assert.equal(f.writes(), 0);
  assert.equal(f.tasks.size, 0);
  guard.dispose();
});

test("an active pointer keeps ownership when unrelated pointer events arrive", () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down({ pointerId: 7 });
  f.replace("notice", 52);
  f.down({ pointerId: 9, isPrimary: true });
  f.up({ pointerId: 9 });
  f.emit(f.window, "pointercancel", { pointerId: 9 });
  f.emit(f.window, "pointerout", { pointerId: 9 });
  f.emit(f.main, "pointerleave", { pointerId: 9 });
  assert.equal(f.height(), 0);
  assert.equal(f.tasks.size, 0);
  f.up({ pointerId: 7 });
  assert.equal(f.tasks.size, 1);
  f.flush();
  assert.equal(f.height(), 52);
  guard.dispose();
});

test("touch boundary events after pointerup retain the hold through its compatibility click", () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down();
  f.replace("notice", 52);
  f.up();
  f.emit(f.window, "pointerout");
  f.emit(f.main, "pointerleave");
  f.emit(f.main, "lostpointercapture");
  assert.equal(f.height(), 0);
  f.emit(f.main, "click");
  assert.equal(f.height(), 0);
  f.flush();
  assert.equal(f.height(), 52);
  guard.dispose();
});

const cancellationCases = [
  ["pointer cancellation", (f) => f.emit(f.window, "pointercancel")],
  ["window blur", (f) => f.emit(f.window, "blur")],
  ["page exit", (f) => f.emit(f.window, "pagehide")],
  ["leaving main during the press", (f) => f.emit(f.main, "pointerleave")],
  ["leaving the window during the press", (f) => f.emit(f.window, "pointerout")],
  [
    "hidden document",
    (f) => {
      f.document.visibilityState = "hidden";
      f.emit(f.document, "visibilitychange");
    },
  ],
];
for (const [description, cancel] of cancellationCases) {
  test(`${description} restores the notice and permits a subsequent press`, () => {
    const f = fixture();
    const guard = controller(f.frame);
    f.down();
    f.replace("notice", 52);
    cancel(f);
    assert.equal(f.height(), 52);
    assert.deepEqual(f.styles(), {});
    assert.equal(f.tasks.size, 0);
    f.down({ pointerId: 8 });
    f.replace("replacement", 80);
    assert.equal(f.height(), 52);
    f.up({ pointerId: 8 });
    f.flush();
    assert.equal(f.height(), 80);
    guard.dispose();
  });
}

test("movement within the document and ordinary focus changes do not end a press", () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down();
  f.replace("notice", 52);
  f.emit(f.window, "pointerout", { relatedTarget: f.main });
  f.emit(f.document, "visibilitychange");
  f.emit(f.main, "blur");
  assert.equal(f.height(), 0);
  assert.equal(f.window.listeners.find(({ type }) => type === "blur").capture, false);
  assert.equal(f.main.listeners.find(({ type }) => type === "pointerleave").capture, false);
  assert.equal(f.main.listeners.find(({ type }) => type === "pointerdown").capture, true);
  guard.dispose();
});

test("a new press before the release task retains the first style snapshot and ignores stale work", () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down({ pointerId: 7 });
  f.replace("notice", 52);
  f.up({ pointerId: 7 });
  const staleRelease = [...f.tasks.values()][0];
  f.down({ pointerId: 8 });
  assert.equal(f.tasks.size, 0);
  f.replace("replacement", 80);
  staleRelease();
  assert.equal(f.height(), 0);
  f.up({ pointerId: 8 });
  staleRelease();
  assert.equal(f.height(), 0);
  assert.equal(f.tasks.size, 1);
  f.flush();
  assert.equal(f.height(), 80);
  assert.deepEqual(f.styles(), {});
  guard.dispose();
});

test("disposing an active scope restores styles and removes every listener", () => {
  const f = fixture();
  const guard = controller(f.frame);
  f.down();
  f.replace("notice", 52);
  guard.dispose();
  assert.equal(f.height(), 52);
  assert.equal(f.listenerCount(), 0);
  assert.equal(f.tasks.size, 0);
  const restoredWrites = f.writes();
  guard.dispose();
  f.down();
  f.up();
  assert.equal(f.writes(), restoredWrites);
  assert.equal(f.tasks.size, 0);
});

test("a scope change clears pending release without affecting the new scope's press", () => {
  const f = fixture();
  const firstScope = controller(f.frame);
  f.down();
  f.replace("first-account-notice", 52);
  f.up();
  const staleRelease = [...f.tasks.values()][0];
  firstScope.dispose();
  assert.equal(f.tasks.size, 0);
  assert.equal(f.listenerCount(), 0);
  assert.equal(f.height(), 52);
  const secondScope = controller(f.frame);
  f.down({ pointerId: 8 });
  f.replace("second-account-notice", 96);
  staleRelease();
  assert.equal(f.height(), 52);
  assert.deepEqual(f.content(), { id: "second-account-notice", height: 96 });
  f.up({ pointerId: 8 });
  f.flush();
  assert.equal(f.height(), 96);
  secondScope.dispose();
  assert.equal(f.listenerCount(), 0);
});
