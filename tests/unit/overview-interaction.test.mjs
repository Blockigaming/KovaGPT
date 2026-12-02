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
  const options = () => elements(tree, (node) => node.type === "button" && node.props["aria-controls"] === "workflow-example-content");
  assert.equal(options().filter((node) => node.props["aria-pressed"]).length, 1);
  assert.match(text(tree), /Illustrative conversation/);
  assert.match(text(tree), /Find the thread in your ideas/);
  assert.equal(options().length, 3);
  assert.equal(
    elements(tree, (node) => node.props.className === "public-flagship-hero").length,
    1,
  );
  const tour = () => elements(tree, (node) => node.props.className === "public-tour-stage")[0];
  assert.equal(tour().props["data-tour-chapter"], 0);
  assert.equal(
    elements(tree, (node) => node.props.className === "public-hero-art")[0].props["aria-hidden"],
    "true",
  );
  const gallery = elements(tree, (node) => node.props.id === "overview-product-gallery")[0];
  assert.equal(gallery.props.tabIndex, 0);
  assert.equal(typeof gallery.props.onScroll, "function");
  assert.equal(elements(gallery, (node) => node.props.className === "public-product-card").length, 4);
  const galleryButtons = elements(tree, (node) => node.type === "button" && node.props["aria-controls"] === "overview-product-gallery");
  assert.equal(galleryButtons.length, 6);
  assert.equal(galleryButtons.filter((node) => node.props["aria-pressed"] === true).length, 1);
  assert.equal(galleryButtons.find((node) => text(node) === "Previous").props.disabled, true);
  assert.equal(galleryButtons.find((node) => text(node) === "Next").props.disabled, false);
  const actions = elements(tree, (node) => node.type === "PublicAction");
  assert.ok(actions.some((action) => action.props.to === "/features"));
  assert.ok(
    actions.some(
      (action) => action.props.to === "/" && text(action) === "Start your own conversation",
    ),
  );
  assert.equal(actions.length, 47);
  const productCards = elements(tree, (node) => node.props.className === "public-product-card");
  assert.deepEqual(
    Array.from(productCards, (card) => card.props["data-product"]),
    ["models", "research", "create", "work", "voice", "workspace", "connections", "api"],
  );
  for (const destination of [
    "/features/chat",
    "/features/reasoning",
    "/gpts",
    "/features/search",
    "/features/research",
    "/study-assistant",
    "/academy",
    "/features/images",
    "/features/files",
    "/writing",
    "/document-analysis",
    "/translation",
    "/features/agents",
    "/features/cloud-browser",
    "/features/scheduled-tasks",
    "/features/code",
    "/code-helper",
    "/features/voice",
    "/features/mobile",
    "/downloads",
    "/features/projects",
    "/features/library",
    "/features/memory",
    "/features/personalization",
    "/features/temporary-chats",
    "/features/shared-chats",
    "/connections",
    "/features/connections",
    "/developers",
    "/developers/docs",
    "/developers/models",
    "/developers/quickstart",
    "/developers/responses",
    "/developers/images",
    "/developers/rate-limits",
    "/business",
    "/team",
    "/business/enterprise",
    "/pricing",
    "/consumer-privacy",
    "/features/security",
    "/data-controls",
  ]) {
    assert.ok(actions.some((action) => action.props.to === destination), destination);
  }
  assert.match(text(tree), /Not a live request/);
  assert.match(text(tree), /No actions executed/);
  assert.match(text(tree), /No audio playing/);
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
  assert.equal(tour().props["data-tour-chapter"], 1);
  assert.equal(
    elements(tree, (node) => node.props.id === "workflow-example-content")[0].props["aria-live"],
    "polite",
  );
  options()
    .find((node) => text(node) === "Plan")
    .props.onClick();
  tree = hooks.render(ProductOverview);
  assert.match(text(tree), /Give the work a place to start/);
  assert.equal(tour().props["data-tour-chapter"], 2);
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
