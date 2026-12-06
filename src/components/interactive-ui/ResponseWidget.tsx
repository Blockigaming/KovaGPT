import { useEffect, useId, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { evaluateInteractiveCalculation, type LocalWidgetBlock } from "@/lib/interactive-ui.mjs";

function Clock({ seconds }: { seconds?: number }) {
  const limit = seconds === undefined ? Infinity : seconds * 1_000;
  const [stored, setStored] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [started, setStarted] = useState<number | null>(null);

  useEffect(() => {
    if (started === null) return;
    const timer = window.setInterval(() => {
      const next = Math.min(limit, stored + performance.now() - started);
      setElapsed(next);
      if (next >= limit) {
        setStored(next);
        setStarted(null);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [started, stored, limit]);

  const total = Math.floor(
    seconds === undefined ? elapsed / 1_000 : Math.ceil((limit - elapsed) / 1_000),
  );
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  const remainder = String(total % 60).padStart(2, "0");
  const finished = elapsed >= limit;
  return (
    <>
      <p role="timer" className="text-3xl tabular-nums">
        {minutes}:{remainder}
      </p>
      {finished && <p role="status">Time is up.</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={finished}
          onClick={() => {
            if (started === null) setStarted(performance.now());
            else {
              const next = Math.min(limit, stored + performance.now() - started);
              setStored(next);
              setElapsed(next);
              setStarted(null);
            }
          }}
        >
          {started !== null ? "Pause" : stored ? "Resume" : "Start"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setStarted(null);
            setStored(0);
            setElapsed(0);
          }}
        >
          Reset
        </Button>
      </div>
    </>
  );
}

function Calculator({ block }: { block: Extract<LocalWidgetBlock, { mode: "calculator" }> }) {
  const initialValues = Object.fromEntries(
    block.inputs.map((item) => [item.id, String(item.default)]),
  );
  const [values, setValues] = useState(initialValues);
  const numbers = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value.trim() ? Number(value) : NaN]),
  );
  const valid = block.inputs.every(
    ({ id, min, max }) =>
      Number.isFinite(numbers[id]) &&
      (typeof min !== "number" || numbers[id] >= min) &&
      (typeof max !== "number" || numbers[id] <= max),
  );
  const formatter = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 10 });
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {block.inputs.map((input) => (
          <label key={input.id} className="grid min-w-0 gap-1 text-sm">
            {input.label}
            {input.kind === "slider" && ` (${values[input.id]})`}
            <input
              className="min-h-10 w-full rounded-lg border border-border bg-background px-2 accent-current"
              type={input.kind === "slider" ? "range" : "number"}
              min={input.min}
              max={input.max}
              step={input.step ?? (input.kind === "slider" ? 1 : "any")}
              value={values[input.id]}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setValues((previous) => ({ ...previous, [input.id]: value }));
              }}
            />
          </label>
        ))}
      </div>
      <dl className="grid gap-2" aria-live="polite">
        {block.results.map((result, index) => {
          const value = valid ? evaluateInteractiveCalculation(result.tokens, numbers) : null;
          return (
            <div key={index} className="flex flex-wrap items-baseline justify-between gap-2">
              <dt>{result.label}</dt>
              <dd className="font-semibold tabular-nums">
                {value === null
                  ? "No result for these inputs"
                  : [formatter.format(value), result.unit].filter(Boolean).join(" ")}
              </dd>
            </div>
          );
        })}
      </dl>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="justify-self-start"
        onClick={() => setValues(initialValues)}
      >
        Reset
      </Button>
    </>
  );
}

function WidgetItems({ block }: { block: Extract<LocalWidgetBlock, { items: unknown }> }) {
  const [selected, setSelected] = useState<number[]>([]);
  const id = useId();
  if (block.mode === "tabs")
    return (
      <Tabs defaultValue="0">
        <TabsList className="h-auto max-w-full flex-wrap bg-transparent" aria-label={block.title}>
          {block.items.map((item, index) => (
            <TabsTrigger key={index} value={String(index)}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {block.items.map((item, index) => (
          <TabsContent key={index} value={String(index)}>
            {item.detail}
          </TabsContent>
        ))}
      </Tabs>
    );
  if (block.mode === "accordion")
    return block.items.map((item, index) => (
      <details key={index} className="rounded-lg px-2 py-1 hover:bg-accent">
        <summary className="min-h-9 cursor-pointer py-2">{item.label}</summary>
        <p className="px-4 pb-2">{item.detail}</p>
      </details>
    ));
  if (block.mode === "metrics" || block.mode === "progress")
    return (
      <dl className="grid gap-4 sm:grid-cols-2">
        {block.items.map((item, index) => (
          <div key={index} className="min-w-0">
            <dt id={`${id}-${index}`} className="text-sm text-muted-foreground">
              {item.label}
            </dt>
            <dd className="font-semibold tabular-nums">
              {item.value}
              {block.mode === "progress" ? "%" : item.detail && ` ${item.detail}`}
              {block.mode === "progress" && (
                <progress
                  className="block w-full accent-current"
                  value={item.value}
                  max={100}
                  aria-labelledby={`${id}-${index}`}
                />
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <fieldset className="grid min-w-0 gap-1">
      <legend className="sr-only">{block.title}</legend>
      {block.items.map((item, index) => (
        <label
          key={index}
          className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-accent"
        >
          <input
            className="size-4 shrink-0 accent-current"
            type={block.mode === "poll" ? "radio" : "checkbox"}
            name={id}
            checked={selected.includes(index)}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setSelected((previous) =>
                block.mode === "poll"
                  ? [index]
                  : checked
                    ? [...previous, index]
                    : previous.filter((entry) => entry !== index),
              );
            }}
          />
          <span>
            {item.label}
            {item.detail && <small className="block text-muted-foreground">{item.detail}</small>}
          </span>
        </label>
      ))}
      {block.mode === "checklist" && (
        <p className="text-sm text-muted-foreground">
          {selected.length} of {block.items.length} completed
        </p>
      )}
      {block.mode === "poll" && selected.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Your choice is recorded in this widget.
        </p>
      )}
    </fieldset>
  );
}

export function ResponseWidget({ block }: { block: LocalWidgetBlock }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      data-widget-mode={block.mode}
      className="my-4 grid min-w-0 gap-3 [overflow-wrap:anywhere]"
    >
      <h3 id={id} className="font-semibold">
        {block.title}
      </h3>
      {block.mode === "calculator" ? (
        <Calculator block={block} />
      ) : block.mode === "timer" || block.mode === "stopwatch" ? (
        <Clock seconds={block.mode === "timer" ? block.seconds : undefined} />
      ) : (
        <WidgetItems block={block} />
      )}
    </section>
  );
}
