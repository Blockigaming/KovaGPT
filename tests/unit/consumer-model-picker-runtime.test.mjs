import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture, text } from "../helpers/kova-react-fixture.mjs";
import * as selection from "../../src/lib/consumer-model-selection.mjs";
import { CONSUMER_EFFORTS } from "../../src/lib/consumer-effort-policy.mjs";
import { isModeAllowedForTier } from "../../src/lib/mode-entitlements.mjs";

function fixture(overrides = {}) {
  const config = {
    value: selection.DEFAULT_CONSUMER_MODEL,
    mode: "instant",
    tier: "free",
    recommendedSelection:
      (overrides.value ?? selection.DEFAULT_CONSUMER_MODEL) === selection.DEFAULT_CONSUMER_MODEL,
    disabled: false,
    isLoaded: true,
    isSignedIn: true,
    ...overrides,
  };
  const changes = [];
  const f = reactFixture(
    "src/components/ConsumerModelSelector.tsx",
    (module) => () =>
      module.ConsumerModelSelector({
        ...config,
        onChange(id, recommended = false) {
          changes.push(["model", id]);
          config.value = id;
          config.recommendedSelection = recommended;
        },
        onModeChange(mode) {
          changes.push(["effort", mode]);
          config.mode = mode;
        },
      }),
    {
      modules: {
        "@/lib/consumer-model-selection.mjs": selection,
        "@/lib/modes": {
          isModeAllowedForTier,
          modesForTier: (tier) =>
            CONSUMER_EFFORTS.filter((effort) => isModeAllowedForTier(tier, effort.id)),
        },
        "./MobileIntelligence": { MobileIntelligence: "intelligence" },
        "@/components/auth/ClerkSafe": { useUser: () => config },
        "@/components/ui/popover": {
          Popover: "popover",
          PopoverContent: "popover-content",
          PopoverTrigger: "popover-trigger",
        },
      },
    },
  );
  f.render();
  return { ...f, config, changes };
}

for (const [tier, max, last] of [
  ["plus", 4, "max"],
  ["pro", 5, "ultra"],
]) {
  test(`${tier} picker exposes its models and range without applying a choice on render`, () => {
    const f = fixture({ tier });
    assert.deepEqual(f.changes, []);
    const slider = f.find("input", (node) => node.props.type === "range");
    assert.equal(slider.props.max, max);
    assert.equal(slider.props["aria-valuetext"], "Lite");
    slider.props.onChange({ currentTarget: { valueAsNumber: max } });
    assert.deepEqual(f.changes, [
      ["model", "kova-xenon-6.1"],
      ["effort", last],
    ]);
    for (const model of selection.CONSUMER_MODELS) {
      f.render();
      const toggle = f.find("button", (node) => node.props["aria-expanded"] === false);
      toggle.props.onClick();
      f.render();
      const button = f.find(
        "button",
        (node) => node.props["data-testid"] === `consumer-model-${model.id}`,
      );
      assert.equal(button.props.disabled, !model.tiers.includes(tier));
      button.props.onClick();
      assert.equal(
        f.changes.some(([kind, id]) => kind === "model" && id === model.id),
        model.tiers.includes(tier),
      );
    }
    assert.equal(f.config.mode, last);
  });
}

test("the trigger always names the selected Kova model, version and allowed effort", () => {
  for (const tier of ["plus", "pro"]) {
    const f = fixture({ tier });
    for (const model of selection.CONSUMER_MODELS) {
      for (const effort of CONSUMER_EFFORTS.filter((item) => isModeAllowedForTier(tier, item.id))) {
        f.config.value = model.id;
        f.config.mode = effort.id;
        f.render();
        const trigger = f.find(
          "button",
          (node) => node.props["data-testid"] === "model-selector-trigger",
        );
        const label = `${model.label} ${effort.label}`;
        assert.equal(text(trigger), label);
        assert.equal(trigger.props.title, label);
        assert.equal(trigger.props["aria-label"], `Choose model and effort, ${label}`);
      }
    }
  }
});

test("Default applies the recommended model and Lite through the choice callbacks", async () => {
  const f = fixture({ tier: "pro", value: "kova-xenon-5", mode: "ultra" });
  f.find(
    "button",
    (node) => node.props["aria-label"] === "Reset to recommended model and Lite effort",
  ).props.onClick();
  f.render();
  assert.deepEqual(f.changes, [
    ["model", selection.DEFAULT_CONSUMER_MODEL],
    ["effort", "instant"],
  ]);
  const checked = f.nodes().filter((node) => node.props?.["aria-pressed"] === true);
  assert.equal(checked.length, 0);
  assert.equal(f.find("input", (node) => node.props.type === "range").props.value, 0);
});

test("a downgrade clears disallowed effort and sign-out disables both controls", async () => {
  const f = fixture({ tier: "pro", value: "kova-xenon-5", mode: "ultra" });
  f.config.tier = "plus";
  await f.flush();
  assert.deepEqual(f.changes, [["effort", "instant"]]);
  assert.equal(f.config.value, "kova-xenon-5");
  f.config.isSignedIn = false;
  f.render();
  const slider = f.find("input", (node) => node.props.type === "range");
  assert.equal(slider.props.disabled, true);
  slider.props.onChange({ currentTarget: { valueAsNumber: 4 } });
  for (const node of f.nodes().filter((node) => node.type === "button")) {
    assert.equal(node.props.disabled, true);
    node.props.onClick?.();
  }
  assert.deepEqual(f.changes, [["effort", "instant"]]);
});

for (const model of selection.CONSUMER_MODELS) {
  test(`Free exposes no model control for saved ${model.id} selection`, () => {
    const f = fixture({ tier: "free", value: model.id });
    assert.equal(f.text(), "");
    assert.equal(f.nodes().length, 0);
    assert.deepEqual(f.changes, []);
  });
}

for (const tier of ["plus", "pro"]) {
  test(`${tier} Compare uses its own trigger and the primary picker’s model, effort and reset controls`, () => {
    const trigger = { type: "button", props: { "aria-label": "Compare" } };
    const opened = [];
    const primary = fixture({ tier });
    const other = fixture({
      tier,
      comparison: { trigger, onOpenChange: (open) => opened.push(open) },
    });
    const slider = (picker) => picker.find("input", (node) => node.props.type === "range").props;
    const toggle = (picker) => {
      picker.find("button", (node) => node.props["aria-expanded"] === false).props.onClick();
      picker.render();
    };
    const models = (picker) =>
      picker.nodes().filter((node) => node.props?.["data-testid"]?.startsWith("consumer-model-"));

    assert.equal(other.find("popover-trigger").props.children, trigger);
    assert.equal(
      other.nodes().some((node) => node.type === "intelligence"),
      false,
    );
    assert.equal(
      other.nodes().some((node) => node.props?.["data-testid"] === "model-selector-trigger"),
      false,
    );
    const panel = other.find("popover-content").props;
    assert.equal(panel["data-picker"], "compare");
    assert.equal(text(other.find("h2")), "Compare models");
    for (const prop of ["className", "side", "align", "sideOffset", "collisionPadding"])
      assert.equal(panel[prop], primary.find("popover-content").props[prop]);
    other.find("popover").props.onOpenChange(true);
    other.render();
    assert.deepEqual(opened, [true]);
    assert.deepEqual(other.changes, []);
    for (const prop of ["min", "max", "step", "value", "aria-valuetext"])
      assert.equal(slider(other)[prop], slider(primary)[prop]);

    slider(other).onChange({ currentTarget: { valueAsNumber: 1 } });
    other.render();
    assert.equal(other.config.value, "kova-neon-4.6");
    assert.equal(other.config.recommendedSelection, true);
    assert.equal(slider(other)["aria-valuetext"], "Medium");
    toggle(primary);
    toggle(other);
    assert.deepEqual(models(other).map(text), models(primary).map(text));
    assert.deepEqual(
      models(other).map(text),
      selection.CONSUMER_MODELS.filter((model) => model.tiers.includes(tier)).map(
        (model) => model.label,
      ),
    );
    other
      .find("button", (node) => node.props["data-testid"] === "consumer-model-kova-argon-4.5")
      .props.onClick();
    other.render();
    assert.equal(other.config.recommendedSelection, false);
    assert.equal(slider(other)["aria-valuetext"], "Medium");
    slider(other).onChange({ currentTarget: { valueAsNumber: slider(other).max } });
    other.render();
    assert.equal(slider(other)["aria-valuetext"], tier === "plus" ? "Max" : "Ultra");
    toggle(other);
    assert.deepEqual(
      models(other)
        .filter((node) => node.props["aria-pressed"])
        .map(text),
      ["Kova Argon 4.5"],
    );
    other
      .find(
        "button",
        (node) => node.props["aria-label"] === "Reset to recommended model and Lite effort",
      )
      .props.onClick();
    other.render();
    assert.equal(slider(other).value, 0);
    assert.equal(other.config.recommendedSelection, true);
    assert.deepEqual(other.changes, [
      ["model", "kova-neon-4.6"],
      ["effort", "thinking"],
      ["model", "kova-argon-4.5"],
      ["effort", tier === "plus" ? "max" : "ultra"],
      ["model", selection.DEFAULT_CONSUMER_MODEL],
      ["effort", "instant"],
    ]);
    other.find("popover").props.onOpenChange(false);
    other.render();
    assert.deepEqual(opened, [true, false]);
    assert.equal(other.find("popover").props.open, false);
    assert.deepEqual(primary.changes, []);
    assert.equal(primary.config.value, selection.DEFAULT_CONSUMER_MODEL);
    assert.equal(primary.config.mode, "instant");
  });
}

test("Free cannot expose a paid model picker by supplying a Compare trigger", async () => {
  const opened = [];
  const f = fixture({
    tier: "free",
    value: "kova-xenon-6.1",
    mode: "ultra",
    comparison: {
      trigger: { type: "button", props: { "aria-label": "Compare" } },
      onOpenChange: (open) => opened.push(open),
    },
  });
  await f.flush();
  assert.equal(f.nodes().length, 0);
  assert.deepEqual(f.changes, []);
  assert.ok(opened.length > 0);
  assert.ok(opened.every((open) => open === false));
});
