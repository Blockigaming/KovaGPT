import assert from "node:assert/strict";
import test from "node:test";
import {
  chartControlsFor,
  chartCsv,
  chartSeriesKeys,
  chartXValue,
  equationData,
  fitLinearTrend,
  normalizeChartWindow,
  publishChartView,
  selectChartData,
  subscribeChartView,
  withChartTrend,
} from "../../src/lib/chart-workbench.mjs";

const line = {
  type: "line",
  xKey: "x",
  keys: ["y"],
  data: [
    { x: 0, y: 3 },
    { x: 2, y: 7 },
    { x: 5, y: 13 },
  ],
};

test("chart controls respect semantic data requirements", () => {
  assert.equal(chartControlsFor(line).regression, true);
  assert.equal(chartControlsFor(line).forecast, true);
  assert.equal(chartControlsFor({ ...line, type: "histogram" }).regression, false);
  assert.equal(chartControlsFor({ ...line, type: "candlestick" }).editable, false);
  assert.equal(chartControlsFor({ ...line, type: "surface" }).filter, false);
  assert.equal(chartControlsFor({ ...line, type: "scene" }).range, false);
  assert.equal(chartControlsFor({ ...line, data: [...line.data].reverse() }).forecast, false);
  assert.equal(
    chartControlsFor({
      ...line,
      data: [
        { x: "First", y: 3 },
        { x: "Second", y: 8 },
      ],
    }).regression,
    false,
  );
  assert.deepEqual(chartSeriesKeys({ ...line, data: [...line.data, { x: 6, y: 15, extra: 2 }] }), [
    "y",
  ]);
});

test("filtered view and bounded row windows leave source data intact", () => {
  const spec = {
    type: "bar",
    xKey: "name",
    data: [
      { name: "Alpha", value: 3 },
      { name: "Beta", value: 5 },
      { name: "Alpine", value: 8 },
    ],
  };
  const before = structuredClone(spec);
  const view = selectChartData(spec, { query: "al", start: 1, end: 100 });
  assert.deepEqual(view.rowIndexes, [2]);
  assert.equal(view.total, 2);
  assert.deepEqual(spec, before);
  assert.deepEqual(normalizeChartWindow(-50, 900, 3), [0, 3]);
  assert.deepEqual(normalizeChartWindow(8, 2, 3), [2, 3]);
  assert.deepEqual(selectChartData(spec, { query: "no such label" }).data, []);
  const hierarchy = {
    type: "sunburst",
    xKey: "name",
    data: [
      { name: "A/One", value: 1 },
      { name: "A/Two", value: 2 },
      { name: "B/One", value: 3 },
    ],
  };
  assert.deepEqual(selectChartData(hierarchy, { prefix: "A" }).rowIndexes, [0, 1]);
});

test("least squares uses numerical x spacing and a stable centered timestamp fit", () => {
  const fit = fitLinearTrend(line.data, "x", "y");
  assert.ok(Math.abs(fit.slope - 2) < 1e-12);
  assert.ok(Math.abs(fit.intercept - 3) < 1e-12);
  assert.equal(fit.rSquared, 1);
  const dates = [
    { date: "2026-12-01", y: 10 },
    { date: "2026-12-03", y: 14 },
    { date: "2026-12-06", y: 20 },
  ];
  assert.ok(Math.abs(fitLinearTrend(dates, "date", "y").slope * 86_400_000 - 2) < 1e-10);
  assert.equal(chartXValue("2026-12-03"), Date.parse("2026-12-03"));
  assert.equal(chartXValue("Category A"), null);
  assert.equal(
    fitLinearTrend(
      [
        { x: 1, y: 2 },
        { x: 1, y: 5 },
      ],
      "x",
      "y",
    ),
    null,
  );
  assert.equal(fitLinearTrend([{ x: 1, y: 2 }], "x", "y"), null);
});

test("forecast estimates have separate labels and never overwrite observed values", () => {
  const before = structuredClone(line);
  const { spec, models } = withChartTrend(line, { trend: true, forecast: 3 });
  assert.equal(models.length, 1);
  assert.equal(spec.data.length, 6);
  assert.equal(spec.data[0].y, 3);
  assert.equal(spec.data[3].y, undefined);
  assert.ok(Math.abs(spec.data[3]["y (linear extrapolation)"] - (spec.data[3].x * 2 + 3)) < 1e-10);
  assert.equal(spec.data[3].x, 7.5, "Even-length interval samples use the arithmetic median");
  assert.equal(spec.data[3]["y (linear trend)"], undefined);
  assert.deepEqual(line, before);
  assert.ok(spec.keys.includes("y (linear extrapolation)"));
  assert.equal(
    withChartTrend({ ...line, type: "candlestick" }, { trend: true, forecast: 5 }).spec.data.length,
    3,
  );
});

test("CSV exports exact data and escapes formula-like text and quotes", () => {
  const text = chartCsv({
    type: "bar",
    data: [
      { name: '=HYPERLINK("bad")', value: -3 },
      { name: 'A, "B"\nC', value: 2 },
    ],
  });
  assert.match(text, /"'=HYPERLINK\(""bad""\)"/);
  assert.match(text, /"-3"/);
  assert.match(text, /"A, ""B""\nC"/);
});

test("equation templates compute values without evaluating supplied code", () => {
  assert.deepEqual(equationData({ family: "linear", a: 2, b: 3, min: 0, max: 1, count: 2 }), [
    { x: 0, y: 3 },
    { x: 1, y: 5 },
  ]);
  assert.deepEqual(equationData({ family: "globalThis.fetch('https://example.com')" }), []);
  assert.deepEqual(equationData({ family: "__proto__" }), []);
  assert.deepEqual(equationData({ a: Infinity }), []);
  assert.equal(equationData({ count: 10_000 }).length, 500);
});

test("synchronized chart windows stay inside their owner and message scope", () => {
  const received = [],
    anotherMessage = [],
    anotherOwner = [];
  const remove = subscribeChartView("owner-a:message-a", (view) => received.push(view));
  const removeMessage = subscribeChartView("owner-a:message-b", (view) =>
    anotherMessage.push(view),
  );
  const removeOwner = subscribeChartView("owner-b:message-a", (view) => anotherOwner.push(view));
  publishChartView("owner-a:message-a", "chart-a", 0.25, 0.75);
  assert.deepEqual(received, [{ sender: "chart-a", start: 0.25, end: 0.75 }]);
  assert.deepEqual(anotherMessage, []);
  assert.deepEqual(anotherOwner, []);
  publishChartView("owner-a:message-a", "chart-a", -0.5, 2);
  assert.equal(received.length, 1);
  assert.deepEqual(Object.keys(received[0]).sort(), ["end", "sender", "start"]);
  remove();
  removeMessage();
  removeOwner();
  publishChartView("owner-a:message-a", "chart-a", 0, 1);
  assert.equal(received.length, 1);
});
