import * as consumerModels from "../../src/lib/consumer-model-selection.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { isModeAllowedForTier } from "../../src/lib/mode-entitlements.mjs";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";

const modes = [
  { id: "instant", label: "Lite" },
  { id: "thinking", label: "Medium" },
  { id: "high", label: "High" },
  { id: "extra_high", label: "Extra High" },
  { id: "max", label: "Max" },
  { id: "ultra", label: "Ultra" },
];

function fixture(initial = {}) {
  const config = {
    mode: "high",
    userTier: "plus",
    placement: "composer",
    isDesktop: true,
    interaction: "pointer",
    isLoaded: true,
    isSignedIn: true,
    ...initial,
  };
  const changes = [];
  const frames = [];
  const focused = [];
  const f = reactFixture(
    "src/components/ResponsiveModelSelector.tsx",
    (module) => () =>
      module.ResponsiveModelSelector({
        mode: config.mode,
        userTier: config.userTier,
        placement: config.placement,
        onChange(mode) {
          changes.push(mode);
          config.mode = mode;
        },
      }),
    {
      modules: {
        "@/lib/consumer-model-selection.mjs": consumerModels,
        "@/lib/modes": {
          MODES: modes,
          isModeAllowedForTier,
          versionGroupsForTier: (tier) => [
            {
              id: "current",
              label: "Current",
              modes: modes.filter((mode) => isModeAllowedForTier(tier, mode.id)),
            },
          ],
        },
        "@/lib/mode-display-label": {
          modeDisplayLabel: (mode) => mode.label,
        },
        "@/hooks/use-mobile": { useLayout: () => config },
        "@/components/auth/ClerkSafe": { useUser: () => config },
        "@/components/MobileBottomSheet": { MobileBottomSheet: "mobile-sheet" },
        "@/components/NovaLogo": { NovaLogo: "logo" },
        "@/components/ui/popover": {
          Popover: "popover",
          PopoverContent: "popover-content",
          PopoverTrigger: "popover-trigger",
        },
      },
      globals: {
        window: { requestAnimationFrame: (callback) => frames.push(callback) },
      },
    },
  );
  const trigger = () =>
    f.find("button", (node) => node.props["data-testid"] === "model-selector-trigger");
  return {
    ...f,
    config,
    changes,
    focused,
    trigger,
    open() {
      f.find("popover").props.onOpenChange(true);
    },
    focusTrigger() {
      trigger().props.ref.current = {
        focus: (options) => focused.push(options),
        closest: () => null,
      };
    },
    runFrames() {
      for (const callback of frames.splice(0)) callback();
    },
  };
}

for (const [placement, alignment] of [
  ["composer", "end"],
  ["topbar", "start"],
]) {
  test(`${placement}: desktop choices use the portalled, collision-aware shared popover`, async () => {
    const f = fixture({ placement });
    await f.flush();
    f.open();
    await f.flush();
    const content = f.find("popover-content");
    assert.equal(content.props.role, "dialog");
    assert.equal(content.props["aria-label"], "Choose response effort");
    assert.equal(content.props.side, "bottom");
    assert.equal(content.props.align, alignment);
    assert.equal(content.props.collisionPadding, 12);
    assert.equal(content.props.id, f.trigger().props["aria-controls"]);
    assert.doesNotMatch(content.props.className, /absolute|bottom-full|top-full/);
    assert.equal(f.nodes().filter((node) => node.type === "mobile-sheet").length, 0);
  });
}

test("desktop opening focuses the selected option and leaves the native fallback intact", async () => {
  const f = fixture();
  await f.flush();
  const content = f.find("popover-content");
  const focusCalls = [];
  content.props.ref.current = {
    querySelector(selector) {
      assert.equal(selector, '[aria-pressed="true"]');
      return { focus: (options) => focusCalls.push(options) };
    },
  };
  let prevented = false;
  content.props.onOpenAutoFocus({
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(
    focusCalls.map((options) => options.preventScroll),
    [true],
  );
  content.props.ref.current = { querySelector: () => null };
  prevented = false;
  content.props.onOpenAutoFocus({
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, false);
});

test("choosing a paid option preserves its route ID, closes the picker and restores trigger focus", async () => {
  const f = fixture();
  await f.flush();
  f.focusTrigger();
  f.open();
  await f.flush();
  f.find("button", (node) => node.props["data-testid"] === "model-option-thinking").props.onClick();
  await f.flush();
  f.runFrames();
  assert.deepEqual(f.changes, ["thinking"]);
  assert.equal(f.find("popover").props.open, false);
  assert.equal(f.trigger().props["aria-label"], "Choose response effort: Medium");
  assert.deepEqual(
    f.focused.map((options) => options.preventScroll),
    [true],
  );
});

test("touch layout retains the same trigger reference and the existing modal-sheet flow", async () => {
  const f = fixture();
  await f.flush();
  const triggerRef = f.trigger().props.ref;
  f.config.isDesktop = false;
  f.config.interaction = "touch";
  await f.flush();
  assert.equal(f.trigger().props.ref, triggerRef);
  f.focusTrigger();
  let prevented = false;
  f.trigger().props.onClick({
    preventDefault: () => {
      prevented = true;
    },
  });
  await f.flush();
  assert.equal(prevented, true, "A touch click opens only the modal sheet");
  assert.equal(f.find("mobile-sheet").props.open, true);
  assert.equal(f.nodes().filter((node) => node.type === "popover-content").length, 0);
  f.find("mobile-sheet").props.onOpenChange(false);
  await f.flush();
  f.runFrames();
  assert.equal(f.find("mobile-sheet").props.open, false);
  assert.deepEqual(
    f.focused.map((options) => options.preventScroll),
    [true],
  );
});

for (const identity of [{ isLoaded: true, isSignedIn: false }, { isLoaded: false }]) {
  test(`locked identity never mounts a switchable picker: ${JSON.stringify(identity)}`, async () => {
    const f = fixture(identity);
    await f.flush();
    assert.equal(f.nodes().filter((node) => node.type === "popover").length, 0);
    assert.equal(
      f.nodes().filter((node) => node.props?.["data-testid"] === "model-selector-trigger").length,
      0,
    );
    if (identity.isLoaded) assert.deepEqual(f.changes, ["instant"]);
    else assert.deepEqual(f.changes, []);
  });
}

test("signed-in Free keeps Default and Thinking switchable and resets a stale paid choice", async () => {
  const f = fixture({ userTier: "free", mode: "high" });
  await f.flush();
  assert.deepEqual(f.changes, ["instant"]);
  const toggle = () => f.find("button", (node) => node.props["data-testid"] === "thinking-toggle");
  assert.equal(
    f.nodes().some((node) => node.type === "popover"),
    false,
  );
  assert.equal(toggle().props["aria-pressed"], false);
  toggle().props.onClick();
  await f.flush();
  assert.equal(toggle().props["aria-pressed"], true);
  toggle().props.onClick();
  await f.flush();
  assert.equal(toggle().props["aria-pressed"], false);
  assert.deepEqual(f.changes, ["instant", "thinking", "instant"]);
});

test("a desktop-width touch screen uses the desktop model popover", async () => {
  const f = fixture();
  f.config.interaction = "touch";
  await f.flush();
  f.open();
  await f.flush();
  assert.equal(f.find("popover").props.open, true);
  assert.equal(
    f.nodes().some((node) => node.type === "mobile-sheet"),
    false,
  );
});
