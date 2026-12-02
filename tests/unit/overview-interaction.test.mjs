import assert from "node:assert/strict";
import test from "node:test";
import { createHookHarness, elements, loadUiModule, text } from "../helpers/ui-state-harness.mjs";

test("overview example selection updates the response and exposes a single selected option", () => {
  const hooks = createHookHarness();
  const { ProductOverview } = loadUiModule("src/components/public/ProductOverview.tsx", {
    react: hooks.react,
    "@/components/NovaLogo": { NovaLogo: "NovaLogo" },
    "lucide-react": Object.fromEntries(
      [
        "ArrowRight",
        "ArrowUp",
        "BookOpen",
        "Check",
        "FileText",
        "Folder",
        "ListChecks",
        "MessageSquare",
        "PenLine",
        "Plus",
        "Search",
        "ShieldCheck",
      ].map((name) => [name, name]),
    ),
    "@/components/public/PublicShell": { PublicShell: "PublicShell" },
    "@/components/public/PublicSections": {
      PublicAction: "PublicAction",
      PublicHero: "PublicHero",
      PublicSection: "PublicSection",
    },
    "@/components/public/PublicFaq": { PublicFaq: "PublicFaq" },
  });
  let tree = hooks.render(ProductOverview);
  const options = () => elements(tree, (node) => node.type === "button");
  assert.equal(options().filter((node) => node.props["aria-pressed"]).length, 1);
  assert.match(text(tree), /Illustrative conversation/);
  assert.match(text(tree), /Find the thread in your ideas/);
  assert.equal(options().length, 3);
  const actions = elements(tree, (node) => node.type === "PublicAction");
  assert.ok(actions.some((action) => action.props.to === "/features"));
  assert.ok(
    actions.some(
      (action) => action.props.to === "/" && text(action) === "Start your own conversation",
    ),
  );
  assert.equal(actions.filter((action) => action.props.to.startsWith("/features/")).length, 11);
  assert.ok(actions.some((action) => action.props.to === "/connections"));
  assert.equal(
    elements(tree, (node) => node.props.className === "public-example-composer").length,
    0,
  );
  options()
    .find((node) => text(node) === "Learn")
    .props.onClick();
  tree = hooks.render(ProductOverview);
  assert.match(text(tree), /Make room for the next question/);
  assert.doesNotMatch(text(tree), /Find the thread in your ideas/);
  assert.equal(text(options().find((node) => node.props["aria-pressed"])), "Learn");
  options()
    .find((node) => text(node) === "Plan")
    .props.onClick();
  tree = hooks.render(ProductOverview);
  assert.match(text(tree), /Give the work a place to start/);
  assert.equal(elements(tree, (node) => node.type === "main").length, 1);
  assert.equal(options().filter((node) => node.props["aria-pressed"]).length, 1);
});

test("comparison keeps each tier's mode and allowance data in the correct column", () => {
  const tiers = ["free", "plus", "pro"];
  const plans = Object.fromEntries(tiers.map((tier) => [tier, { name: tier }]));
  const modesByTier = Object.fromEntries(tiers.map((tier) => [tier, [{ label: `${tier}-mode` }]]));
  const { PlanComparison } = loadUiModule("src/components/public/PlanComparison.tsx", {
    "@/lib/plan-usage-policy.mjs": {
      PLAN_USAGE_FACTOR: { free: 0.2, plus: 1, pro: 20 },
    },
    "@/lib/capability-registry": {
      CAPABILITY_REGISTRY: { plans, modesByTier },
    },
  });
  const tree = PlanComparison();
  const expected = [
    ["free-mode", "plus-mode", "pro-mode"],
    ["Very limited", "Expanded dynamic usage", "Highest dynamic usage"],
    ["Limited", "Expanded", "Highest allowance"],
    ["Argon Medium, limited", "All seven models, limited", "All advanced models, limited"],
    ["Limited", "Expanded", "Highest allowance"],
    ["Included", "Included", "Included"],
    [
      "Up to 1 hour per week. Free requests wait when capacity is reserved for Plus and Pro.",
      "Priority access ahead of Free, behind Pro.",
      "Highest priority when browser capacity is limited.",
    ],
  ];
  const [phone, table] = elements(tree, (node) => node.props.role === "region");
  const rows = elements(table, (node) => node.type === "tbody")[0].props.children.flat();
  assert.deepEqual(
    Array.from(rows, (row) =>
      elements(row, (node) => node.type === "td").map((cell) => text(cell).replace(/\s+/g, " ")),
    ),
    expected,
  );
  const phoneRows = elements(phone, (node) => node.type === "section");
  assert.equal(phoneRows.length, expected.length);
  for (const [index, row] of phoneRows.entries()) {
    assert.deepEqual(elements(row, (node) => node.type === "dt").map(text), tiers);
    assert.deepEqual(elements(row, (node) => node.type === "dd").map(text), expected[index]);
  }
  assert.equal(table.props.tabIndex, 0);
  assert.equal(elements(tree, (node) => node.type === "button").length, 0);
});
