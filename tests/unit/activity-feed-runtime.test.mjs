import assert from "node:assert/strict";
import test from "node:test";
import * as activityGroups from "../../src/lib/activity-groups.mjs";
import { createHookHarness, elements, loadUiModule, text } from "../helpers/ui-state-harness.mjs";

test("live step groups open while running and collapse after completion", () => {
  const hooks = createHookHarness();
  const { ActivityGroup } = loadUiModule("src/components/ActivityGroup.tsx", {
    react: hooks.react,
    "lucide-react": Object.fromEntries(
      ["ChevronRight", "Code2", "Globe", "Search", "Zap"].map((key) => [key, key]),
    ),
    "@/lib/activity-groups.mjs": activityGroups,
    "./MessageActivityList": {
      orderRows: (rows) => rows.map((activity, key) => ({ activity, key })),
      renderActivityRow: (activity) => activity.label,
    },
    "./ResponseSourceIcon": { ResponseSourceIcon: "source-icon" },
  });
  const entry = { tool: "github_read", label: "Reading repository", status: "running" };
  let tree = hooks.render(ActivityGroup, { activities: [entry] });
  assert.equal(tree.props.open, true);
  assert.match(text(tree), /Reading repository/);
  tree = hooks.render(ActivityGroup, { activities: [{ ...entry, status: "done" }] });
  assert.equal(tree.props.open, false);
  assert.match(text(tree), /Used GitHub/);
  elements(tree, (node) => node.type === "summary")[0].props.onClick({ preventDefault() {} });
  tree = hooks.render(ActivityGroup, { activities: [{ ...entry, status: "done" }] });
  assert.equal(tree.props.open, true);
});

test("activity marks use the correct provider for aliases and overlapping names", () => {
  const hooks = createHookHarness();
  const brands = [
    "google-calendar",
    "outlook",
    "outlook-calendar",
    "onedrive",
    "google-drive",
    "ms-teams",
    "interactive-brokers",
    "hyperframes-heygen",
  ];
  const { ResponseSourceIcon } = loadUiModule("src/components/ResponseSourceIcon.tsx", {
    react: hooks.react,
    "lucide-react": { Globe: "globe" },
    "@/lib/plugin-review-catalog": {
      PLUGIN_BRAND_ASSET_URLS: Object.fromEntries(brands.map((brand) => [brand, `/${brand}.svg`])),
    },
  });
  for (const [tool, brand] of [
    ["calendar_list_events", "google-calendar"],
    ["outlook_calendar_search", "outlook-calendar"],
    ["drive_search", "google-drive"],
    ["onedrive_search", "onedrive"],
    ["teams_search", "ms-teams"],
    ["ibkr_read_flex_positions", "interactive-brokers"],
    ["hyperframes_list_renders", "hyperframes-heygen"],
  ]) {
    const tree = hooks.render(ResponseSourceIcon, { tool });
    assert.equal(elements(tree, (node) => node.type === "img")[0]?.props["data-brand"], brand);
  }
});
