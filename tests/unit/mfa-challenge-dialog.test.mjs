import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(
  readFileSync("src/components/auth/MfaChallengeDialog.tsx", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
).outputText;
const first = { user: { id: "owner-a" }, access_token: "session-a" };
const second = { user: { id: "owner-b" }, access_token: "session-b" };
const response = (owner = first) => ({
  data: {
    ...owner,
    access_token: owner.access_token + "-aal2",
    refresh_token: "refresh",
    expires_in: 3600,
    token_type: "bearer",
  },
  error: null,
});

function fixture({ delayFactors = false } = {}) {
  let hooks = [],
    effects = [],
    cursor = 0,
    mounted = false,
    dirty = false,
    staleWrites = 0;
  let tree,
    currentSession = first,
    props;
  const verifications = [],
    factorReads = [],
    accepted = [],
    cancelled = [];
  const jsx = (type, props) => ({ type, props });
  const dependencies = {
    react: {
      useCallback(callback) {
        const index = cursor++;
        return (hooks[index] ??= { value: callback }).value;
      },
      useState(initial) {
        const index = cursor++;
        const slot = (hooks[index] ??= { value: initial });
        return [
          slot.value,
          (value) => {
            if (!mounted || hooks[index] !== slot) staleWrites++;
            slot.value = typeof value === "function" ? value(slot.value) : value;
            dirty = true;
          },
        ];
      },
      useRef(initial) {
        return (hooks[cursor++] ??= { current: initial });
      },
      useEffect(run, deps) {
        const index = cursor++;
        const old = hooks[index];
        if (
          old &&
          deps.length === old.deps.length &&
          deps.every((value, i) => Object.is(value, old.deps[i]))
        )
          return;
        const slot = (hooks[index] = { deps });
        effects.push(() => {
          old?.cleanup?.();
          slot.cleanup = run();
        });
      },
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "lucide-react": { KeyRound: "key", Loader2: "spinner" },
    "@/integrations/supabase/client": {
      async resolveLegacyAuthContext() {
        return {
          assertCurrent() {},
          auth: {
            async getSession() {
              return { data: { session: currentSession }, error: null };
            },
            mfa: {
              async listFactors() {
                if (delayFactors)
                  return new Promise((resolve) =>
                    factorReads.push({ owner: currentSession.user.id, resolve }),
                  );
                return {
                  data: { totp: [{ id: "factor-" + currentSession.user.id }] },
                  error: null,
                };
              },
            },
          },
        };
      },
      verifyLegacyAuthMfa(context, input, signal) {
        assert.equal(typeof context.assertCurrent, "function");
        return new Promise((resolve, reject) =>
          verifications.push({ input, signal, resolve, reject }),
        );
      },
    },
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/input": { Input: "input" },
    "@/components/ui/dialog": {
      Dialog: "dialog",
      DialogContent: "content",
      DialogDescription: "description",
      DialogHeader: "header",
      DialogTitle: "title",
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      assert.ok(name in dependencies, "Unexpected import " + name);
      return dependencies[name];
    },
    AbortController,
    Date,
    Error,
  });
  function render() {
    cursor = 0;
    dirty = false;
    tree = exports.MfaChallengeDialog(props);
    while (effects.length) effects.shift()();
  }
  function walk(node, predicate) {
    if (!node || typeof node !== "object") return undefined;
    if (predicate(node)) return node;
    const children = Array.isArray(node.props?.children)
      ? node.props.children
      : [node.props?.children];
    for (const child of children) {
      const found = walk(child, predicate);
      if (found) return found;
    }
  }
  const find = (type) => walk(tree, (node) => node.type === type);
  async function flush() {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      if (mounted && dirty) render();
    }
  }
  return {
    verifications,
    factorReads,
    accepted,
    cancelled,
    flush,
    get staleWrites() {
      return staleWrites;
    },
    get input() {
      return find("input");
    },
    get error() {
      return walk(tree, (node) => node.props?.role === "alert")?.props.children;
    },
    mount(session = first) {
      hooks = [];
      effects = [];
      mounted = true;
      currentSession = session;
      props = {
        open: true,
        session,
        onVerified: (value) => accepted.push(value),
        onCancel: () => {
          cancelled.push(props.session.user.id);
          props = { ...props, open: false };
          render();
        },
      };
      render();
    },
    switchSession(session) {
      currentSession = session;
      props = { ...props, open: true, session };
      render();
    },
    close() {
      props = { ...props, open: false };
      render();
    },
    unmount() {
      mounted = false;
      for (const slot of hooks) slot?.cleanup?.();
    },
    enter(code = "123456") {
      find("input").props.onChange({ target: { value: code } });
      render();
    },
    submit() {
      return find("form").props.onSubmit({ preventDefault() {} });
    },
    cancel() {
      walk(
        tree,
        (node) => node.type === "button" && node.props.children === "Cancel sign in",
      ).props.onClick();
    },
  };
}

test("MFA binds its owner/token and ignores repeated submits before React re-renders", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.enter();
  const pending = f.submit();
  const duplicate = f.submit();
  await f.flush();
  assert.equal(f.verifications.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(f.verifications[0].input)), {
    ownerId: first.user.id,
    access_token: first.access_token,
    factorId: "factor-owner-a",
    code: "123456",
  });
  f.verifications[0].resolve(response());
  await Promise.all([pending, duplicate]);
  await f.flush();
  assert.equal(f.accepted.length, 1);
  assert.equal(f.accepted[0].user.id, first.user.id);
  assert.equal(f.staleWrites, 0);
});

test("an account switch aborts old verification and its late response cannot affect the new challenge", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.enter();
  const old = f.submit();
  await f.flush();
  f.switchSession(second);
  await f.flush();
  assert.equal(f.verifications[0].signal.aborted, true);
  assert.equal(f.input.props.value, "");
  f.enter();
  const next = f.submit();
  await f.flush();
  assert.equal(f.verifications.length, 2);
  f.verifications[0].resolve(response(first));
  await old;
  await f.flush();
  assert.equal(f.accepted.length, 0);
  assert.equal(f.input.props.disabled, true);
  f.verifications[1].resolve(response(second));
  await next;
  await f.flush();
  assert.deepEqual(
    f.accepted.map((value) => value.user.id),
    [second.user.id],
  );
  assert.equal(f.staleWrites, 0);
});

test("changing the session token for the same owner also retires the old MFA attempt", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.enter();
  const old = f.submit();
  await f.flush();
  f.switchSession({ ...first, access_token: "new-first-factor-session" });
  await f.flush();
  assert.equal(f.verifications[0].signal.aborted, true);
  f.verifications[0].resolve(response(first));
  await old;
  await f.flush();
  assert.equal(f.accepted.length, 0);
  assert.equal(f.input.props.value, "");
});

test("cancel remains available during verification and a late completion cannot sign in or update closed UI", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.enter();
  const pending = f.submit();
  await f.flush();
  f.cancel();
  assert.equal(f.verifications[0].signal.aborted, true);
  assert.deepEqual(f.cancelled, [first.user.id]);
  f.verifications[0].resolve(response(first));
  await pending;
  await f.flush();
  assert.equal(f.accepted.length, 0);
  assert.equal(f.staleWrites, 0);
});

test("unmount aborts verification and drops a delayed failure without stale writes", async () => {
  const f = fixture();
  f.mount();
  await f.flush();
  f.enter();
  const pending = f.submit();
  await f.flush();
  f.unmount();
  assert.equal(f.verifications[0].signal.aborted, true);
  f.verifications[0].reject(new Error("late rejection"));
  await pending;
  await f.flush();
  assert.equal(f.accepted.length, 0);
  assert.equal(f.staleWrites, 0);
});

test("delayed factor loading cannot show the previous account's factor after switching", async () => {
  const f = fixture({ delayFactors: true });
  f.mount();
  await f.flush();
  f.switchSession(second);
  await f.flush();
  assert.equal(f.factorReads.length, 2);
  f.factorReads[0].resolve({ data: { totp: [{ id: "old-factor" }] }, error: null });
  await f.flush();
  assert.equal(f.input.props.disabled, true);
  f.factorReads[1].resolve({ data: { totp: [{ id: "new-factor" }] }, error: null });
  await f.flush();
  f.enter();
  const pending = f.submit();
  await f.flush();
  assert.equal(f.verifications[0].input.factorId, "new-factor");
  f.verifications[0].resolve(response(second));
  await pending;
});
