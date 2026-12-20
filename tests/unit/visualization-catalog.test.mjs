import assert from "node:assert/strict";
import test from "node:test";
import {
  VISUALIZATION_CATALOG,
  VISUALIZATION_CAPABILITIES,
  CATALOG_NATIVE_TYPES,
  getVisualization,
  visualizationInstructionsForRequest,
} from "../../src/lib/visualization-catalog.mjs";
import {
  CATALOG_CHART_TYPES,
  CHART_TYPES,
  EXTRA_CHART_TYPES,
  parseChartSpec,
} from "../../src/components/chat-chart-utils.ts";
import {
  empiricalCdf,
  sceneRowsValid,
  heikinAshi,
  hexBins,
  satelliteImageUrl,
  ternaryPoint,
  trackPosition,
} from "../../src/lib/chart-catalog-math.mjs";
import { visualizationFixture } from "../fixtures/visualization-catalog-fixtures.mjs";
import { normaliser } from "../../src/lib/chart-extra-math.mjs";

test("3D coordinate normalization keeps extreme finite and tiny ranges visible", () => {
  const extreme = normaliser([-1e308, 0, 1e308]);
  assert.deepEqual([-1e308, 0, 1e308].map(extreme), [-0.5, 0, 0.5]);
  const tiny = normaliser([Number.MIN_VALUE, Number.MIN_VALUE * 2]);
  assert.deepEqual([Number.MIN_VALUE, Number.MIN_VALUE * 2].map(tiny), [-0.5, 0.5]);
  assert.equal(normaliser([7, 7])(7), 0);
});

test("the complete owner catalog retains all 340 numbered names, 14 families and 26 capabilities", () => {
  assert.equal(VISUALIZATION_CATALOG.length, 340);
  assert.equal(VISUALIZATION_CAPABILITIES.length, 26);
  assert.equal(new Set(VISUALIZATION_CATALOG.map((entry) => entry.slug)).size, 340);
  assert.equal(new Set(VISUALIZATION_CATALOG.map((entry) => entry.family)).size, 14);
  assert.deepEqual(
    VISUALIZATION_CATALOG.map((entry) => entry.id),
    Array.from({ length: 340 }, (_, i) => i + 1),
  );
  for (const [id, name] of [
    [1, "Line chart"],
    [26, "Histogram"],
    [56, "Candlestick chart"],
    [86, "Treemap"],
    [111, "Radar chart"],
    [126, "Timeline"],
    [146, "Choropleth map"],
    [166, "Linear function graph"],
    [196, "3D scatter plot"],
    [216, "Heatmap"],
    [231, "Bode plot"],
    [261, "Flowchart"],
    [286, "Word cloud"],
    [316, "Neural network diagram"],
    [340, "Hyperparameter optimization plot"],
  ])
    assert.equal(getVisualization(id)?.name, name);
  assert.deepEqual([...CATALOG_NATIVE_TYPES], [...CATALOG_CHART_TYPES]);
  const modes = [...CHART_TYPES, ...EXTRA_CHART_TYPES, ...CATALOG_CHART_TYPES];
  assert.equal(new Set(modes).size, modes.length);
  for (const entry of VISUALIZATION_CATALOG) {
    assert.ok(modes.includes(entry.renderer), entry.name);
    assert.ok(entry.dataRequirements.length > 30, entry.name);
    assert.equal(entry.verification, "not-individually-verified");
  }
});

test("all 340 catalog entries have a valid bounded renderer contract without changing identity", () => {
  for (const entry of VISUALIZATION_CATALOG) {
    const result = parseChartSpec(JSON.stringify(visualizationFixture(entry)));
    assert.ok(result, `${entry.id}: ${entry.name} (${entry.renderer})`);
    assert.equal(result.type, entry.renderer);
    assert.equal(result.catalogId, entry.id);
  }
});

test("catalog names and slugs resolve but cannot silently relabel a different visualization", () => {
  const data = [{ name: "A", value: 2 }];
  assert.equal(
    parseChartSpec(JSON.stringify({ visualization: "Waffle chart", data }))?.type,
    "unit",
  );
  assert.equal(parseChartSpec(JSON.stringify({ type: "waffle-chart", data }))?.catalogId, 22);
  assert.equal(parseChartSpec(JSON.stringify({ type: "bar", catalogId: 22, data })), null);
  assert.equal(parseChartSpec(JSON.stringify({ catalogId: 341, data })), null);
  assert.equal(parseChartSpec(JSON.stringify({ type: "scatter", data })), null);
  assert.equal(parseChartSpec(JSON.stringify({ type: "surface", data })), null);
  assert.equal(
    parseChartSpec(
      JSON.stringify({ type: "gantt", data: [{ start: "2026-02-30", end: "2026-03-01" }] }),
    ),
    null,
  );
});

test("declarative geometry rejects code, links, extra handlers, invalid points and unbounded marks", () => {
  const base = visualizationFixture(getVisualization(276));
  for (const row of [
    { mark: "image", href: "https://example.com" },
    { mark: "line", x: 0, y: 0, x2: 10, y2: 10, onClick: "alert(1)" },
    { mark: "rect", x: 0, y: 0, width: 10, height: 10, fill: "url(https://example.com)" },
    { mark: "polygon", points: "0,0 20,0 script" },
    { mark: "text", x: 0, y: 0, text: "Hello", fontSize: 10000 },
    { mark: "arc", x: 10, y: 10, r: 5, inner: 10, start: 0, end: 90 },
  ])
    assert.equal(parseChartSpec(JSON.stringify({ ...base, data: [row] })), null);
  assert.ok(
    parseChartSpec(
      JSON.stringify({
        ...base,
        data: [{ mark: "text", x: 20, y: 20, text: "<script>alert(1)</script>" }],
      }),
    ),
  );
});

test("scene geometry fits the documented viewport and prototype names remain false predicates", () => {
  for (const mark of ["constructor", "toString", "__proto__"])
    assert.equal(sceneRowsValid([{ mark }]), false);
  for (const rows of [
    null,
    {},
    [null],
    [{ mark: "circle", x: 900000, y: 900000, r: 20 }],
    [{ mark: "line", x: 0, y: 0, x2: 1001, y2: 601 }],
    [{ mark: "polygon", points: "0,0 1001,0 0,600" }],
    [{ mark: "rect", x: 900, y: 500, width: 200, height: 200 }],
  ])
    assert.equal(sceneRowsValid(rows), false);
  assert.equal(sceneRowsValid([{ mark: "line", x: 0, y: 0, x2: 1000, y2: 600 }]), true);
});

test("ECDF duplicates contribute to the same probability step and frequency count", () => {
  assert.deepEqual(empiricalCdf([2, 1, 2, 4]), [
    { x: 1, y: 0.25 },
    { x: 2, y: 0.75 },
    { x: 4, y: 1 },
  ]);
  assert.deepEqual(empiricalCdf([2, 1, 2, 4], true), [
    { x: 1, y: 1 },
    { x: 2, y: 3 },
    { x: 4, y: 4 },
  ]);
});

test("Heikin-Ashi uses the preceding smoothed candle and preserves valid extremes", () => {
  const result = heikinAshi([
    { open: 10, close: 12, high: 15, low: 8 },
    { open: 12, close: 14, high: 17, low: 10 },
  ]);
  assert.deepEqual(result, [
    { open: 11, close: 11.25, high: 15, low: 8 },
    { open: 11.125, close: 13.25, high: 17, low: 10 },
  ]);
});

test("hexagonal binning conserves every observation and ternary normalization preserves vertices", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 40, y: 50 },
    { x: -20, y: 10 },
  ];
  assert.equal(
    hexBins(points).reduce((sum, bin) => sum + bin.count, 0),
    points.length,
  );
  assert.deepEqual(ternaryPoint(1, 0, 0), { x: 300, y: 32 });
  assert.deepEqual(ternaryPoint(0, 1, 0), { x: 60, y: 300 });
  assert.deepEqual(ternaryPoint(1, 1, 1), ternaryPoint(10, 10, 10));
});

test("satellite imagery uses the fixed NASA provider, real dates and geographic bounds", () => {
  const row = { date: "2021-09-21", west: -180, south: -90, east: 180, north: 90 };
  const url = new URL(satelliteImageUrl(row));
  assert.equal(url.origin, "https://gibs.earthdata.nasa.gov");
  assert.equal(url.searchParams.get("BBOX"), "-180,-90,180,90");
  assert.equal(url.searchParams.get("SRS"), "EPSG:4326");
  assert.equal(url.searchParams.get("LAYERS"), "MODIS_Terra_CorrectedReflectance_TrueColor");
  for (const change of [
    { date: "2026-02-30" },
    { date: "9999-12-31" },
    { layer: "constructor" },
    { layer: "../../token" },
    { url: "https://example.com" },
    { west: 200 },
    { east: -180 },
  ])
    assert.equal(satelliteImageUrl({ ...row, ...change }), null);
});

test("movement interpolation takes the short antimeridian path and volume data must be a full grid", () => {
  const rows = [
    { time: 0, lat: 0, lon: 170 },
    { time: 10, lat: 20, lon: -170 },
  ];
  assert.deepEqual(trackPosition(rows, 5), { lat: 10, lon: -180 });
  assert.deepEqual(trackPosition(rows, -1), { lat: 0, lon: 170 });
  assert.deepEqual(trackPosition(rows, 11), { lat: 20, lon: -170 });
  const volume = visualizationFixture(getVisualization(206));
  assert.ok(parseChartSpec(JSON.stringify(volume)));
  assert.equal(parseChartSpec(JSON.stringify({ ...volume, data: volume.data.slice(1) })), null);
  assert.equal(
    parseChartSpec(JSON.stringify({ ...volume, data: [...volume.data.slice(1), volume.data[1]] })),
    null,
  );
  assert.equal(
    parseChartSpec(
      JSON.stringify({ ...volume, data: volume.data.map((r, i) => (i ? r : { ...r, value: 5 })) }),
    ),
    null,
  );
});

test("catalog prompting is absent for ordinary turns and bounded to relevant schemas", () => {
  assert.equal(visualizationInstructionsForRequest("Read my recent email"), "");
  const prompt = visualizationInstructionsForRequest("Make a beeswarm plot of these observations");
  assert.match(prompt, /catalogId 33/);
  assert.doesNotMatch(prompt, /Satellite map|Bode plot/);
  assert.ok(prompt.length < 2000);
  assert.match(visualizationInstructionsForRequest("Draw a Venn diagram"), /Only inert geometry/);
});
