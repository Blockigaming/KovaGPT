import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  evaluateInteractiveCalculation as evaluate,
  validateInteractiveBlock,
  type VisualProgramBlock,
} from "@/lib/interactive-ui.mjs";

type Values = Record<string, number>;
type Updates = VisualProgramBlock["actions"][number]["updates"];
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 5 });

function ProgramDrawing({ block, values }: { block: VisualProgramBlock; values: Values }) {
  const coordinate = (expression: (string | number)[], vars = values) => {
    const result = evaluate(expression, vars);
    return result !== null && Math.abs(result) <= 100_000 ? result : null;
  };

  return (
    <svg
      role="img"
      aria-label={block.title}
      viewBox={`0 0 ${block.width} ${block.height}`}
      className="block h-auto max-h-[480px] w-full"
    >
      {block.marks.map((mark, index) => {
        const color = mark.color ?? "var(--primary)";
        const title = <title>{mark.label}</title>;
        if (mark.kind === "plot") {
          let move = true;
          const path = Array.from({ length: 81 }, (_, step) => {
            const sample = { ...values, sample: step / 80 };
            const x = coordinate(mark.x, sample);
            const y = coordinate(mark.y, sample);
            if (x === null || y === null) {
              move = true;
              return "";
            }
            const prefix = move ? "M" : "L";
            move = false;
            return `${prefix}${x} ${y}`;
          }).join("");
          return (
            <path key={index} d={path} stroke={color} strokeWidth={2} fill="none">
              {title}
            </path>
          );
        }
        const x = coordinate(mark.x);
        const y = coordinate(mark.y);
        if (x === null || y === null) return null;
        if (mark.kind === "circle") {
          const r = coordinate(mark.r);
          return r !== null && r > 0 ? (
            <circle key={index} cx={x} cy={y} r={r} fill={color}>
              {title}
            </circle>
          ) : null;
        }
        if (mark.kind === "line") {
          const endX = coordinate(mark.endX);
          const endY = coordinate(mark.endY);
          return endX !== null && endY !== null ? (
            <line key={index} x1={x} y1={y} x2={endX} y2={endY} stroke={color} strokeWidth={2}>
              {title}
            </line>
          ) : null;
        }
        const width = coordinate(mark.width);
        const height = coordinate(mark.height);
        return width !== null && width > 0 && height !== null && height > 0 ? (
          <rect key={index} x={x} y={y} width={width} height={height} fill={color}>
            {title}
          </rect>
        ) : null;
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
    <section aria-labelledby={title} className="my-4 grid min-w-0 gap-3 [overflow-wrap:anywhere]">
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
