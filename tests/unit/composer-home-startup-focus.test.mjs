import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile(
  "ChatInput.tsx",
  readFileSync("src/components/ChatInput.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let effect;
function visit(node) {
  if (
    ts.isCallExpression(node) &&
    node.expression.getText(source) === "useEffect" &&
    node.arguments[1]?.getText(source) === "[focusOnHomeStartup]"
  )
    effect = node.arguments[0].getText(source);
  ts.forEachChild(node, visit);
}
visit(source);
assert.ok(effect);
const script = ts.transpileModule(`globalThis.run = ${effect};`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture({ gate = true, eligible = true, desktop = false } = {}) {
  const listeners = new Map();
  const body = {};
  const focused = [];
  const document = {
    body,
    activeElement: body,
    visibilityState: "visible",
    querySelector: () => (gate ? {} : null),
  };
  const input = {
    disabled: false,
    focus(options) {
      focused.push(options.preventScroll);
      document.activeElement = this;
    },
  };
  const context = {
    URL,
    focusOnHomeStartup: eligible,
    handledHomeStartupFocus: false,
    ref: { current: input },
    document,
    performance: { getEntriesByType: () => [{ name: "https://local.invalid/", type: "navigate" }] },
    window: {
      location: { pathname: "/" },
      matchMedia: () => ({ matches: !desktop }),
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name, callback) => {
        if (listeners.get(name) === callback) listeners.delete(name);
      },
    },
  };
  vm.runInNewContext(script, context);
  return {
    context,
    document,
    focused,
    listeners,
    mount: () => context.run(),
    ready: () => {
      gate = false;
      listeners.get("kova-auth-surface-ready")?.();
    },
  };
}

test("the first home focus waits for the native auth gate and runs exactly once", () => {
  const f = fixture();
  const unmount = f.mount();
  assert.equal(f.context.handledHomeStartupFocus, false);
  assert.deepEqual(f.focused, []);
  f.ready();
  f.ready();
  assert.equal(f.context.handledHomeStartupFocus, true);
  assert.deepEqual(f.focused, [true]);
  unmount();
  assert.equal(f.listeners.size, 0);
});

test("a ready event cannot steal focus from a user who already selected a control", () => {
  const f = fixture();
  f.mount();
  f.document.activeElement = {};
  f.ready();
  assert.deepEqual(f.focused, []);
});

test("desktop and saved-chat startup do not autofocus", () => {
  for (const options of [{ desktop: true }, { eligible: false }]) {
    const f = fixture(options);
    f.mount();
    f.ready();
    assert.deepEqual(f.focused, []);
  }
});

test("an already ready mobile home focuses immediately", () => {
  const f = fixture({ gate: false });
  f.mount();
  assert.deepEqual(f.focused, [true]);
});

test("unmount before authority resolution cannot focus the departing input", () => {
  const f = fixture();
  f.mount()();
  f.ready();
  assert.deepEqual(f.focused, []);
});
