import { methodsFor } from "./matrix.mjs";
import { connectorExamples } from "./examples.mjs";
import { overviewTargets } from "./handoffs.mjs";

export const modelArticles = [
  "#kova-xenon-6.1",
  "#kova-xenon-5",
  "#kova-xenon-4.6",
  "#kova-neon-4.6",
  "#kova-neon-4.5",
  "#kova-argon-4.6",
  "#kova-argon-4.5",
];

// Pin a minimum set of in-page actions independently of DOM discovery.
// Header and footer links cannot stand in for a missing page control.
export const mainTargets = {
  "/contact-support": ["/help", "/status", "/help#support-form"],
  "/help": ["/contact-support", "#support-form"],
  "/status": ["/api/health", "/contact-support"],
  "/privacy": [
    "#data",
    "#usage",
    "#providers",
    "#voice",
    "#storage",
    "#connected-apps",
    "#local-history",
    "#human-access",
    "#payments",
    "#security",
    "#retention",
    "#sale",
    "#children",
    "#changes",
    "#contact",
  ],
  "/terms": [
    "#use",
    "#eligibility",
    "#accuracy",
    "#advice",
    "#content",
    "#providers",
    "#prohibited",
    "#subscriptions",
    "#account-security",
    "#changes",
    "#contact",
  ],
  "/refund": ["#refunds", "#payments", "#cancel-subscription"],
  "/legal": [
    "/terms",
    "/privacy",
    "/refund",
    "/legal/cookies",
    "/legal/acceptable-use",
    "/legal/billing",
    "/legal/data-processing",
    "/legal/intellectual-property",
    "/legal/third-party-services",
  ],
  "/": ["/terms", "/privacy"],
  "/about": ["/mission", "/charter", "/overview"],
  "/overview": [
    "/features",
    "/features/chat",
    "/features/reasoning",
    "/features/images",
    "/features/files",
  ],
  "/features": [
    "#feature-directory",
    "/features/chat",
    "/features/reasoning",
    "/features/files",
    "/features/library",
    "/features/personalization",
  ],
  "/pricing": ["Individual", "Business & Enterprise"],
  "/pricing#compare-plans": ["Individual", "Business & Enterprise", "Find a feature"],
  "/download": ["#platforms", "kovagpt://open", "/help"],
  "/getting-started": ["#guide", "/contact-support", "/help"],
  "/use-cases": ["#directory", "Search use cases"],
  "/changelog": ["/changelog/introducing-kovagpt"],
  "/resources/faq": ["/help", "/contact-support"],
  "/resources/supported-countries": ["/help", "/pricing", "/terms"],
  "/resources/supported-languages": ["/resources/faq", "/use-cases", "/contact-support"],
  "/contact": [
    "/business/enterprise",
    "/company/press",
    "/security/vulnerability-reporting",
    "mailto:support@kovagpt.com",
  ],
  "/academy": ["#academy-principles", "/academy/ai-fundamentals"],
  "/features/chat": ["/", "/help"],
  "/modes": ["/pricing", "Insert example prompt", ...modelArticles],
  "/features/search": ["/help", "Insert example prompt"],
  "/gpts": ["/assistants", "/kovas", "/pricing", "/privacy"],
  "/features/reasoning": ["/modes", "/pricing", "Insert example prompt"],
  "/features/images": ["/", "/library", "/pricing", "/help/plans"],
  "/features/files": ["/files", "/projects", "/library"],
  "/features/projects": ["/projects", "/help/projects", "/features/files"],
  "/features/library": ["/library", "/features/files"],
  "/features/memory": ["/memory", "/help"],
  "/features/personalization": ["/settings/general", "/help"],
  "/features/security": ["/security", "/help"],
  "/features/mobile": ["/download", "/help"],
  ...Object.fromEntries(
    Object.keys(connectorExamples).map((route) => [route, ["/apps", "/help/connections"]]),
  ),
};

// Each ordered pair occurs exactly once, including pressing an active choice.
// Start and end at the original selection so the next input starts clean.
export function transitions(size, start = 0) {
  return walk(size, start, 1);
}

// Each vertex encodes the last two choices. Its outgoing edges are all
// possible third choices. Include the initial two actual presses in the run.
export function triples(size, start = 0) {
  return [start, start, ...walk(size, start, 2)];
}

// Select another choice, press it again, then return. Each step is a
// separate activation, even when the selected value remains unchanged.
export function switchbacks(size) {
  if (!Number.isInteger(size) || size < 1) throw Error("Invalid group size");
  const result = [];
  for (let a = 0; a < size; a++)
    for (let b = 0; b < size; b++) if (a !== b) result.push([a, b, b, a]);
  return result;
}

// After the four verified presses A B B A, continue the last B A in
// place. Five more presses give B A B A B A B, exercising both directions
// at lengths five and six without replaying an overlapping window.
export async function extendSwitchback(path, select) {
  const [a, b] = path;
  if (a > b) return null;
  const trace = path.slice(-2);
  for (const next of [b, a, b, a, b]) {
    await select(next);
    trace.push(next);
  }
  return trace;
}

function walk(size, start, memory) {
  if (!Number.isInteger(size) || size < 1 || !Number.isInteger(start) || start < 0 || start >= size)
    throw Error("Invalid selection bounds");
  const vertices = size ** memory;
  const next = Array(vertices).fill(0),
    stack = [memory === 1 ? start : start * size + start],
    trail = [];
  while (stack.length) {
    const current = stack.at(-1);
    if (next[current] === size) trail.push(stack.pop() % size);
    else stack.push((current * size + next[current]++) % vertices);
  }
  return trail.reverse().slice(1);
}

export const groupDisclosures = {
  ".public-example-options": "details.overview-example-disclosure",
  ".overview-demo-tabs": '[data-product="research"] details.overview-demo-disclosure',
  ".overview-image-options": '[data-product="create"] details.overview-demo-disclosure',
};

const planTypes = [[".pricing-plan-switch", ["Individual", "Business & Enterprise"]]];
export const groups = {
  "/overview": [
    [".public-example-options", ["Write", "Learn", "Plan"]],
    [".overview-demo-tabs", ["Inspect sources", "Try a quiz"]],
    [".overview-image-options", ["Origami", "Watercolor", "Interior design"]],
  ],
  "/features": [
    [".feature-story-tabs", ["Explore", "Understand", "Create", "Keep going"]],
    [
      ".feature-category-rail",
      [
        "All",
        "Think and learn",
        "Create and communicate",
        "Make it your workspace",
        "Work and automation",
        "Access and control",
      ],
    ],
  ],
  "/pricing": planTypes,
  "/pricing#compare-plans": planTypes,
  "/download": [[".download-platforms", ["Mac", "Windows", "iPhone & iPad", "Android"]]],
  "/getting-started": [
    [
      ".gs-steps",
      [
        "Start a chat",
        "Choose a mode",
        "Save your work",
        "Create images",
        "Check your usage",
        "Get help",
      ],
    ],
    [".gs-categories", ["Writing", "Learning", "Coding", "Research", "Images"]],
  ],
  "/use-cases": [
    [".filters", ["All", "Work", "Learning", "Everyday"]],
    [".demo .tabs", ["Writing", "Learning", "Coding", "Research", "Planning"]],
  ],
  "/resources/faq": [
    [
      ".kova-faq-cats",
      [
        "All questions",
        "Getting started",
        "Plans & billing",
        "Features & models",
        "Privacy & security",
        "Help & troubleshooting",
      ],
    ],
  ],
  "/resources/supported-languages": [
    [
      ".lang-list",
      [
        "English",
        "Spanish",
        "French",
        "German",
        "Portuguese (Brazil)",
        "Japanese",
        "Korean",
        "Arabic",
      ],
    ],
  ],
  "/features/reasoning": [
    [".thinking-options", ["Lite", "Medium", "High", "Extra High", "Max", "Ultra"]],
  ],
  "/features/images": [
    [
      ".create-images-grid",
      ["Cinematic", "3D illustration", "Watercolor", "Interior design", "Comic book"],
    ],
  ],
  "/features/files": [[".files-example-options", ["Document", "Spreadsheet", "Presentation"]]],
  "/features/projects": [[".projects-example-options", ["Chats", "Files", "Instructions"]]],
  "/features/library": [
    [".library-layout", ["Grid view", "List view"]],
    [".library-filters", ["All", "Chats", "Images", "Files", "Text"]],
  ],
  "/features/memory": [[".memory-options", ["Memory on", "Memory off", "Temporary chat"]]],
  "/features/personalization": [
    [".personalization-options", ["Concise", "Detailed", "Step by step"]],
  ],
  "/features/security": [[".security-controls-options", ["Sign-in", "Sessions", "Apps"]]],
  "/features/mobile": [[".mobile-web-options", ["Chat", "Files", "Voice"]]],
  ...Object.fromEntries(
    Object.entries(connectorExamples).map(([route, choices]) => [
      route,
      [["main [role=group]", Object.keys(choices)]],
    ]),
  ),
};

export const archives = {
  All: 100,
  Company: 9,
  Product: 23,
  Models: 11,
  Privacy: 10,
  Security: 4,
  Design: 8,
  Engineering: 3,
  Research: 4,
  Learning: 6,
  Connections: 2,
  Safety: 2,
  Guides: 18,
};
export const faqTopics = [
  "Getting started",
  "Plans & billing",
  "Features & models",
  "Privacy & security",
  "Help & troubleshooting",
  "All questions",
];

// Pin the contract to the configured build, never to whichever DOM survived.
export const authMode = process.env.VITE_KOVA_AUTH_MODE || "supabase";
if (!["supabase", "dual", "kova"].includes(authMode)) throw Error("Invalid browser auth mode");
export function requiredScenarios(route, config, input, mode = authMode) {
  const required = [];
  for (const method of methodsFor(config, input)) {
    const add = (kind, key) => required.push([method, kind, key]);
    for (const [selector, names] of groups[route] ?? [])
      for (const from of names) {
        add("selection-contrast", JSON.stringify([selector, from]));
        for (const to of names) {
          add("transition", JSON.stringify([selector, from, to]));
          if (from !== to) {
            add("switchback", JSON.stringify([selector, from, to, to, from]));
            add("alternation", JSON.stringify([selector, from, to, from, to, from]));
            add("alternation", JSON.stringify([selector, from, to, from, to, from, to]));
          }
          for (const last of names) add("triple", JSON.stringify([selector, from, to, last]));
        }
      }
    if (route === "/" && mode === "supabase") {
      for (const label of ["Use a password instead", "Show password", "Hide password", "Back"])
        add("account-password", label);
    } else if (route === "/") {
      add("account-mode", "Create an account");
      add("account-mode", "Log in");
    }
    if (route === "/getting-started") add("image-chat", "prompt");
    if (route === "/features/images")
      for (const section of ["intro", "principles", "closing"]) add("image-chat", section);
    if (route === "/overview") add("local-media", "download-playback-replay");
    if (route === "/overview" && method === "keyboard")
      for (const index of [1, 2, 3]) add("milestone-keys", String(index));
    if (route === "/overview")
      for (const target of overviewTargets) add("example-handoff", JSON.stringify(target));
    if (route === "/legal")
      for (const key of ["match", "clear", "empty", "restore"]) add("policy-search", key);
    if (route === "/changelog")
      for (const [category, total] of Object.entries(archives))
        for (let n = 1; n <= Math.ceil(total / 9); n++) add("archive", category + "/" + n);
    if (route === "/resources/faq") for (const category of faqTopics) add("faq-filters", category);
    if (route === "/download")
      for (const outcome of ["dismissed", "error", "accepted", "installed"])
        add("install-fixture", outcome);
    if (route.startsWith("/pricing"))
      for (const key of ["all", "changes", "search", "empty", "clear", "restore"])
        add("comparison", key);
    if (["/modes", "/features/search", "/features/reasoning"].includes(route))
      add("composer", "edit");
    if (route === "/features") {
      for (const key of ["forward", "backward", "browse", "filters"]) add("chapters", key);
      if (method === "mouse" || (method === "touch" && config.browserName === "chromium"))
        add("chapters", "gesture");
    }
    if (route === "/features/images")
      for (const name of groups[route][0][1]) add("clipboard-fixture", name);
  }
  return required;
}
