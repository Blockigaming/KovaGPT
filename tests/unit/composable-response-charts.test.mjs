import assert from "node:assert/strict";
import test from "node:test";
import { parseChartSpec, extractCharts } from "../../src/components/chat-chart-utils.ts";
import { splitGenerativeContent } from "../../src/lib/generative-ui.mjs";

test("a chart survives alongside a calendar widget in response order", () => {
  const chart =
    '\x60\x60\x60kova-chart\n{"type":"bar","data":[{"name":"A","value":4}]}\n\x60\x60\x60';
  const widget =
    '\x60\x60\x60kova-ui\n{"version":1,"type":"date","title":"Choose a day","value":""}\n\x60\x60\x60';
  const parts = splitGenerativeContent(chart + "\n\n" + widget);
  assert.equal(parts[1]?.kind, "widget");
  assert.equal(extractCharts(parts[0].text)[0].kind, "chart");
});

test("invalid chart cells and color metadata fall back to text", () => {
  assert.equal(parseChartSpec('{"type":"bar","data":[{"x":{"nested":1}}]}'), null);
  assert.equal(parseChartSpec('{"type":"bar","colors":"red","data":[{"x":1}]}'), null);
});

test("heatmaps and radar charts use the same bounded data contract", () => {
  for (const type of ["heatmap", "radar"]) {
    assert.equal(
      parseChartSpec(
        JSON.stringify({
          type,
          xKey: "name",
          keys: ["score"],
          data: [{ name: "A", score: 4 }],
        }),
      )?.type,
      type,
    );
  }
  assert.equal(
    parseChartSpec('{"type":"heatmap","keys":["score","score"],"data":[{"score":4}]}'),
    null,
  );
  assert.equal(parseChartSpec('{"type":"radar","colors":["#12345"],"data":[{"score":4}]}'), null);
});

test("nested chart and study examples remain literal while top-level fences compose", async () => {
  const { splitInteractiveContent } = await import("../../src/lib/interactive-ui.mjs");
  const fence = "`".repeat(3);
  const outer = fence + "`";
  const chart = fence + 'kova-chart\n{"type":"bar","data":[{"score":4}]}\n' + fence;
  const quiz =
    fence +
    'kova-interactive\n{"version":1,"type":"flashcards","id":"test","title":"Study","cards":[{"front":"A","back":"B"}]}\n' +
    fence;
  const sample = [outer + "md", chart, quiz, outer].join("\n") + "\n";
  assert.deepEqual(extractCharts(sample), [{ kind: "text", value: sample }]);
  assert.deepEqual(splitInteractiveContent(sample), [{ kind: "text", text: sample }]);
  assert.equal(extractCharts(sample + chart)[1].kind, "chart");
  assert.equal(splitInteractiveContent(sample + quiz)[1].kind, "interactive");
});

test("candlesticks preserve valid ranges and reject inconsistent OHLC", () => {
  const candle = {
    type: "candlestick",
    data: [{ name: "Monday", open: 3, close: 1, high: 4, low: 0 }],
  };
  assert.equal(parseChartSpec(JSON.stringify(candle))?.type, "candlestick");
  assert.equal(
    parseChartSpec(JSON.stringify({ ...candle, data: [{ ...candle.data[0], high: 2 }] })),
    null,
  );
  assert.equal(
    parseChartSpec(JSON.stringify({ ...candle, data: [{ ...candle.data[0], low: 2 }] })),
    null,
  );
});

test("histogram assigns the final edge and repeated measurements to exactly one bin", async () => {
  const { histogramRows } = await import("../../src/components/chat-chart-utils.ts");
  const spec = { type: "histogram", data: [0, 1, 2, 3].map((value) => ({ value })) };
  assert.deepEqual(
    histogramRows(spec, "value").map((bin) => bin.count),
    [2, 2],
  );
  assert.deepEqual(histogramRows({ ...spec, data: [{ value: 7 }, { value: 7 }] }, "value"), [
    { range: "Bin 1", lower: 7, upper: 7, count: 2 },
  ]);
  assert.deepEqual(histogramRows(spec, "absent"), []);
});

test("bubble and treemap specs preserve their size data and reject invalid metadata", () => {
  const points = {
    type: "bubble",
    xKey: "x",
    keys: ["y"],
    sizeKey: "volume",
    data: [{ x: 2, y: 3, volume: 5 }],
  };
  assert.deepEqual(parseChartSpec(JSON.stringify(points)), points);
  assert.equal(parseChartSpec(JSON.stringify({ ...points, sizeKey: " " })), null);
  assert.equal(
    parseChartSpec('{"type":"treemap","data":[{"name":"A","value":9}]}')?.type,
    "treemap",
  );
});

test("Sankey data preserves weighted links and rejects disconnected cycles", async () => {
  const { sankeyData } = await import("../../src/components/chat-chart-utils.ts");
  const spec = {
    type: "sankey",
    data: [
      { source: "A", target: "B", value: 3 },
      { source: "B", target: "C", value: 2 },
    ],
  };
  assert.deepEqual(sankeyData(spec), {
    nodes: [{ name: "A" }, { name: "B" }, { name: "C" }],
    links: [
      { source: 0, target: 1, value: 3 },
      { source: 1, target: 2, value: 2 },
    ],
  });
  assert.equal(
    parseChartSpec(
      JSON.stringify({
        ...spec,
        data: [
          ...spec.data,
          { source: "X", target: "Y", value: 1 },
          { source: "Y", target: "X", value: 1 },
        ],
      }),
    ),
    null,
  );
  assert.equal(
    parseChartSpec(JSON.stringify({ ...spec, data: [...spec.data, spec.data[0]] })),
    null,
  );
});

test("waterfalls preserve signed changes and range charts require ordered bounds", async () => {
  const { rangeChartRows } = await import("../../src/components/chat-chart-utils.ts");
  const spec = {
    type: "waterfall",
    data: [
      { name: "Start", value: 8 },
      { name: "Drop", value: -11 },
    ],
  };
  assert.deepEqual(rangeChartRows(spec), [
    { label: "Start", interval: [0, 8], detail: 8 },
    { label: "Drop", interval: [-3, 8], detail: -11 },
  ]);
  assert.equal(parseChartSpec('{"type":"range","data":[{"low":5,"high":4}]}'), null);
  assert.equal(parseChartSpec('{"type":"range","data":[{"low":4,"high":5}]}')?.type, "range");
});

const parseCatalogChart = (type, data, options = {}) =>
  parseChartSpec(JSON.stringify({ type, data, ...options }));

test("catalog chart names parse only with renderable specialty data", () => {
  for (const [type, data] of [
    ["dumbbell", [{ name: "A", low: 3, high: 5 }]],
    ["nested-donut", [{ name: "A", group: "Total", value: 5 }]],
    ["polar", [{ angle: 0, radius: 5 }]],
    ["dendrogram", [{ name: "A/B" }, { name: "A/C" }]],
    ["packed-bubble", [{ name: "A", value: 5 }]],
    ["network", [{ source: "A", target: "B" }]],
    ["geographic-flow", [{ lat: 20, lon: 30, toLat: 35, toLon: 50, value: 5 }]],
    ["heikin-ashi", [{ name: "A", open: 4, high: 6, low: 3, close: 5 }]],
  ]) {
    assert.equal(parseCatalogChart(type, data)?.type, type, type);
  }
  assert.equal(parseCatalogChart("polar", [{ angle: 0, radius: -5 }]), null);
  assert.equal(parseCatalogChart("dumbbell", [{ low: 5, high: 3 }]), null);
  assert.equal(
    parseCatalogChart("geographic-flow", [{ lat: 100, lon: 30, toLat: 35, toLon: 50, value: 5 }]),
    null,
  );
});

test("population pyramids normalize sides and matrix variants preserve labels", () => {
  const pyramid = parseCatalogChart(
    "population-pyramid",
    [{ name: "20–29", groupA: 21, groupB: -23 }],
    { keys: ["groupA", "groupB"] },
  );
  assert.equal(pyramid?.type, "diverging-bar");
  assert.deepEqual(pyramid.data, [{ name: "20–29", groupA: -21, groupB: 23 }]);
  const clustered = parseCatalogChart(
    "clustered-heatmap",
    [
      { name: "A", x: 2 },
      { name: "B", x: 100 },
      { name: "C", x: 3 },
    ],
    { keys: ["x"] },
  );
  assert.deepEqual(
    clustered?.data.map(({ name }) => name),
    ["A", "C", "B"],
  );
});

test("conversion funnels accept ordered cohorts and reject increasing stage counts", () => {
  const data = [
    { name: "Visit", count: 100 },
    { name: "Start", count: 60 },
    { name: "Finish", count: 48 },
  ];
  const spec = parseCatalogChart("conversion-funnel", data);
  assert.deepEqual(spec?.keys, ["count"]);
  assert.equal(parseCatalogChart("conversion-funnel", [...data].reverse()), null);
});

test("PERT and critical path charts compute dependency order and critical slack", async () => {
  const { projectSchedule } = await import("../../src/components/project-chart-data.ts");
  const data = [
    { id: "delivery", name: "Delivery", duration: 1, dependsOn: "review|build" },
    { id: "review", name: "Review", duration: 2, dependsOn: "design" },
    { id: "design", name: "Design", duration: 2 },
    { id: "build", name: "Build", duration: 4, dependsOn: "design" },
  ];
  const spec = parseChartSpec(JSON.stringify({ type: "critical-path", data }));
  assert.ok(spec);
  const schedule = projectSchedule(spec);
  assert.equal(schedule.duration, 7);
  assert.deepEqual(
    schedule.tasks.map(({ id, start, slack, critical }) => [id, start, slack, critical]),
    [
      ["design", 0, 0, true],
      ["review", 2, 2, false],
      ["build", 2, 0, true],
      ["delivery", 6, 0, true],
    ],
  );
  assert.equal(
    parseChartSpec(
      JSON.stringify({
        type: "critical-path",
        data: data.map((row) => (row.id === "design" ? { ...row, dependsOn: "delivery" } : row)),
      }),
    ),
    null,
  );
  const pert = parseChartSpec(
    JSON.stringify({
      type: "pert",
      data: [{ id: "build", name: "Build", optimistic: 2, likely: 3, pessimistic: 10 }],
    }),
  );
  assert.equal(projectSchedule(pert).duration, 4);
});

test("customer journey charts preserve ordered stage scores", async () => {
  const { journeyStages } = await import("../../src/components/project-chart-data.ts");
  const spec = parseChartSpec(
    JSON.stringify({
      type: "customer-journey",
      data: [
        { name: "Explore", value: 2 },
        { name: "Try", value: 4, details: "Compare options" },
      ],
    }),
  );
  assert.deepEqual(journeyStages(spec), [
    { name: "Explore", score: 2, details: "" },
    { name: "Try", score: 4, details: "Compare options" },
  ]);
});

test("wind rose bearings use the compass rather than input order", async () => {
  const { specialtyChartKeys, windBearings } =
    await import("../../src/components/specialty-chart-data.ts");
  const spec = parseChartSpec(
    JSON.stringify({
      type: "wind-rose",
      data: [
        { name: "Southwest", calm: 3 },
        { name: "N", calm: 4 },
        { name: "East", angle: 90, calm: 2 },
      ],
    }),
  );
  assert.ok(spec);
  assert.deepEqual(windBearings(spec), { bearings: [225, 0, 90], span: 90 });
  assert.deepEqual(specialtyChartKeys(spec), ["calm"]);
});

test("a missing chart closing fence never exposes JSON or swallows the explanation", () => {
  const spec = {
    type: "diverging-bar",
    title: "Sample comparison",
    xKey: "topic",
    keys: ["Alpha", "Beta"],
    colors: ["#3b82f6", "#ef4444"],
    data: [{ topic: "One", Alpha: -2, Beta: 3 }],
  };
  const prefix = "Before\n\n" + "\x60\x60\x60kova-chart\n";
  const explanation = "\n**How to read it:** These values are illustrative.";
  for (const suffix of ["", "\n\x60\x60\x60\n"]) {
    assert.deepEqual(extractCharts(prefix + JSON.stringify(spec) + explanation + suffix), [
      { kind: "text", value: "Before\n\n" },
      { kind: "chart", spec },
      { kind: "text", value: explanation + (suffix ? "\n" : "") },
    ]);
  }
});

test("partial and invalid reserved chart blocks show a status instead of raw JSON", () => {
  const fence = "\x60\x60\x60kova-chart\n";
  assert.deepEqual(extractCharts(fence + '{"type":"bar","data":['), [
    { kind: "chart-unavailable" },
  ]);
  assert.deepEqual(
    extractCharts(fence + '{"type":"bar","data":[{"x":{"invalid":1}}]}\n\x60\x60\x60'),
    [{ kind: "chart-unavailable" }],
  );
  const spec = { type: "bar", data: [{ name: 'Braces } and "quoted" text', value: 2 }] };
  assert.deepEqual(extractCharts(fence + JSON.stringify(spec)), [{ kind: "chart", spec }]);
});

test("an unclosed chart preserves the next chart and interactive block boundaries", async () => {
  const { splitInteractiveContent } = await import("../../src/lib/interactive-ui.mjs");
  const fence = "`".repeat(3);
  const first = { type: "bar", title: "First", data: [{ name: "A", value: 4 }] };
  const second = { type: "bar", title: "Second", data: [{ name: "A", value: 8 }] };
  const prefix = `${fence}kova-chart\n${JSON.stringify(first)}\n\nExplanation.\n\n`;
  const nextChart = `${fence}kova-chart\n${JSON.stringify(second)}\n${fence}\n\nAfter.`;
  const parts = extractCharts(prefix + nextChart);
  assert.deepEqual(
    parts.filter((part) => part.kind === "chart").map((part) => part.spec),
    [first, second],
  );
  assert.equal(
    parts
      .filter((part) => part.kind === "text")
      .map((part) => part.value)
      .join(""),
    "\n\nExplanation.\n\n\nAfter.",
  );

  const quiz = {
    version: 1,
    type: "flashcards",
    id: "study",
    title: "Study",
    cards: [{ front: "A", back: "B" }],
  };
  const nextInteractive = `${fence}kova-interactive\n${JSON.stringify(quiz)}\n${fence}\n\nAfter.`;
  const interactiveParts = extractCharts(prefix + nextInteractive).flatMap((part) =>
    part.kind === "text" ? splitInteractiveContent(part.value) : [],
  );
  assert.equal(interactiveParts.filter((part) => part.kind === "interactive").length, 1);
  assert.equal(interactiveParts.at(-1)?.text, "\nAfter.");
});

test("chart recovery keeps nested examples literal and shares the eight-chart limit", () => {
  const fence = "`".repeat(3);
  const spec = { type: "bar", data: [{ name: "A", value: 4 }] };
  const unclosed = `${fence}kova-chart\n${JSON.stringify(spec)}\n\n`;
  const literal = `${fence}\x60md\n${unclosed}${fence}\n${fence}\x60\n`;
  assert.deepEqual(extractCharts(unclosed + literal), [
    { kind: "chart", spec },
    { kind: "text", value: literal },
  ]);
  const many = extractCharts(unclosed.repeat(10) + fence);
  assert.equal(many.filter((part) => part.kind === "chart").length, 8);
  assert.equal(many.filter((part) => part.kind === "chart-unavailable").length, 2);
  assert.equal(
    many.some((part) => part.kind === "text" && part.value.includes("kova-chart")),
    false,
  );
});
