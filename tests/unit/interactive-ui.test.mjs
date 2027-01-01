import test from "node:test";
import assert from "node:assert/strict";
import {
  validateInteractiveBlock,
  evaluateInteractiveCalculation,
  validateFormValues,
  initialFormValues,
  formatSubmission,
  splitInteractiveContent,
} from "../../src/lib/interactive-ui.mjs";

const form = {
  version: 1,
  type: "form",
  id: "trip",
  title: "Trip",
  fields: [
    { id: "budget", label: "Budget", kind: "slider", min: 0, max: 10, default: 5 },
    {
      id: "style",
      label: "Style",
      kind: "radio",
      required: true,
      options: [
        { value: "a", label: "Relaxed" },
        { value: "b", label: "Adventure" },
      ],
    },
    { id: "start", label: "Start", kind: "date", min: "2026-01-01" },
  ],
  actions: [{ id: "skip", label: "Skip" }],
};

test("accepts a valid form and normalizes it", () => {
  const v = validateInteractiveBlock(form);
  assert.equal(v.type, "form");
  assert.equal(v.actions[0].style, "secondary");
});

test("rejects unknown keys, html-ish handlers and bad kinds", () => {
  assert.equal(validateInteractiveBlock({ ...form, onClick: "alert(1)" }), null);
  assert.equal(
    validateInteractiveBlock({ ...form, fields: [{ id: "x", label: "X", kind: "html" }] }),
    null,
  );
  assert.equal(validateInteractiveBlock({ ...form, version: 2 }), null);
  assert.equal(
    validateInteractiveBlock({ ...form, fields: [{ id: "s", label: "S", kind: "slider" }] }),
    null,
  );
});

test("required and range validation of submitted values", () => {
  const v = validateInteractiveBlock(form);
  const errors = validateFormValues(v, { ...initialFormValues(v), start: "2025-12-31" });
  assert.ok(errors.style);
  assert.ok(errors.start);
  assert.deepEqual(validateFormValues(v, { budget: 5, style: "a", start: "2026-02-01" }), {});
});

test("submission becomes a readable message with option labels", () => {
  const v = validateInteractiveBlock(form);
  const msg = formatSubmission(v, { values: { budget: 3, style: "b", start: "" } });
  assert.match(msg, /Style: Adventure/);
  assert.match(msg, /Budget: 3/);
});

test("table selection modes and row shape", () => {
  const t = {
    version: 1,
    type: "table",
    id: "p",
    title: "Plans",
    columns: [{ id: "n", label: "Name" }],
    rows: [{ id: "r1", cells: ["Basic"] }],
    selection: "single",
  };
  assert.equal(validateInteractiveBlock(t).selection, "single");
  assert.equal(validateInteractiveBlock({ ...t, rows: [{ id: "r1", cells: ["a", "b"] }] }), null);
});

test("splits fenced blocks and leaves invalid ones as text", () => {
  const good = "Hi\n```kova-interactive\n" + JSON.stringify(form) + "\n```\nBye";
  const parts = splitInteractiveContent(good);
  assert.deepEqual(
    parts.map((p) => p.kind),
    ["text", "interactive", "text"],
  );
  const bad = "```kova-interactive\n{not json}\n```";
  assert.deepEqual(splitInteractiveContent(bad), [{ kind: "text", text: bad }]);
});

test("study decks render only bounded text and valid answer options", () => {
  const deck = {
    version: 1,
    type: "quiz",
    id: "practice",
    title: "Practice",
    cards: [
      {
        front: "What is 2 + 2?",
        back: "Four.",
        options: [
          { value: "a", label: "3" },
          { value: "b", label: "4" },
        ],
        answer: "b",
      },
    ],
  };
  assert.equal(validateInteractiveBlock(deck)?.cards[0].answer, "b");
  assert.equal(
    validateInteractiveBlock({ ...deck, cards: [{ ...deck.cards[0], answer: "x" }] }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({ ...deck, cards: [{ ...deck.cards[0], onClick: "x" }] }),
    null,
  );
  assert.equal(
    splitInteractiveContent(
      "Before\n\`\`\`kova-interactive\n" + JSON.stringify(deck) + "\n\`\`\`\nAfter",
    )[1].kind,
    "interactive",
  );
  assert.equal(
    validateInteractiveBlock({
      ...deck,
      type: "flashcards",
      cards: [{ front: "2 + 2", back: "4" }],
    })?.type,
    "flashcards",
  );
});

test("simulation schemas accept bounded controls and reject formulas or unsafe ranges", () => {
  const range = { min: 1, max: 20, step: 1, value: 5 };
  const block = {
    version: 1,
    type: "simulation",
    id: "area",
    title: "Area",
    model: "rectangle",
    inputs: { width: range, height: range },
  };
  assert.equal(validateInteractiveBlock(block)?.type, "simulation");
  assert.equal(validateInteractiveBlock({ ...block, formula: "width * height" }), null);
  assert.equal(validateInteractiveBlock({ ...block, model: "custom" }), null);
  assert.equal(
    validateInteractiveBlock({ ...block, inputs: { width: range, height: { ...range, step: 0 } } }),
    null,
  );
});

test("diagram schemas require unique nodes, real endpoints and inert labels", () => {
  const block = {
    version: 1,
    type: "diagram",
    id: "flow",
    title: "Flow",
    nodes: [
      { id: "a", label: "Start", x: 5, y: 10 },
      { id: "b", label: "Finish", x: 80, y: 70 },
    ],
    edges: [{ from: "a", to: "b", label: "Then" }],
  };
  assert.equal(validateInteractiveBlock(block)?.nodes[0].shape, "box");
  assert.equal(validateInteractiveBlock({ ...block, edges: [{ from: "a", to: "c" }] }), null);
  assert.equal(
    validateInteractiveBlock({ ...block, nodes: [...block.nodes, block.nodes[0]] }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({
      ...block,
      edges: [{ ...block.edges[0], url: "https://example.com" }],
    }),
    null,
  );
});

test("pattern previews only accept a named pattern and two literal colors", () => {
  const block = {
    version: 1,
    type: "pattern",
    id: "palette",
    title: "Pattern",
    pattern: "checks",
    colors: ["#123456", "#abcdef"],
  };
  assert.equal(validateInteractiveBlock(block)?.pattern, "checks");
  assert.equal(
    validateInteractiveBlock({ ...block, colors: ["url(https://example.com)", "#abcdef"] }),
    null,
  );
  assert.equal(validateInteractiveBlock({ ...block, pattern: "custom" }), null);
});

test("file bundles preserve the payload and reject unsafe, duplicate or nested names", () => {
  const file = { name: "report.md", content: "# Results\n" };
  const block = { version: 1, type: "files", id: "report", title: "Report", files: [file] };
  assert.deepEqual(validateInteractiveBlock(block)?.files, [file]);
  assert.equal(
    validateInteractiveBlock({ ...block, files: [{ ...file, name: "../report.md" }] }),
    null,
  );
  assert.equal(validateInteractiveBlock({ ...block, files: [{ ...file, name: "CON.md" }] }), null);
  assert.equal(
    validateInteractiveBlock({ ...block, files: [file, { ...file, name: "REPORT.MD" }] }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({ ...block, files: [{ ...file, name: "index.html" }] }),
    null,
  );
});

test("speech blocks carry only a bounded transcript and no provider instructions", () => {
  const speech = { version: 1, type: "speech", id: "speech", title: "Narration", script: "Hello." };
  assert.equal(validateInteractiveBlock(speech)?.script, "Hello.");
  assert.equal(validateInteractiveBlock({ ...speech, voiceId: "unapproved" }), null);
  assert.equal(validateInteractiveBlock({ ...speech, url: "https://example.com/audio.mp3" }), null);
  assert.equal(validateInteractiveBlock({ ...speech, script: "x".repeat(5001) }), null);
});

test("time, search, and color controls validate and format local input", () => {
  const block = validateInteractiveBlock({
    ...form,
    fields: [
      { id: "time", label: "Time", kind: "time", min: "08:00", max: "18:00", required: true },
      { id: "color", label: "Color", kind: "color", default: "#008844" },
      { id: "term", label: "Search", kind: "search" },
    ],
  });
  assert.ok(block);
  assert.equal(initialFormValues(block).color, "#008844");
  assert.ok(validateFormValues(block, { time: "25:10", color: "url(x)" }).time);
  assert.ok(validateFormValues(block, { time: "07:59", color: "#008844" }).time);
  assert.deepEqual(
    validateFormValues(block, { time: "12:30", color: "#008844", term: "coffee" }),
    {},
  );
  assert.match(
    formatSubmission(block, { values: { time: "12:30", color: "#008844", term: "coffee" } }),
    /Time: 12:30\n- Color: #008844\n- Search: coffee/,
  );
});

test("response maps normalize named coordinates and reject network and out-of-range inputs", () => {
  const block = {
    version: 1,
    type: "map",
    id: "boston",
    title: "Locations",
    places: [{ id: "b", label: "Boston", latitude: 42.36, longitude: -71.06 }],
  };
  assert.equal(validateInteractiveBlock(block)?.places[0].longitude, -71.06);
  assert.equal(validateInteractiveBlock({ ...block, tiles: "https://example.com/" }), null);
  assert.equal(
    validateInteractiveBlock({ ...block, places: [{ ...block.places[0], latitude: 91 }] }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({ ...block, places: [...block.places, ...block.places] }),
    null,
  );
});

test("inline calculators use bounded numeric operations and reject unsupported tokens", () => {
  const block = {
    version: 1,
    type: "widget",
    id: "tax",
    title: "Tax estimator",
    mode: "calculator",
    inputs: [{ id: "amount", kind: "number", label: "Amount", default: 80 }],
    results: [{ label: "Tax", tokens: ["amount", 0.1, "*"], unit: "USD" }],
  };
  const normalized = validateInteractiveBlock(block);
  assert.equal(normalized?.type, "widget");
  assert.equal(evaluateInteractiveCalculation(normalized.results[0].tokens, { amount: 120 }), 12);
  assert.equal(evaluateInteractiveCalculation(["amount", 0, "/"], { amount: 120 }), null);
  for (const tokens of [["amount", "fetch"], ["+"], ["amount", 10], [{ op: "*" }]]) {
    assert.equal(
      validateInteractiveBlock({ ...block, results: [{ label: "Example", tokens }] }),
      null,
    );
  }
});

test("custom graphics accept only bounded geometry and textual data", () => {
  const graphic = {
    version: 1,
    type: "graphic",
    id: "plot",
    title: "Contour",
    width: 600,
    height: 360,
    layers: [{ label: "Elevation", marks: [{ kind: "path", d: "M20 30 L60 90", label: "200 m" }] }],
  };
  assert.deepEqual(validateInteractiveBlock(graphic), graphic);
  for (const mark of [
    { kind: "path", d: "M0,0 <svg>" },
    { kind: "circle", x: 200_000, y: 0, r: 10 },
    { kind: "text", x: 1, y: 2, text: "Label", onClick: "fetch()" },
  ]) {
    assert.equal(
      validateInteractiveBlock({ ...graphic, layers: [{ label: "Plot", marks: [mark] }] }),
      null,
    );
  }
});

test("image-based quizzes and galleries validate image-only sources", () => {
  const image = { src: "https://images.kovagpt.com/sample.png", alt: "A blue square" };
  const gallery = {
    version: 1,
    type: "gallery",
    id: "images",
    title: "Compare samples",
    mode: "comparison",
    images: [image, image],
  };
  assert.deepEqual(validateInteractiveBlock(gallery), gallery);
  for (const src of [
    "https://localhost/item.png",
    "javascript:alert(1)",
    "data:image/svg+xml;base64,AAAA",
    "https://name:password@images.kovagpt.com/sample.png",
  ]) {
    assert.equal(
      validateInteractiveBlock({ ...gallery, images: [image, { ...image, src }] }),
      null,
    );
  }
  const quiz = {
    version: 1,
    type: "quiz",
    id: "identify",
    title: "What is shown?",
    cards: [
      {
        front: "Which shows a square?",
        back: "A has four equal sides.",
        image,
        options: [
          { value: "a", label: "Image A", image },
          { value: "b", label: "Image B" },
        ],
        answer: "a",
      },
    ],
  };
  assert.deepEqual(validateInteractiveBlock(quiz).cards[0].options[0].image, image);
});

test("bounded visual programs can update declared state and reject unsupported operations", () => {
  const program = {
    version: 1,
    type: "program",
    id: "physics",
    title: "Physics",
    width: 400,
    height: 200,
    variables: [{ id: "position", value: 20 }],
    inputs: [{ id: "speed", label: "Speed", kind: "slider", min: 1, max: 10, default: 5 }],
    actions: [{ label: "Advance", updates: { position: ["position", "speed", "+"] } }],
    marks: [{ kind: "circle", label: "Mass", x: ["position"], y: [100], r: [5] }],
    results: [{ label: "Position", tokens: ["position"] }],
    editable: true,
  };
  const validated = validateInteractiveBlock(program);
  assert.equal(validated?.type, "program");
  assert.equal(validateInteractiveBlock({ ...program, renderer: "webgl" })?.renderer, "webgl");
  assert.equal(validateInteractiveBlock({ ...program, renderer: "canvas" })?.renderer, "canvas");
  assert.equal(validateInteractiveBlock({ ...program, renderer: "script" }), null);
  assert.equal(
    evaluateInteractiveCalculation(validated.actions[0].updates.position, {
      position: 20,
      speed: 5,
    }),
    25,
  );
  assert.equal(validateInteractiveBlock({ ...program, script: "fetch('/')" }), null);
  assert.equal(
    validateInteractiveBlock({
      ...program,
      actions: [{ label: "Set speed", updates: { speed: [5] } }],
    }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({
      ...program,
      marks: [{ ...program.marks[0], x: [1, "+"] }],
    }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({
      ...program,
      tick: { ms: 1, updates: { position: [5] } },
    }),
    null,
  );
});

test("visual apps validate scoped pointer input and bounded keyboard bindings", () => {
  const updates = { x: ["$pointerX"] };
  const action = { label: "Move", key: "ArrowRight", when: ["x"], updates: { x: ["x", 1, "+"] } };
  const program = {
    version: 1,
    type: "program",
    id: "marker",
    title: "Place marker",
    width: 300,
    height: 200,
    variables: [{ id: "x", value: 0 }],
    inputs: [],
    actions: [action],
    marks: [{ kind: "circle", label: "Dot", x: ["x"], y: [120], r: [5], when: ["x"] }],
    pointer: { label: "Place marker", updates },
    results: [],
  };
  assert.deepEqual(validateInteractiveBlock(program), program);
  assert.equal(validateInteractiveBlock({ ...program, actions: [{ ...action, updates }] }), null);
  assert.equal(validateInteractiveBlock({ ...program, actions: [action, action] }), null);
  assert.equal(
    validateInteractiveBlock({ ...program, actions: [{ ...action, key: "Escape" }] }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({
      ...program,
      pointer: { label: "Place marker", updates: { y: [0] } },
    }),
    null,
  );
  assert.equal(
    validateInteractiveBlock({ ...program, marks: [{ ...program.marks[0], when: ["$pointerX"] }] }),
    null,
  );
});

test("dashboard filters share real data and calendar validates dates", () => {
  const data = [
    { name: "A", value: 8, group: "Junior" },
    { name: "B", value: 9, group: "Senior" },
  ];
  const dashboard = {
    version: 1,
    type: "dashboard",
    id: "comparison",
    title: "Comparison",
    filter: { field: "group", label: "Group" },
    charts: [
      { type: "bar", data },
      { type: "line", data },
    ],
  };
  assert.deepEqual(validateInteractiveBlock(dashboard)?.charts[0].data, data);
  assert.equal(
    validateInteractiveBlock({ ...dashboard, filter: { field: "missing", label: "Missing" } }),
    null,
  );
  const calendar = {
    version: 1,
    type: "calendar",
    id: "dates",
    title: "Dates",
    date: "2028-02-29",
    events: [{ date: "2028-02-29", title: "Leap day" }],
  };
  assert.equal(validateInteractiveBlock(calendar)?.events[0].title, "Leap day");
  assert.equal(validateInteractiveBlock({ ...calendar, date: "2027-02-29" }), null);
});
