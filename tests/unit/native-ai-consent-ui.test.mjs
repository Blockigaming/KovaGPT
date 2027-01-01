import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture, text } from "../helpers/kova-react-fixture.mjs";
import { NATIVE_AI_CONSENT_VERSION } from "../../src/lib/native-ai-consent-policy.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const state = (decided, accepted) => ({ version: NATIVE_AI_CONSENT_VERSION, decided, accepted });
function fixture(initial, mutation) {
  const calls = [];
  let reloads = 0;
  const window = new EventTarget();
  window.location = { reload: () => reloads++ };
  const f = reactFixture(
    "src/components/NativeAIConsent.tsx",
    (exports) => () =>
      exports.NativeAccountConsent({ owner, children: "real assistant workspace" }),
    {
      sourceSuffix: "\nexport { NativeAccountConsent };",
      globals: { window, Event, AbortController },
      modules: {
        "@tanstack/react-router": { useRouterState: () => "/" },
        "@/components/auth/ClerkSafe": {
          useUser: () => ({ isLoaded: true, user: { id: owner } }),
          useClerkSafe: () => ({ signOut: async () => {} }),
        },
        "@/hooks/use-ios-app": { useIOSApp: () => true },
        "@/components/ui/alert-dialog": Object.fromEntries(
          [
            "AlertDialog",
            "AlertDialogAction",
            "AlertDialogCancel",
            "AlertDialogContent",
            "AlertDialogHeader",
            "AlertDialogTitle",
            "AlertDialogDescription",
            "AlertDialogFooter",
          ].map((name) => [name, name]),
        ),
        "@/lib/kova-native": { KOVA_NATIVE_AUDIO_INTERRUPTION: "kova-native-audio-interruption" },
        "@/lib/native-ai-consent-client": {
          nativeAIConsent: async (id, signal, decision) => {
            calls.push({ id, signal, decision });
            return decision === undefined ? initial() : mutation(decision);
          },
        },
      },
    },
  );
  return { ...f, calls, reloads: () => reloads, window };
}
const action = async (f, label) => {
  const node = f
    .nodes()
    .find((n) => ["AlertDialogAction", "AlertDialogCancel"].includes(n.type) && text(n) === label);
  assert.ok(node);
  node.props.onClick({ preventDefault() {} });
  await f.flush();
};
test("native workspace stays unmounted until a pending decision is registered, with no automatic acceptance", async () => {
  let release;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    async (accepted) => state(true, accepted),
  );
  await f.flush();
  assert.match(f.text(), /Checking AI permission/);
  assert.doesNotMatch(f.text(), /real assistant workspace/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].decision, undefined);
  release(state(false, false));
  await f.flush();
  assert.equal(f.find("AlertDialog").props.open, true);
  assert.match(f.text(), /OpenAI or Microsoft Azure OpenAI/);
  await action(f, "Do not allow");
  assert.equal(f.calls[1].decision, false);
  assert.equal(f.calls[1].id, owner);
  assert.equal(f.find("AlertDialog").props.open, false);
  assert.match(f.text(), /real assistant workspace/);
  assert.equal(f.reloads(), 0);
  f.unmount();
});
test("explicit allow and subsequent revocation are owner-scoped and stop the active browser lifetime", async () => {
  const f = fixture(
    async () => state(false, false),
    async (accepted) => state(true, accepted),
  );
  await f.flush();
  await action(f, "Allow AI processing");
  assert.equal(f.calls[1].decision, true);
  const provider = f.find("context-provider");
  provider.props.value.open();
  await f.flush();
  await action(f, "Do not allow");
  assert.equal(f.calls[2].decision, false);
  assert.equal(f.reloads(), 1);
  f.unmount();
});
test("failed consent lookup never mounts the assistant; a late response after unmount cannot grant permission", async () => {
  const f = fixture(
    async () => {
      throw new Error("unavailable");
    },
    async () => {
      throw Error("unavailable");
    },
  );
  await f.flush();
  assert.match(f.text(), /AI permission unavailable/);
  assert.doesNotMatch(f.text(), /real assistant workspace/);
  await action(f, "Allow AI processing");
  assert.match(f.text(), /Your choice could not be verified/);
  assert.equal(f.find("AlertDialog").props.open, true);
  f.unmount();
  let release;
  const late = fixture(
    async () => state(false, false),
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  await late.flush();
  await action(late, "Allow AI processing");
  late.unmount();
  assert.equal(late.calls[1].signal.aborted, true);
  release(state(true, true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(late.messages, []);
});
