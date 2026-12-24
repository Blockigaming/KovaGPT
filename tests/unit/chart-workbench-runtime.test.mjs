import assert from "node:assert/strict";
import test from "node:test";
import {
  createHookHarness,
  loadUiModule,
  elements,
  text,
  deferred,
  settle,
} from "../helpers/ui-state-harness.mjs";
import * as math from "../../src/lib/chart-workbench.mjs";

const label = (node) => text(node).trim().replace(/\s+/g, " ");
const props = {
  spec: {
    interactiveTools: [
      "filter",
      "palette",
      "series",
      "range",
      "hierarchy",
      "analysis",
      "formula",
      "annotation",
      "table",
      "fullscreen",
      "export",
      "explain",
    ],
    type: "line",
    title: "Owner A private chart",
    xKey: "x",
    keys: ["y"],
    data: [
      { x: 0, y: 0.00001 },
      { x: 1, y: 0.00002 },
    ],
  },
  scope: "owner-a:message-a",
  render: () => null,
};
function fixture({ svg, decode, pdfSave } = {}) {
  let active = createHookHarness();
  const hooks = active;
  const downloads = [],
    created = [],
    revoked = [],
    signals = [];
  let pdfSaving = false;
  const react = Object.fromEntries(
    ["useState", "useRef", "useCallback", "useEffect", "useId"].map((key) => [
      key,
      (...args) => active.react[key](...args),
    ]),
  );
  react.useMemo = (factory, deps) => active.react.useCallback(factory, deps)();
  const { ChartWorkbench } = loadUiModule(
    "src/components/ChartWorkbench.tsx",
    {
      react,
      "lucide-react": {
        ChevronDown: () => null,
        Download: () => null,
        Maximize2: () => null,
        RotateCcw: () => null,
      },
      "@/lib/chart-workbench.mjs": math,
      "@/lib/chart-export": {
        displayedChartSvg: (_root, _title, _notes, signal) => {
          signals.push(signal);
          return svg?.promise ?? Promise.resolve({ text: "<svg/>", width: 320, height: 200 });
        },
      },
      "./chart-workbench.css": {},
      "pdf-lib": {
        PDFDocument: {
          create: async () => ({
            embedPng: async () => ({ width: 320, height: 200 }),
            addPage: () => ({ drawImage() {} }),
            save: () => {
              pdfSaving = true;
              return pdfSave?.promise ?? Promise.resolve(new Uint8Array([1]));
            },
          }),
        },
      },
    },
    {
      document: {
        addEventListener() {},
        removeEventListener() {},
        fullscreenElement: null,
        createElement: (name) =>
          name === "canvas"
            ? {
                getContext: () => ({ drawImage() {} }),
                toBlob: (callback) => callback(new Blob(["png"])),
              }
            : {
                click() {
                  downloads.push(this.download);
                },
              },
      },
      window: {
        setTimeout() {
          return 1;
        },
      },
      Blob,
      AbortController,
      Image: class {
        decode() {
          return decode?.promise ?? Promise.resolve();
        }
      },
      URL: {
        createObjectURL(blob) {
          const url = `blob:fixture-${created.length}`;
          created.push({ url, blob });
          return url;
        },
        revokeObjectURL(url) {
          revoked.push(url);
        },
      },
    },
  );
  return {
    ChartWorkbench,
    hooks,
    downloads,
    created,
    revoked,
    signals,
    pdfSaving: () => pdfSaving,
    render: (input = props) => hooks.render(ChartWorkbench, input),
    child: (node, input) => {
      active = createHookHarness();
      return { hooks: active, tree: active.render(node.type, input ?? node.props) };
    },
  };
}
function exportButton(tree, format) {
  elements(
    tree,
    (node) => node.props?.className === "kova-chart-workbench-plot",
  )[0].props.ref.current = {};
  return elements(tree, (node) => node.type === "button" && label(node) === `Export ${format}`)[0];
}

for (const change of ["unmount", "owner", "source"]) {
  test(`deferred SVG export is canceled on ${change} before a private file can download`, async () => {
    const pending = deferred(),
      f = fixture({ svg: pending });
    const tree = f.render();
    exportButton(tree, "SVG").props.onClick();
    if (change === "unmount") f.hooks.unmount();
    else
      f.render(
        change === "owner"
          ? { ...props, scope: "owner-b:message-a" }
          : { ...props, spec: { ...props.spec, data: [...props.spec.data, { x: 2, y: 0.00003 }] } },
      );
    assert.equal(f.signals[0].aborted, true);
    pending.resolve({ text: "<svg><text>Private owner A</text></svg>", width: 320, height: 200 });
    await settle();
    assert.deepEqual(f.downloads, []);
    assert.deepEqual(f.created, []);
  });
}

test("unmount during PNG decode revokes its temporary URL and prevents download", async () => {
  const pending = deferred(),
    f = fixture({ decode: pending });
  exportButton(f.render(), "PNG").props.onClick();
  await settle();
  assert.equal(f.created.length, 1);
  f.hooks.unmount();
  pending.resolve();
  await settle();
  assert.deepEqual(f.downloads, []);
  assert.ok(f.revoked.includes(f.created[0].url));
});

test("deferred PDF serialization cannot download after an owner switch", async () => {
  const pending = deferred(),
    f = fixture({ pdfSave: pending });
  exportButton(f.render(), "PDF").props.onClick();
  for (let i = 0; i < 10 && !f.pdfSaving(); i++) await settle();
  assert.equal(f.pdfSaving(), true);
  f.render({ ...props, scope: "owner-b:message-a" });
  pending.resolve(new Uint8Array([37, 80, 68, 70]));
  await settle();
  assert.deepEqual(f.downloads, []);
});

test("a finished CSV URL is revoked immediately when the chart leaves the account scope", () => {
  const f = fixture();
  exportButton(f.render(), "CSV").props.onClick();
  assert.deepEqual(f.downloads, ["Owner-A-private-chart.csv"]);
  f.render({ ...props, scope: "owner-b:message-a" });
  assert.deepEqual(f.revoked, [f.created[0].url]);
});

test("point editing preserves tiny values at the same location and uses a stable gesture domain", () => {
  const f = fixture();
  let tree = f.render();
  const edit = elements(
    tree,
    (node) => node.type === "label" && label(node) === "Edit data locally",
  )[0];
  elements(edit, (node) => node.type === "input")[0].props.onChange({ target: { checked: true } });
  tree = f.render();
  const point = elements(
    tree,
    (node) => typeof node.type === "function" && node.type.name === "PointEditor",
  )[0];
  const edits = [];
  const childProps = { ...point.props, onEdit: (index, value) => edits.push({ index, value }) };
  const child = f.child(point, childProps);
  let svg = elements(child.tree, (node) => node.type === "svg")[0];
  const circle = elements(child.tree, (node) => node.type === "circle")[0];
  svg.props.ref.current = { getBoundingClientRect: () => ({ top: 0, height: 180 }) };
  circle.props.onPointerDown({
    currentTarget: { setPointerCapture() {} },
    pointerId: 1,
    preventDefault() {},
  });
  svg.props.onPointerMove({ clientY: circle.props.cy });
  assert.equal(edits.at(-1).value, 0.00001);
  svg.props.onPointerMove({ clientY: circle.props.cy - 14 });
  assert.ok(Math.abs(edits.at(-1).value - 0.0000114) < 1e-18);
  const updated = child.hooks.render(point.type, {
    ...childProps,
    data: [
      { x: 0, y: edits.at(-1).value },
      { x: 1, y: 0.00002 },
    ],
  });
  svg = elements(updated, (node) => node.type === "svg")[0];
  svg.props.onPointerMove({ clientY: circle.props.cy - 14 });
  assert.ok(Math.abs(edits.at(-1).value - 0.0000114) < 1e-18);
});

test("local stem-and-leaf edits preserve its bounded integer observation contract", () => {
  const f = fixture();
  const input = {
    ...props,
    spec: {
      interactiveTools: ["table"],
      type: "stem-leaf",
      xKey: "name",
      keys: ["value"],
      data: [{ name: "A", value: 12 }],
    },
  };
  let tree = f.render(input);
  const edit = elements(
    tree,
    (node) => node.type === "label" && label(node) === "Edit data locally",
  )[0];
  elements(edit, (node) => node.type === "input")[0].props.onChange({ target: { checked: true } });
  const cell = () =>
    elements(
      f.render(input),
      (node) => node.type === "input" && node.props["aria-label"] === "value, row 1",
    )[0];
  for (const invalid of ["-1", "1.5", "1000000"]) {
    cell().props.onChange({ target: { value: invalid } });
    assert.equal(cell().props.value, 12);
  }
  cell().props.onChange({ target: { value: "33" } });
  assert.equal(cell().props.value, 33);
});

test("the first render after an account switch contains only the new source, never old local edits", () => {
  const f = fixture();
  const input = { ...props, render: (spec) => ({ type: "rendered-chart", props: { spec } }) };
  let tree = f.render(input);
  const edit = elements(
    tree,
    (node) => node.type === "label" && label(node) === "Edit data locally",
  )[0];
  elements(edit, (node) => node.type === "input")[0].props.onChange({ target: { checked: true } });
  tree = f.render(input);
  elements(
    tree,
    (node) => node.type === "input" && node.props["aria-label"] === "y, row 1",
  )[0].props.onChange({ target: { value: "777" } });
  tree = f.render(input);
  assert.equal(
    elements(tree, (node) => node.type === "rendered-chart")[0].props.spec.data[0].y,
    777,
  );
  const next = {
    ...input,
    scope: "owner-b:message-a",
    spec: {
      ...input.spec,
      data: [
        { x: 0, y: 2 },
        { x: 1, y: 3 },
      ],
    },
  };
  tree = f.render(next);
  assert.equal(elements(tree, (node) => node.type === "rendered-chart")[0].props.spec.data[0].y, 2);
  assert.equal(elements(tree, (node) => node.type === "input").length, 0);
  tree = f.render(next);
  assert.equal(elements(tree, (node) => node.type === "rendered-chart")[0].props.spec.data[0].y, 2);
});

function field(tree, name, type = "input") {
  const wrapper = elements(
    tree,
    (node) =>
      node.type === "label" &&
      (typeof name === "string" ? label(node) === name : name.test(label(node))),
  )[0];
  assert.ok(wrapper, `Missing field ${name}`);
  return elements(wrapper, (node) => node.type === type)[0];
}

for (const change of ["owner", "source"]) {
  test(`${change} changes discard committed and draft annotations, formulas and local chart controls`, async () => {
    const f = fixture();
    const input = {
      ...props,
      spec: {
        ...props.spec,
        type: "function",
        title: "Source chart",
        data: [
          { x: 0, y: 20 },
          { x: 1, y: 21 },
        ],
      },
      render: (spec) => ({ type: "rendered-chart", props: { spec } }),
    };
    let tree = f.render(input);
    field(tree, "Edit data locally").props.onChange({ target: { checked: true } });
    tree = f.render(input);
    elements(
      tree,
      (node) => node.type === "input" && node.props["aria-label"] === "y, row 1",
    )[0].props.onChange({ target: { value: "777" } });
    field(tree, "At label").props.onChange({ target: { value: "Owner A private label" } });
    field(tree, "Note").props.onChange({ target: { value: "Owner A committed note" } });
    tree = f.render(input);
    elements(
      tree,
      (node) => node.type === "button" && label(node) === "Add note",
    )[0].props.onClick();
    tree = f.render(input);
    field(tree, "Note").props.onChange({ target: { value: "Owner A unfinished note" } });
    field(tree, "Use a local formula template").props.onChange({ target: { checked: true } });
    tree = f.render(input);
    field(tree, /^Formula /, "select").props.onChange({ target: { value: "quadratic" } });
    field(tree, /^a\s*:/).props.onChange({ target: { value: "4.2" } });
    field(tree, /^b\s*:/).props.onChange({ target: { value: "-3" } });
    field(tree, /^c\s*:/).props.onChange({ target: { value: "1.2" } });
    field(tree, /^Colors /, "select").props.onChange({ target: { value: "contrast" } });
    field(tree, /^Chart appearance /, "select").props.onChange({ target: { value: "dark" } });
    field(tree, "Animate view changes").props.onChange({ target: { checked: true } });
    field(tree, "Show linear trend").props.onChange({ target: { checked: true } });
    field(tree, /^Linear extrapolation /, "select").props.onChange({ target: { value: "3" } });
    tree = f.render(input);
    assert.match(text(tree), /Owner A committed note/);
    assert.equal(field(tree, "Note").props.value, "Owner A unfinished note");

    const next = {
      ...input,
      scope: change === "owner" ? "owner-b:message-b" : input.scope,
      spec:
        change === "owner"
          ? input.spec
          : {
              ...input.spec,
              title: "Fresh chart",
              data: [
                { x: 0, y: 40 },
                { x: 1, y: 41 },
              ],
            },
    };
    tree = f.render(next);
    assert.equal(elements(tree, (node) => node.type === "input").length, 0);
    assert.equal(elements(tree, (node) => node.type === "rendered-chart")[0].props.spec, next.spec);
    assert.doesNotMatch(text(tree), /Owner A/);

    tree = f.render(next);
    assert.equal(field(tree, "At label").props.value, "");
    assert.equal(field(tree, "Note").props.value, "");
    assert.equal(field(tree, "Use a local formula template").props.checked, false);
    assert.equal(field(tree, "Edit data locally").props.checked, false);
    assert.equal(field(tree, /^Colors /, "select").props.value, "original");
    assert.equal(field(tree, /^Chart appearance /, "select").props.value, "inherit");
    assert.equal(field(tree, "Animate view changes").props.checked, false);
    assert.equal(field(tree, "Show linear trend").props.checked, false);
    assert.equal(field(tree, /^Linear extrapolation /, "select").props.value, 0);
    assert.doesNotMatch(text(tree), /Owner A|Hide data table/);
    assert.equal(
      elements(tree, (node) => node.type === "rendered-chart")[0].props.spec.data[0].y,
      change === "owner" ? 20 : 40,
    );
    await exportButton(tree, "CSV").props.onClick();
    assert.deepEqual(f.downloads, [change === "owner" ? "Source-chart.csv" : "Fresh-chart.csv"]);
    assert.equal(
      await f.created[0].blob.text(),
      change === "owner" ? '"x","y"\r\n"0","20"\r\n"1","21"' : '"x","y"\r\n"0","40"\r\n"1","41"',
    );

    field(tree, "Use a local formula template").props.onChange({ target: { checked: true } });
    tree = f.render(next);
    assert.equal(field(tree, /^Formula /, "select").props.value, "linear");
    assert.equal(field(tree, /^a\s*:/).props.value, 1);
    assert.equal(field(tree, /^b\s*:/).props.value, 1);
    assert.equal(field(tree, /^c\s*:/).props.value, 0);
    f.hooks.unmount();
  });
}

test("an equivalent source rerender preserves the current owner's unfinished work", () => {
  const f = fixture();
  const input = { ...props, spec: { ...props.spec, type: "function" } };
  let tree = f.render(input);
  field(tree, "At label").props.onChange({ target: { value: "Current label" } });
  field(tree, "Note").props.onChange({ target: { value: "Current unfinished note" } });
  field(tree, "Use a local formula template").props.onChange({ target: { checked: true } });
  tree = f.render(input);
  field(tree, /^Formula /, "select").props.onChange({ target: { value: "quadratic" } });
  field(tree, /^a\s*:/).props.onChange({ target: { value: "4.2" } });
  tree = f.render({ ...input, spec: structuredClone(input.spec) });
  assert.equal(field(tree, "At label").props.value, "Current label");
  assert.equal(field(tree, "Note").props.value, "Current unfinished note");
  assert.equal(field(tree, "Use a local formula template").props.checked, true);
  assert.equal(field(tree, /^Formula /, "select").props.value, "quadratic");
  assert.equal(field(tree, /^a\s*:/).props.value, 4.2);
  f.hooks.unmount();
});
