import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Maximize2, RotateCcw } from "lucide-react";
import type { ChartSpec } from "./chat-chart-utils";
import {
  CHART_PALETTES,
  chartControlsFor,
  chartCsv,
  chartSeriesKeys,
  chartXValue,
  equationData,
  normalizeChartWindow,
  publishChartView,
  selectChartData,
  subscribeChartView,
  withChartTrend,
} from "@/lib/chart-workbench.mjs";
import { displayedChartSvg } from "@/lib/chart-export";
import "./chart-workbench.css";

type Annotation = { at: string; text: string };
const PAGE_SIZE = 25;
const DEFAULT_COLORS = ["#3b82f6", "#14b8a6", "#64748b", "#f59e0b", "#22c55e", "#ef4444"];
const safeName = (title?: string) =>
  (title ?? "chart").replace(/[^a-z0-9._-]+/giu, "-").slice(0, 80) || "chart";

function saveBlob(blob: Blob, name: string, signal: AbortSignal, current: () => boolean) {
  if (signal.aborted || !current()) return;
  const url = URL.createObjectURL(blob);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    signal.removeEventListener("abort", release);
    URL.revokeObjectURL(url);
  };
  signal.addEventListener("abort", release, { once: true });
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  if (current() && !signal.aborted) link.click();
  else release();
  window.setTimeout(release, 1000);
}

async function svgPng(svg: Awaited<ReturnType<typeof displayedChartSvg>>, signal: AbortSignal) {
  if (signal.aborted) throw new Error("Export canceled.");
  const url = URL.createObjectURL(new Blob([svg.text], { type: "image/svg+xml;charset=utf-8" }));
  const image = new Image();
  const cancel = () => {
    image.src = "";
    URL.revokeObjectURL(url);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    image.src = url;
    await image.decode();
    if (signal.aborted) throw new Error("Export canceled.");
    const scale = Math.min(2, 4096 / Math.max(svg.width, svg.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(svg.width * scale);
    canvas.height = Math.ceil(svg.height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image export is unavailable in this browser.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          !signal.aborted && blob
            ? resolve(blob)
            : reject(new Error("Could not export the chart image.")),
        "image/png",
      ),
    );
  } finally {
    signal.removeEventListener("abort", cancel);
    URL.revokeObjectURL(url);
  }
}

export function ChartWorkbench({
  spec,
  render,
  scope,
  onAsk,
}: {
  spec: ChartSpec;
  render: (spec: ChartSpec) => ReactNode;
  scope?: string;
  onAsk?: (prompt: string) => void;
}) {
  const id = useId();
  const requested = new Set(spec.interactiveTools);
  const root = useRef<HTMLDivElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const exportIdentity = JSON.stringify([scope, spec]);
  const [localIdentity, setLocalIdentity] = useState(exportIdentity);
  const exportContext = useRef<{
    identity: string;
    mounted: boolean;
    run: number;
    controller: AbortController | null;
  }>({ identity: exportIdentity, mounted: true, run: 0, controller: null });
  // Identity changes invalidate a captured handler immediately, including before effects run.
  exportContext.current.identity = exportIdentity;
  useEffect(() => {
    const context = exportContext.current;
    context.mounted = true;
    setExporting(false);
    return () => {
      context.mounted = false;
      context.run++;
      context.controller?.abort();
    };
  }, [exportIdentity]);
  const [query, setQuery] = useState("");
  const [window, setWindow] = useState<[number, number]>([0, spec.data.length]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [palette, setPalette] = useState("original");
  const [customColor, setCustomColor] = useState("#2563eb");
  const [theme, setTheme] = useState("inherit");
  const [animate, setAnimate] = useState(false);
  const [trend, setTrend] = useState(false);
  const [forecast, setForecast] = useState(0);
  const [secondaryKey, setSecondaryKey] = useState(spec.secondaryKey ?? "");
  const [sync, setSync] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [edit, setEdit] = useState(false);
  const [edits, setEdits] = useState<Record<number, Record<string, string | number>>>({});
  const [page, setPage] = useState(0);
  const [prefix, setPrefix] = useState("");
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [annotationAt, setAnnotationAt] = useState("");
  const [annotationText, setAnnotationText] = useState("");
  const [status, setStatus] = useState("");
  const [exporting, setExporting] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [equation, setEquation] = useState(false);
  const [family, setFamily] = useState("linear");
  const [coefficients, setCoefficients] = useState({ a: 1, b: 1, c: 0 });
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  useEffect(() => {
    // Treat local controls and unfinished notes as belonging to this exact
    // account/message source. Equivalent spec objects keep their local view.
    setLocalIdentity(exportIdentity);
    setQuery("");
    setWindow([0, spec.data.length]);
    setHidden([]);
    setPalette("original");
    setCustomColor("#2563eb");
    setTheme("inherit");
    setAnimate(false);
    setTrend(false);
    setForecast(0);
    setSecondaryKey(spec.secondaryKey ?? "");
    setSync(false);
    setShowTable(false);
    setEdit(false);
    setEdits({});
    setPage(0);
    setPrefix("");
    setAnnotations([]);
    setAnnotationAt("");
    setAnnotationText("");
    setStatus("");
    setEquation(false);
    setFamily("linear");
    setCoefficients({ a: 1, b: 1, c: 0 });
  }, [exportIdentity, spec.data.length, spec.secondaryKey]);

  const input = useMemo((): ChartSpec => {
    if (equation && spec.type === "function")
      return { ...spec, xKey: "x", keys: ["y"], data: equationData({ family, ...coefficients }) };
    return {
      ...spec,
      data: spec.data.map((row, index) => (edits[index] ? { ...row, ...edits[index] } : row)),
    };
  }, [spec, edits, equation, family, coefficients]);
  const controls = chartControlsFor(input);
  const keys = chartSeriesKeys(input);
  const shownKeys = keys.filter((key) => !hidden.includes(key));
  const view = selectChartData(input, { query, start: window[0], end: window[1], prefix });
  const colors =
    palette === "custom"
      ? [customColor, ...(spec.colors ?? DEFAULT_COLORS).slice(1)]
      : CHART_PALETTES[palette]?.length
        ? CHART_PALETTES[palette]
        : spec.colors;
  const filtered: ChartSpec = {
    ...input,
    data: view.data,
    ...(controls.series
      ? {
          keys: shownKeys,
          colors: shownKeys.map(
            (key) =>
              (colors ?? DEFAULT_COLORS)[
                keys.indexOf(key) % (colors?.length || DEFAULT_COLORS.length)
              ],
          ),
        }
      : { colors }),
    ...(controls.secondaryAxis && shownKeys.includes(secondaryKey)
      ? { secondaryKey }
      : { secondaryKey: undefined }),
  };
  const enhanced = withChartTrend(filtered, { trend, forecast });
  const columns = [...new Set(view.data.flatMap(Object.keys))];
  const pages = Math.max(1, Math.ceil(view.data.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const xKey = input.xKey ?? "name";
  const modified = Object.keys(edits).length > 0 || equation;
  const setRange = (start: number, end: number) => {
    const range = normalizeChartWindow(start, end, view.total);
    setWindow(range);
    setPage(0);
    if (sync && scope && view.total)
      publishChartView(scope, id, range[0] / view.total, range[1] / view.total);
  };
  useEffect(() => {
    if (!sync || !scope || !controls.range) return;
    return subscribeChartView(scope, (next) => {
      if (next.sender === id) return;
      setWindow(
        normalizeChartWindow(
          Math.floor(next.start * view.total),
          Math.ceil(next.end * view.total),
          view.total,
        ),
      );
      setPage(0);
    });
  }, [sync, scope, id, controls.range, view.total]);

  const editCell = (index: number, key: string, value: string | number) => {
    if (!controls.editable || equation || !Object.hasOwn(input.data[index] ?? {}, key)) return;
    if (typeof value === "number" && !Number.isFinite(value)) return;
    if (typeof value === "string" && value.length > 300) return;
    if (
      input.type === "stem-leaf" &&
      typeof value === "number" &&
      (!Number.isInteger(value) || value < 0 || value > 999999)
    )
      return;
    if (
      ["pie", "donut", "funnel", "treemap", "unit", "radial-bar", "percent-stacked-area"].includes(
        input.type,
      ) &&
      typeof value === "number" &&
      value < 0
    )
      return;
    setEdits((current) => ({ ...current, [index]: { ...current[index], [key]: value } }));
  };
  const reset = () => {
    setQuery("");
    setWindow([0, spec.data.length]);
    setHidden([]);
    setPalette("original");
    setTheme("inherit");
    setTrend(false);
    setForecast(0);
    setEdits({});
    setEdit(false);
    setPrefix("");
    setPage(0);
    setEquation(false);
    setAnnotations([]);
    setSecondaryKey(spec.secondaryKey ?? "");
    setStatus("");
  };
  const exportChart = async (format: "csv" | "svg" | "png" | "pdf") => {
    const context = exportContext.current;
    if (!context.mounted || context.identity !== exportIdentity) return;
    context.controller?.abort();
    const controller = new AbortController();
    context.controller = controller;
    const run = ++context.run;
    const current = () =>
      context.mounted &&
      context.run === run &&
      context.identity === exportIdentity &&
      !controller.signal.aborted;
    const save = (blob: Blob, name: string) => saveBlob(blob, name, controller.signal, current);
    setExporting(true);
    setStatus("");
    try {
      const name = safeName(spec.title);
      if (format === "csv")
        save(
          new Blob([chartCsv(enhanced.spec)], { type: "text/csv;charset=utf-8" }),
          `${name}.csv`,
        );
      else {
        if (!plot.current) return;
        const svg = await displayedChartSvg(
          plot.current,
          spec.title ?? "Chart",
          annotations,
          controller.signal,
        );
        if (!current()) return;
        if (format === "svg")
          save(new Blob([svg.text], { type: "image/svg+xml;charset=utf-8" }), `${name}.svg`);
        else {
          const png = await svgPng(svg, controller.signal);
          if (!current()) return;
          if (format === "png") save(png, `${name}.png`);
          else {
            const { PDFDocument } = await import("pdf-lib");
            if (!current()) return;
            const document = await PDFDocument.create();
            if (!current()) return;
            const image = await document.embedPng(await png.arrayBuffer());
            if (!current()) return;
            const page = document.addPage([792, 612]);
            const scale = Math.min(744 / image.width, 564 / image.height);
            page.drawImage(image, {
              x: (792 - image.width * scale) / 2,
              y: (612 - image.height * scale) / 2,
              width: image.width * scale,
              height: image.height * scale,
            });
            save(
              new Blob([new Uint8Array(await document.save())], { type: "application/pdf" }),
              `${name}.pdf`,
            );
          }
        }
      }
      if (current()) setStatus(`${format.toUpperCase()} exported from the displayed view.`);
    } catch (error) {
      if (current())
        setStatus(error instanceof Error ? error.message : "Export failed. Try CSV instead.");
    } finally {
      if (current()) setExporting(false);
    }
  };

  // Before reset effects commit, render only the new source, never the previous
  // account's/source's formula, edits, controls or unfinished annotations.
  if (localIdentity !== exportIdentity)
    return <div className="kova-chart-workbench">{render(spec)}</div>;

  return (
    <div
      ref={root}
      className="kova-chart-workbench"
      data-chart-theme={theme === "inherit" ? spec.theme : theme}
    >
      <div
        ref={plot}
        className="kova-chart-workbench-plot"
        data-animate={animate || undefined}
        key={`${query}:${view.start}:${view.end}:${hidden.join(",")}:${palette}`}
      >
        {view.data.length ? (
          render(enhanced.spec)
        ) : (
          <p role="status">No chart rows match this view. Clear the filter or reset the chart.</p>
        )}
      </div>
      {modified && (
        <p className="kova-chart-note">
          Local edited view. The original response data is preserved.
        </p>
      )}
      {(trend || forecast > 0) && enhanced.models.length > 0 && (
        <p className="kova-chart-note">
          {trend ? "Least-squares linear trend" : "Linear extrapolation"}
          {forecast > 0
            ? "; future points are estimates using the median observed x interval, not measured data"
            : ""}
          .{" "}
          {enhanced.models
            .map((model) => `${model.key}: R² ${model.rSquared.toFixed(3)}, n=${model.count}`)
            .join(" · ")}
        </p>
      )}
      {annotations.length > 0 && (
        <ul className="kova-chart-annotations" aria-label="Chart annotations">
          {annotations.map((entry, index) => (
            <li key={index}>
              <strong>{entry.at}</strong>: {entry.text}
              <button
                type="button"
                aria-label={`Remove annotation ${index + 1}`}
                onClick={() => setAnnotations((items) => items.filter((_, item) => item !== index))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {requested.size > 0 && (
        <div className="kova-chart-option-panel">
          {(requested.has("filter") || requested.has("palette")) && (
            <div className="kova-chart-control-row">
              {requested.has("filter") && (
                <>
                  {controls.filter && (
                    <label>
                      Filter data
                      <input
                        type="search"
                        value={query}
                        maxLength={200}
                        placeholder="Find a label or value"
                        onChange={(event) => {
                          setQuery(event.target.value);
                          setWindow([0, input.data.length]);
                          setPage(0);
                        }}
                      />
                    </label>
                  )}
                </>
              )}
              {requested.has("palette") && (
                <>
                  <label>
                    Colors
                    <select value={palette} onChange={(event) => setPalette(event.target.value)}>
                      {Object.keys(CHART_PALETTES).map((name) => (
                        <option key={name} value={name}>
                          {name[0].toUpperCase() + name.slice(1)}
                        </option>
                      ))}
                      <option value="custom">Custom first color</option>
                    </select>
                  </label>
                  {palette === "custom" && (
                    <label>
                      First series color
                      <input
                        type="color"
                        value={customColor}
                        onChange={(event) => setCustomColor(event.target.value)}
                      />
                    </label>
                  )}
                  <label>
                    Chart appearance
                    <select value={theme} onChange={(event) => setTheme(event.target.value)}>
                      <option value="inherit">Match page</option>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </label>
                </>
              )}
            </div>
          )}
          {requested.has("series") && (
            <>
              {controls.series && keys.length > 1 && (
                <fieldset className="kova-chart-series">
                  <legend>Visible series</legend>
                  {keys.map((key, index) => (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={!hidden.includes(key)}
                        disabled={!hidden.includes(key) && shownKeys.length === 1}
                        onChange={(event) =>
                          setHidden((current) =>
                            event.target.checked
                              ? current.filter((item) => item !== key)
                              : [...current, key],
                          )
                        }
                      />
                      <span
                        aria-hidden="true"
                        style={{
                          background: (colors ?? DEFAULT_COLORS)[
                            index % (colors?.length || DEFAULT_COLORS.length)
                          ],
                        }}
                      />
                      {key}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {requested.has("range") && (
            <>
              {controls.range && view.total > 1 && (
                <fieldset>
                  <legend>{controls.temporalX ? "Time range" : "Visible data range"}</legend>
                  <div className="kova-chart-control-row">
                    <label>
                      First row
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, view.end - 1)}
                        value={view.start}
                        onChange={(event) => setRange(Number(event.target.value), view.end)}
                      />
                    </label>
                    <label>
                      Last row
                      <input
                        type="range"
                        min={view.start + 1}
                        max={view.total}
                        value={view.end}
                        onChange={(event) => setRange(view.start, Number(event.target.value))}
                      />
                    </label>
                  </div>
                  <p className="kova-chart-note">
                    Rows {view.start + 1}–{view.end} of {view.total}
                    {view.data.length
                      ? ` · ${String(view.data[0][xKey] ?? "")} to ${String(view.data.at(-1)?.[xKey] ?? "")}`
                      : ""}
                  </p>
                  <div className="kova-chart-button-row">
                    <button
                      type="button"
                      disabled={view.end - view.start < 3}
                      onClick={() => {
                        const size = Math.max(2, Math.ceil((view.end - view.start) / 2));
                        const start = view.start + Math.floor((view.end - view.start - size) / 2);
                        setRange(start, start + size);
                      }}
                    >
                      Zoom in
                    </button>
                    <button
                      type="button"
                      disabled={view.start === 0 && view.end === view.total}
                      onClick={() => {
                        const size = view.end - view.start;
                        setRange(
                          Math.max(0, view.start - Math.ceil(size / 2)),
                          Math.min(view.total, view.end + Math.ceil(size / 2)),
                        );
                      }}
                    >
                      Zoom out
                    </button>
                    <button
                      type="button"
                      disabled={view.start === 0}
                      onClick={() => {
                        const shift = Math.min(
                          view.start,
                          Math.max(1, Math.round((view.end - view.start) / 4)),
                        );
                        setRange(view.start - shift, view.end - shift);
                      }}
                    >
                      Pan left
                    </button>
                    <button
                      type="button"
                      disabled={view.end === view.total}
                      onClick={() => {
                        const shift = Math.min(
                          view.total - view.end,
                          Math.max(1, Math.round((view.end - view.start) / 4)),
                        );
                        setRange(view.start + shift, view.end + shift);
                      }}
                    >
                      Pan right
                    </button>
                  </div>
                  {scope && (
                    <label className="kova-chart-check">
                      <input
                        type="checkbox"
                        checked={sync}
                        onChange={(event) => setSync(event.target.checked)}
                      />
                      Synchronize view proportions with enabled charts in this response
                    </label>
                  )}
                </fieldset>
              )}
            </>
          )}
          {requested.has("hierarchy") && (
            <>
              {controls.hierarchy && (
                <fieldset>
                  <label>
                    Explore a hierarchy
                    <select
                      value={prefix}
                      onChange={(event) => {
                        setPrefix(event.target.value);
                        setPage(0);
                      }}
                    >
                      <option value="">Entire hierarchy</option>
                      {[
                        ...new Set(
                          input.data
                            .flatMap((row) => {
                              const parts = String(row[xKey]).split("/");
                              return parts
                                .slice(0, -1)
                                .map((_, index) => parts.slice(0, index + 1).join("/"));
                            })
                            .filter(Boolean),
                        ),
                      ].map((path) => (
                        <option key={path} value={path}>
                          {path}
                        </option>
                      ))}
                    </select>
                  </label>
                  {prefix && (
                    <nav className="kova-chart-button-row" aria-label="Hierarchy path">
                      <button type="button" onClick={() => setPrefix("")}>
                        Entire hierarchy
                      </button>
                      {prefix.split("/").map((part, index, parts) => (
                        <button
                          key={index}
                          type="button"
                          aria-current={index === parts.length - 1 ? "location" : undefined}
                          onClick={() => setPrefix(parts.slice(0, index + 1).join("/"))}
                        >
                          {part}
                        </button>
                      ))}
                    </nav>
                  )}
                </fieldset>
              )}
            </>
          )}
          {requested.has("analysis") && (
            <>
              <div className="kova-chart-control-row">
                {controls.regression && (
                  <label className="kova-chart-check">
                    <input
                      type="checkbox"
                      checked={trend}
                      onChange={(event) => setTrend(event.target.checked)}
                    />
                    Show linear trend
                  </label>
                )}
                {controls.forecast && (
                  <label>
                    Linear extrapolation
                    <select
                      value={forecast}
                      onChange={(event) => setForecast(Number(event.target.value))}
                    >
                      <option value={0}>Off</option>
                      {[1, 3, 6, 12].map((count) => (
                        <option key={count} value={count}>
                          {count} future points
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {controls.secondaryAxis && (
                  <label>
                    Series on right axis
                    <select
                      value={secondaryKey}
                      onChange={(event) => setSecondaryKey(event.target.value)}
                    >
                      <option value="">Use one axis</option>
                      {shownKeys.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="kova-chart-check">
                  <input
                    type="checkbox"
                    checked={animate}
                    onChange={(event) => setAnimate(event.target.checked)}
                  />
                  Animate view changes
                </label>
              </div>
            </>
          )}
          {requested.has("formula") && (
            <>
              {controls.equation && (
                <fieldset>
                  <legend>Explore a formula</legend>
                  <label className="kova-chart-check">
                    <input
                      type="checkbox"
                      checked={equation}
                      onChange={(event) => {
                        setEquation(event.target.checked);
                        setWindow([0, 101]);
                      }}
                    />
                    Use a local formula template
                  </label>
                  {equation && (
                    <>
                      <label>
                        Formula
                        <select value={family} onChange={(event) => setFamily(event.target.value)}>
                          <option value="linear">y = ax + b</option>
                          <option value="quadratic">y = ax² + bx + c</option>
                          <option value="sine">y = a sin(bx + c)</option>
                          <option value="cosine">y = a cos(bx + c)</option>
                          <option value="exponential">y = a exp(bx) + c</option>
                        </select>
                      </label>
                      <div className="kova-chart-control-row">
                        {(["a", "b", "c"] as const).map((key) => (
                          <label key={key}>
                            {key}: {coefficients[key]}
                            <input
                              type="range"
                              min={-5}
                              max={5}
                              step={0.1}
                              value={coefficients[key]}
                              onChange={(event) =>
                                setCoefficients((current) => ({
                                  ...current,
                                  [key]: Number(event.target.value),
                                }))
                              }
                            />
                          </label>
                        ))}
                      </div>
                      <p className="kova-chart-note">
                        Generated locally from the selected formula, x from −5 to 5. Radians for
                        trigonometric functions.
                      </p>
                    </>
                  )}
                </fieldset>
              )}
            </>
          )}
          {requested.has("annotation") && (
            <>
              <fieldset>
                <legend>Add an annotation</legend>
                <div className="kova-chart-control-row">
                  <label>
                    At label
                    <input
                      value={annotationAt}
                      maxLength={80}
                      onChange={(event) => setAnnotationAt(event.target.value)}
                      placeholder="e.g. June"
                    />
                  </label>
                  <label>
                    Note
                    <input
                      value={annotationText}
                      maxLength={200}
                      onChange={(event) => setAnnotationText(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!annotationText.trim() || annotations.length >= 8}
                    onClick={() => {
                      setAnnotations((current) => [
                        ...current,
                        { at: annotationAt.trim() || "Note", text: annotationText.trim() },
                      ]);
                      setAnnotationText("");
                    }}
                  >
                    Add note
                  </button>
                </div>
              </fieldset>
            </>
          )}
          {(requested.has("table") ||
            requested.has("fullscreen") ||
            requested.has("range") ||
            requested.has("filter") ||
            requested.has("series")) && (
            <div className="kova-chart-button-row">
              {requested.has("table") && (
                <>
                  <button
                    type="button"
                    aria-expanded={showTable}
                    onClick={() => setShowTable((value) => !value)}
                  >
                    {showTable ? "Hide data table" : "Show data table"}
                  </button>
                  {controls.editable && !equation && (
                    <label className="kova-chart-check">
                      <input
                        type="checkbox"
                        checked={edit}
                        onChange={(event) => {
                          setEdit(event.target.checked);
                          setShowTable(true);
                        }}
                      />
                      Edit data locally
                    </label>
                  )}
                </>
              )}
              {requested.has("fullscreen") && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (document.fullscreenElement === root.current)
                        void document
                          .exitFullscreen()
                          .catch(() =>
                            setStatus(
                              "Could not exit fullscreen. Use your browser’s exit control.",
                            ),
                          );
                      else if (root.current?.requestFullscreen)
                        void root.current
                          .requestFullscreen()
                          .catch(() => setStatus("Fullscreen is unavailable in this browser."));
                      else setStatus("Fullscreen is unavailable in this browser.");
                    }}
                  >
                    <Maximize2 aria-hidden="true" />
                    {fullscreen ? "Exit fullscreen" : "Fullscreen"}
                  </button>
                </>
              )}
              <button type="button" onClick={reset}>
                <RotateCcw aria-hidden="true" />
                Reset chart
              </button>
            </div>
          )}
          {edit && controls.drag && !equation && (
            <PointEditor
              data={view.data}
              xKey={xKey}
              yKey={shownKeys[0] ?? keys[0]}
              onEdit={(index, value) =>
                editCell(view.rowIndexes[index], shownKeys[0] ?? keys[0], value)
              }
            />
          )}
          {showTable && (
            <div>
              <div
                className="kova-chart-data-table"
                role="region"
                aria-label="Chart data"
                tabIndex={0}
              >
                <table>
                  <caption>
                    {spec.title ?? "Chart"}: displayed data{edit ? " (local edits)" : ""}
                  </caption>
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view.data
                      .slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
                      .map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {columns.map((column) => (
                            <td key={column}>
                              {edit &&
                              controls.editable &&
                              !equation &&
                              typeof row[column] === "number" ? (
                                <input
                                  type="number"
                                  step="any"
                                  aria-label={`${column}, row ${currentPage * PAGE_SIZE + rowIndex + 1}`}
                                  value={row[column]}
                                  onChange={(event) => {
                                    if (event.target.value.trim())
                                      editCell(
                                        view.rowIndexes[currentPage * PAGE_SIZE + rowIndex],
                                        column,
                                        Number(event.target.value),
                                      );
                                  }}
                                />
                              ) : (
                                String(row[column] ?? "")
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {pages > 1 && (
                <div className="kova-chart-button-row">
                  <button
                    type="button"
                    disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous rows
                  </button>
                  <span>
                    Page {currentPage + 1} of {pages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage + 1 === pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next rows
                  </button>
                </div>
              )}
            </div>
          )}
          {requested.has("export") && (
            <>
              <div className="kova-chart-button-row" aria-label="Export chart">
                <Download aria-hidden="true" />
                {(["csv", "svg", "png", "pdf"] as const).map((format) => (
                  <button
                    type="button"
                    key={format}
                    disabled={exporting || !view.data.length}
                    onClick={() => void exportChart(format)}
                  >
                    Export {format.toUpperCase()}
                  </button>
                ))}
              </div>
            </>
          )}
          {requested.has("explain") && (
            <>
              {onAsk && (
                <button
                  type="button"
                  onClick={() =>
                    onAsk(
                      `Explain this chart, its units, trends, assumptions and limitations. ${modified ? "This is a locally edited view." : "Use the original conversation for source context."} ${forecast > 0 ? "Forecast points are linear extrapolations, not measured data." : ""}\n${JSON.stringify({ ...enhanced.spec, data: enhanced.spec.data.slice(0, 30), excerpt: enhanced.spec.data.length > 30 ? `First 30 of ${enhanced.spec.data.length} displayed rows` : undefined })}`,
                    )
                  }
                >
                  Ask Kova to explain this chart
                </button>
              )}
            </>
          )}
          {status && (
            <p className="kova-chart-note" role="status">
              {status}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function PointEditor({
  data,
  xKey,
  yKey,
  onEdit,
}: {
  data: ChartSpec["data"];
  xKey: string;
  yKey: string;
  onEdit: (index: number, value: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [, finishGesture] = useState(0);
  const drag = useRef<{
    index: number;
    low: number;
    high: number;
    initialY: number;
    initialValue: number;
  } | null>(null);
  const rows = data.slice(0, 200);
  const xs = rows.map((row) => chartXValue(row[xKey]) ?? 0);
  const ys = rows.map((row) => Number(row[yKey])).filter(Number.isFinite);
  if (!ys.length) return null;
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const min = Math.min(...ys),
    max = Math.max(...ys);
  const padding = Math.max(Number.MIN_VALUE, (max - min) * 0.2 || Math.abs(max) * 0.2 || 1);
  const low = drag.current?.low ?? min - padding,
    high = drag.current?.high ?? max + padding;
  if (!Number.isFinite(high - low) || high <= low) return null;
  const position = (index: number) => ({
    x: 20 + (460 * (xs[index] - minX)) / (maxX - minX || 1),
    y: 160 - (140 * (Number(rows[index][yKey]) - low)) / (high - low),
  });
  return (
    <fieldset className="kova-chart-point-editor">
      <legend>Drag a point vertically to edit {yKey}</legend>
      <p className="kova-chart-note">
        Arrow keys adjust a focused point.{" "}
        {data.length > 200 ? "The editor shows the first 200 visible points." : ""}
      </p>
      <svg
        ref={svg}
        viewBox="0 0 500 180"
        onPointerMove={(event) => {
          if (drag.current === null || !svg.current) return;
          const box = svg.current.getBoundingClientRect();
          const y = ((event.clientY - box.top) / box.height) * 180;
          const { index, low: startLow, high: startHigh, initialY, initialValue } = drag.current;
          const value =
            Math.abs(y - initialY) < 1e-7
              ? initialValue
              : Number(
                  (
                    startLow +
                    Math.max(0, Math.min(1, (160 - y) / 140)) * (startHigh - startLow)
                  ).toPrecision(15),
                );
          onEdit(index, value);
        }}
        onPointerUp={() => {
          drag.current = null;
          finishGesture((value) => value + 1);
        }}
        onPointerCancel={() => {
          drag.current = null;
          finishGesture((value) => value + 1);
        }}
      >
        <path d="M20 10V160H480" fill="none" stroke="currentColor" opacity=".4" />
        {rows.map((row, index) =>
          typeof row[yKey] === "number" && Number.isFinite(row[yKey]) ? (
            <circle
              key={index}
              cx={position(index).x}
              cy={position(index).y}
              r={6}
              tabIndex={0}
              role="slider"
              aria-label={`${yKey} at ${String(row[xKey])}`}
              aria-valuemin={low}
              aria-valuemax={high}
              aria-valuenow={Number(row[yKey])}
              aria-orientation="vertical"
              onPointerDown={(event) => {
                drag.current = {
                  index,
                  low,
                  high,
                  initialY: position(index).y,
                  initialValue: Number(row[yKey]),
                };
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
              }}
              onKeyDown={(event) => {
                if (["ArrowUp", "ArrowDown"].includes(event.key)) {
                  event.preventDefault();
                  onEdit(
                    index,
                    Number(row[yKey]) + ((event.key === "ArrowUp" ? 1 : -1) * (high - low)) / 100,
                  );
                }
              }}
            >
              <title>
                {String(row[xKey])}: {String(row[yKey])}
              </title>
            </circle>
          ) : null,
        )}
      </svg>
    </fieldset>
  );
}
