import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(
  readFileSync("src/components/auth/AppleSignInButton.tsx", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
).outputText;

function fixture({ available = true } = {}) {
  let hooks = [];
  let effects = [];
  let cursor = 0;
  let mounted = false;
  let dirty = false;
  let parentBusy = false;
  let releases = 0;
  let starts = 0;
  let staleWrites = 0;
  let tree;
  const native = [];
  const redirects = [];
  const errors = [];
  const jsx = (type, props) => ({ type, props });
  const dependencies = {
    react: {
      useState(initial) {
        const index = cursor++;
        const slot = (hooks[index] ??= { value: initial });
        return [
          slot.value,
          (value) => {
            if (!mounted || hooks[index] !== slot) staleWrites++;
            slot.value = value;
            dirty = true;
          },
        ];
      },
      useRef(initial) {
        const index = cursor++;
        return (hooks[index] ??= { current: initial });
      },
      useEffect(run) {
        const index = cursor++;
        if (!hooks[index]) {
          const slot = (hooks[index] = {});
          effects.push(() => {
            slot.cleanup = run();
          });
        }
      },
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "lucide-react": { Loader2: "spinner" },
    sonner: { toast: { error: (value) => errors.push(value) } },
    "@/lib/apple-sign-in-browser": {
      nativeAppleSignInBridge: () => ({}),
      startNativeAppleSignIn: (signal) =>
        new Promise((resolve, reject) => native.push({ signal, resolve, reject })),
    },
    "@/lib/oauth-session": { rememberPostAuthRedirect() {}, getSafePostAuthRedirect: () => "/" },
    "@/lib/utils": { cn: (...parts) => parts.filter(Boolean).join(" ") },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      assert.ok(name in dependencies, `Unexpected dependency ${name}`);
      return dependencies[name];
    },
    fetch: async () => Response.json({ available }),
    window: {
      location: {
        assign: (value) => redirects.push(value),
        replace: (value) => redirects.push(value),
      },
    },
    AbortController,
    AbortSignal,
    URLSearchParams,
    Error,
  });
  function render() {
    cursor = 0;
    dirty = false;
    tree = exports.AppleSignInButton({
      disabled: parentBusy,
      onStart: () => {
        if (parentBusy) return false;
        starts++;
        parentBusy = true;
        dirty = true;
        return true;
      },
      onEnd: () => {
        releases++;
        parentBusy = false;
        dirty = true;
      },
    });
    while (effects.length) effects.shift()();
  }
  async function flush() {
    for (let index = 0; index < 8; index++) {
      await new Promise((resolve) => setImmediate(resolve));
      if (mounted && dirty) render();
    }
  }
  return {
    native,
    redirects,
    errors,
    flush,
    get tree() {
      return tree;
    },
    get parentBusy() {
      return parentBusy;
    },
    get releases() {
      return releases;
    },
    get starts() {
      return starts;
    },
    get staleWrites() {
      return staleWrites;
    },
    mount() {
      hooks = [];
      effects = [];
      mounted = true;
      render();
    },
    unmount() {
      mounted = false;
      for (const hook of hooks) hook.cleanup?.();
    },
    press() {
      assert.equal(tree?.type, "button");
      tree.props.onClick();
    },
  };
}

test("Apple button stays hidden when deployment availability is false", async () => {
  const f = fixture({ available: false });
  f.mount();
  await f.flush();
  assert.equal(f.tree, null);
  assert.equal(f.starts, 0);
  assert.equal(f.native.length, 0);
});

test("repeated taps start only one Apple flow and cancellation releases the parent submit guard", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.press();
  f.press();
  await f.flush();
  assert.equal(f.native.length, 1);
  assert.equal(f.starts, 1);
  assert.equal(f.parentBusy, true);
  f.native[0].resolve({ status: "cancelled" });
  await f.flush();
  assert.equal(f.parentBusy, false);
  assert.equal(f.releases, 1);
  assert.equal(f.tree.props.disabled, false);
  assert.deepEqual(f.redirects, []);
});

test("closing and reopening the dialog releases its guard without letting late credentials affect a new attempt", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.press();
  await f.flush();
  const first = f.native[0];
  f.unmount();
  assert.equal(first.signal.aborted, true);
  assert.equal(f.parentBusy, false);
  assert.equal(f.releases, 1);
  f.mount();
  await f.flush();
  f.press();
  await f.flush();
  assert.equal(f.native.length, 2);
  assert.equal(f.parentBusy, true);
  first.resolve({ status: "signed-in" });
  await f.flush();
  assert.deepEqual(f.redirects, []);
  assert.equal(f.parentBusy, true);
  assert.equal(f.releases, 1);
  f.native[1].resolve({ status: "cancelled" });
  await f.flush();
  assert.equal(f.parentBusy, false);
  assert.equal(f.releases, 2);
  assert.equal(f.staleWrites, 0);
});

test("completed sign-in redirects once and failed native authorization releases the guard", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.press();
  f.native[0].resolve({ status: "signed-in" });
  await f.flush();
  assert.deepEqual(f.redirects, ["/"]);
  assert.equal(f.releases, 1);
  f.press();
  f.native[1].reject(new Error("apple_sign_in_failed"));
  await f.flush();
  assert.equal(f.parentBusy, false);
  assert.equal(f.releases, 2);
  assert.equal(f.errors.length, 1);
});
