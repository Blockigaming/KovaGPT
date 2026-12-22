import assert from "node:assert/strict";
import test from "node:test";
import * as launchModule from "../../src/lib/public-model-launch.mjs";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

function fixture(overrides = {}) {
  const calls = [];
  const draft = { current: { text: "", attachments: [] } };
  const revision = { current: 0 };
  const launch = {
    principal: "account-a",
    value: { prompt: "Compare the sources", modelId: "kova-xenon-6.1", modeId: "ultra" },
    createdAt: Date.now(),
    phase: "prepare",
  };
  let pending = launch;
  let historyAvailable = true;
  const { advancePublicModelLaunch } = loadUiModule(
    "src/components/PublicModelLaunchController.tsx",
    {
      react: { useEffect() {} },
      sonner: { toast: { error: (message) => calls.push(["error", message]) } },
      "@/lib/chat-history-bridge": { canSendChatHistory: () => historyAvailable },
      "@/lib/public-model-launch.mjs": launchModule,
    },
  );
  const props = {
    launch,
    principal: "account-a",
    owner: "account-a",
    plan: "pro",
    streaming: false,
    inFlight: { current: false },
    occupied: false,
    hasConversation: false,
    selected: true,
    draft,
    revision,
    pendingDraft: { current: null },
    dispatched: { current: null },
    historyReady: true,
    setLaunch: (next) => {
      pending = next;
    },
    setInput: (text) => {
      draft.current.text = text;
      revision.current += 1;
    },
    reset: () => calls.push(["reset"]),
    select: (value) => calls.push(["select", value.modelId, value.modeId]),
    dispatch: (...args) => calls.push(["send", ...args]),
    ...overrides,
  };
  return {
    props,
    calls,
    run: () => advancePublicModelLaunch(props),
    next: () => pending,
    arm() {
      advancePublicModelLaunch(props);
      props.launch = pending;
    },
    blockHistory() {
      historyAvailable = false;
    },
  };
}

test("the deferred controller prepares the exact selection and dispatches once", () => {
  const f = fixture();
  f.props.launch.value.tool = "web_search";
  f.arm();
  assert.equal(f.props.launch.phase, "armed");
  assert.equal(f.props.draft.current.text, "Compare the sources");
  assert.equal(f.props.launch.revision, f.props.revision.current);
  f.run();
  f.run();
  assert.equal(f.next(), null);
  assert.deepEqual(f.calls, [
    ["select", "kova-xenon-6.1", "ultra"],
    ["send", "Compare the sources", "web_search", false],
  ]);
});

test("existing drafts are preserved and occupied workspaces are reset before selecting", () => {
  const f = fixture({ occupied: true });
  f.run();
  assert.deepEqual(f.calls, [["reset"]]);
  assert.equal(f.next().phase, "prepare");
  f.props.occupied = false;
  f.props.draft.current.text = "Keep this unsent draft";
  f.arm();
  assert.equal(f.props.draft.current.text, "Keep this unsent draft");
  f.run();
  assert.deepEqual(f.calls.at(-1), ["send", "Compare the sources", null, true]);
});

test("identity, expiry, verified plans, and in-flight requests fail closed", () => {
  for (const overrides of [
    { principal: "account-b" },
    { owner: null },
    { plan: "free" },
    { plan: null },
    { streaming: true },
    { inFlight: { current: true } },
  ]) {
    const f = fixture(overrides);
    f.run();
    assert.equal(f.next(), null);
    assert.ok(!f.calls.some(([kind]) => kind === "send" || kind === "select"));
  }
  const expired = fixture();
  expired.props.launch.createdAt -= 31_000;
  expired.run();
  assert.deepEqual(expired.calls, []);
  for (const overrides of [{ principal: null }, { plan: undefined }]) {
    const waiting = fixture(overrides);
    waiting.run();
    assert.equal(waiting.next().phase, "prepare");
    assert.deepEqual(waiting.calls, []);
  }
});

test("history and composer revision are checked again before dispatch", () => {
  const f = fixture();
  f.arm();
  f.blockHistory();
  f.run();
  assert.equal(f.next().phase, "armed");
  assert.ok(!f.calls.some(([kind]) => kind === "send"));
  f.props.revision.current += 1;
  f.run();
  assert.equal(f.next(), null);
  assert.equal(f.calls.at(-1)[0], "error");
  assert.ok(!f.calls.some(([kind]) => kind === "send"));
});
