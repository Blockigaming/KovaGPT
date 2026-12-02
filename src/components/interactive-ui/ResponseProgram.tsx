import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  evaluateInteractiveCalculation as evaluate,
  validateInteractiveBlock,
  type VisualProgramBlock,
} from "@/lib/interactive-ui.mjs";

import { canvasRenderer, drawCommands, webglRenderer } from "./program-drawing";

type Values = Record<string, number>;
type Updates = VisualProgramBlock["actions"][number]["updates"];
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 5 });

function ProgramDrawing({ block, values }: { block: VisualProgramBlock; values: Values }) {
  const commands = useMemo(() => drawCommands(block, values), [block, values]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof canvasRenderer>>(null);
  const [fallback, setFallback] = useState(false);
  const renderer = block.renderer ?? "svg";

  useEffect(() => {
    const element = canvas.current;
    if (!element || renderer === "svg" || fallback) return;
    engine.current = (renderer === "canvas" ? canvasRenderer : webglRenderer)(element);
    if (!engine.current) {
      setFallback(true);
      return;
    }
    const lost = () => setFallback(true);
    element.addEventListener("webglcontextlost", lost);
    return () => {
      engine.current?.clear();
      engine.current = null;
      element.removeEventListener("webglcontextlost", lost);
    };
  }, [renderer, fallback]);

  useEffect(() => engine.current?.draw(commands), [commands]);

  if (renderer !== "svg" && !fallback) {
    return (
      <canvas
        ref={canvas}
        role="img"
        aria-label={block.title}
        width={block.width}
        height={block.height}
        data-renderer={renderer}
        className="block h-auto max-h-[480px] w-full object-contain"
      />
    );
  }
  return (
    <svg
      role="img"
      aria-label={block.title}
      viewBox={`0 0 ${block.width} ${block.height}`}
      className="block h-auto max-h-[480px] w-full"
    >
      {commands.map((command, index) => {
        const color = command.color ?? "var(--primary)";
        const title = <title>{command.label}</title>;
        if (command.kind === "circle") {
          return (
            <circle key={index} cx={command.x} cy={command.y} r={command.r} fill={color}>
              {title}
            </circle>
          );
        }
        if (command.kind === "rectangle") {
          return (
            <rect
              key={index}
              x={command.x}
              y={command.y}
              width={command.width}
              height={command.height}
              fill={color}
            >
              {title}
            </rect>
          );
        }
        const path = command.paths
          .map((points) => points.map(([x, y], index) => `${index ? "L" : "M"}${x} ${y}`).join(""))
          .join("");
        return (
          <path key={index} d={path} stroke={color} strokeWidth={2} fill="none">
            {title}
          </path>
        );
      })}
    </svg>
  );
}

function ProgramRuntime({ block }: { block: VisualProgramBlock }) {
  const title = useId();
  const initial = () =>
    Object.fromEntries([
      ...block.variables.map(({ id, value }) => [id, value]),
      ...block.inputs.map(({ id, default: value }) => [id, value]),
    ]);
  const [values, setValues] = useState<Values>(initial);
  const [running, setRunning] = useState(false);
  const update = (updates: Updates) =>
    setValues((current) => {
      const next = { ...current };
      for (const [key, expression] of Object.entries(updates)) {
        const value = evaluate(expression, current);
        if (value === null || Math.abs(value) > 1e9) return current;
        next[key] = value;
      }
      return next;
    });

  useEffect(() => {
    if (!running || !block.tick) return;
    const { ms, updates } = block.tick;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") update(updates);
    }, ms);
    return () => window.clearInterval(interval);
  }, [block.tick, running]);

  return (
    <section
      data-interactive-program=""
      aria-labelledby={title}
      className="my-4 grid min-w-0 gap-3 [overflow-wrap:anywhere]"
    >
      <h3 id={title} className="font-semibold">
        {block.title}
      </h3>
      {block.description && <p className="text-sm text-muted-foreground">{block.description}</p>}
      {block.marks.length > 0 && <ProgramDrawing block={block} values={values} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {block.inputs.map(({ id, label, min, max, step, kind }) => (
          <label key={id} className="grid min-w-0 gap-1 text-sm">
            {kind === "slider" ? `${label} (${format.format(values[id])})` : label}
            <input
              type={kind === "slider" ? "range" : "number"}
              min={min}
              max={max}
              step={step ?? (kind === "slider" ? 1 : "any")}
              value={values[id]}
              className="min-h-10 w-full rounded-lg border border-border bg-background px-2 accent-current"
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                if (Number.isFinite(value) && value >= min && value <= max)
                  setValues((current) => ({ ...current, [id]: value }));
              }}
            />
          </label>
        ))}
      </div>
      {block.results.length > 0 && (
        <dl className="grid gap-2" aria-live={running ? "off" : "polite"}>
          {block.results.map(({ tokens, label, unit }, index) => {
            const value = evaluate(tokens, values);
            return (
              <div key={index} className="flex flex-wrap items-baseline justify-between gap-2">
                <dt>{label}</dt>
                <dd className="font-semibold tabular-nums">
                  {value === null
                    ? "Undefined for these values"
                    : [format.format(value), unit].filter(Boolean).join(" ")}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      <div className="flex flex-wrap gap-2">
        {block.actions.map(({ label, updates }, index) => (
          <Button type="button" key={index} size="sm" onClick={() => update(updates)}>
            {label}
          </Button>
        ))}
        {block.tick && (
          <Button type="button" size="sm" onClick={() => setRunning(!running)}>
            {running ? "Pause" : "Play"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setRunning(false);
            setValues(initial());
          }}
        >
          Reset
        </Button>
      </div>
    </section>
  );
}

export function ResponseProgram({ block }: { block: VisualProgramBlock }) {
  const editorId = useId();
  const [program, setProgram] = useState(block);
  const [source, setSource] = useState(() =>
    block.editable ? JSON.stringify(block, null, 2) : "",
  );
  const [invalid, setInvalid] = useState(false);
  const [revision, setRevision] = useState(0);
  return (
    <>
      <ProgramRuntime key={revision} block={program} />
      {block.editable && (
        <details className="my-3">
          <summary className="min-h-10 cursor-pointer py-2">Edit program</summary>
          <label htmlFor={editorId} className="sr-only">
            Program source
          </label>
          <textarea
            id={editorId}
            rows={12}
            maxLength={32_768}
            spellCheck={false}
            value={source}
            onChange={(event) => {
              setSource(event.currentTarget.value);
              setInvalid(false);
            }}
            className="w-full rounded-lg border border-border bg-background p-3 font-mono text-sm"
          />
          <Button
            type="button"
            onClick={() => {
              try {
                const next = validateInteractiveBlock(JSON.parse(source));
                if (next?.type !== "program") throw new Error("Invalid visual program");
                setProgram(next);
                setRevision((current) => current + 1);
                setInvalid(false);
              } catch {
                setInvalid(true);
              }
            }}
          >
            Apply program
          </Button>
          {invalid && (
            <p role="alert" className="my-2 text-sm text-destructive">
              The program contains an invalid value or operation.
            </p>
          )}
        </details>
      )}
    </>
  );
}
