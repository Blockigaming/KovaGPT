import { lazy, Suspense, useId, useState } from "react";
import type { DashboardBlock } from "@/lib/interactive-ui.mjs";

const Chart = lazy(() =>
  import("@/components/ChatChart").then(({ ChatChart }) => ({ default: ChatChart })),
);

export function ResponseDashboard({ block }: { block: DashboardBlock }) {
  const heading = useId();
  const [selection, setSelection] = useState<number>();
  const { field, label } = block.filter;
  const choices = [
    ...new Set(block.charts.flatMap((chart) => chart.data.map((row) => String(row[field])))),
  ];
  return (
    <section aria-labelledby={heading} className="my-4 grid min-w-0 gap-3 [overflow-wrap:anywhere]">
      <h3 id={heading} className="font-semibold">
        {block.title}
      </h3>
      <label className="grid max-w-xs gap-1 text-sm">
        {label}
        <select
          className="min-h-11 rounded-lg border border-border bg-background px-2"
          value={selection ?? ""}
          onChange={(event) =>
            setSelection(event.target.value ? Number(event.target.value) : undefined)
          }
        >
          <option value="">All</option>
          {choices.map((value, index) => (
            <option key={value} value={index}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {block.charts.map((chart, index) => {
        const data =
          selection === undefined
            ? chart.data
            : chart.data.filter((row) => String(row[field]) === choices[selection]);
        return data.length ? (
          <Suspense key={index} fallback={<p role="status">Loading chart…</p>}>
            <Chart spec={{ ...chart, data }} />
          </Suspense>
        ) : (
          <p key={index} className="text-sm text-muted-foreground">
            {chart.title ?? "Chart"} has no data for {choices[selection!]}.{" "}
          </p>
        );
      })}
    </section>
  );
}
