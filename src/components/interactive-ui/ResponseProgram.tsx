import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  evaluateInteractiveCalculation as evaluate,
  validateInteractiveBlock,
  type VisualProgramBlock,
} from "@/lib/interactive-ui.mjs";

import {
  canvasRenderer,
  drawCommands,
  programPalette,
  programColor,
  webglRenderer,
} from "./program-drawing";

type Values = Record<string, number>;
type Action = VisualProgramBlock["actions"][number];
type Updates = Action["updates"];

function pointerBindings(event: MouseEvent<HTMLDivElement>, width: number, height: number) {
  const surface = event.currentTarget.firstElementChild;
  if (!surface) return null;
  const bounds = surface.getBoundingClientRect();
  const scale = Math.min(bounds.width / width, bounds.height / height);
  if (!scale) return null;
  const x = (event.clientX - bounds.left - (bounds.width - width * scale) / 2) / scale;
  const y = (event.clientY - bounds.top - (bounds.height - height * scale) / 2) / scale;
  return x >= 0 && x <= width && y >= 0 && y <= height ? { $pointerX: x, $pointerY: y } : null;
}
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

  useEffect(() => {
    if (renderer === "svg" || fallback) return;
    let palette = programPalette();
    engine.current?.draw(commands, palette);
    const observer = new MutationObserver(() => {
      const next = programPalette();
      if (next[0] === palette[0] && next[1] === palette[1]) return;
      palette = next;
      engine.current?.draw(commands, palette);
    });
    observer.observe(document.documentElement, { attributeFilter: ["style"] });
    return () => observer.disconnect();
  }, [commands, fallback, renderer]);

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
      {commands.map((command) => {
        const color = programColor(command, [
          "var(--kova-message-accent, #3b82f6)",
          "var(--kova-message-accent-secondary, #f97316)",
        ]);
        const title = <title>{command.label}</title>;
        if (command.kind === "circle") {
          return (
            <circle key={command.index} cx={command.x} cy={command.y} r={command.r} fill={color}>
              {title}
            </circle>
          );
        }
        if (command.kind === "rectangle") {
          return (
            <rect
              key={command.index}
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
          <path key={command.index} d={path} stroke={color} strokeWidth={2} fill="none">
            {title}
          </path>
        );
      })}
    </svg>
  );
}

function ProgramRuntime({ block }: { block: VisualProgramBlock }) {
  const title = useId();
  const instructions = useId();
  const initial = () =>
    Object.fromEntries([
      ...block.variables.map(({ id, value }) => [id, value]),
      ...block.inputs.map(({ id, default: value }) => [id, value]),
    ]);
  const [values, setValues] = useState<Values>(initial);
  const [running, setRunning] = useState(false);
  const keyboardControls = block.actions.some(({ key }) => key);
  const update = (updates: Updates, bindings?: Values, when?: Action["when"]) =>
    setValues((current) => {
      if (when && !evaluate(when, current)) return current;
      const next = { ...current };
      const scope = bindings ? { ...current, ...bindings } : current;
      for (const [key, expression] of Object.entries(updates)) {
        const value = evaluate(expression, scope);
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
      {block.marks.length > 0 && (
        <div
          role={block.pointer || keyboardControls ? "group" : undefined}
          aria-label={block.pointer?.label ?? (keyboardControls ? "Game controls" : undefined)}
          aria-describedby={block.pointer || keyboardControls ? instructions : undefined}
          tabIndex={keyboardControls ? 0 : undefined}
          className={block.pointer ? "cursor-crosshair" : undefined}
          onClick={
            block.pointer
              ? (event) => {
                  const bindings = pointerBindings(event, block.width, block.height);
                  if (bindings && block.pointer) update(block.pointer.updates, bindings);
                }
              : undefined
          }
          onKeyDown={
            keyboardControls
              ? (event) => {
                  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  const action = block.actions.find(({ key }) => key === event.key);
                  if (!action) return;
                  event.preventDefault();
                  update(action.updates, undefined, action.when);
                }
              : undefined
          }
        >
          <ProgramDrawing block={block} values={values} />
        </div>
      )}
      {(block.pointer || keyboardControls) && (
        <p id={instructions} className="text-sm text-muted-foreground">
          {block.pointer
            ? `Tap or click the graphic to ${block.pointer.label.toLowerCase()}. `
            : ""}
          {keyboardControls ? "Focus the graphic to use the keys shown on the controls." : ""}
        </p>
      )}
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
        {block.actions.map(({ label, updates, key, when }, index) => (
          <Button
            type="button"
            key={index}
            size="sm"
            disabled={when ? !evaluate(when, values) : false}
            onClick={() => update(updates, undefined, when)}
          >
            {label}
            {key && <kbd className="ml-1 text-xs">{key.replace(/^Arrow/, "")}</kbd>}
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
