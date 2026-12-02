import { useId, useState, type ReactNode } from "react";

export const WIDTH = 640;

export function scale(values: number[], start: number, end: number) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return (value: number) =>
    low === high ? (start + end) / 2 : start + (end - start) * ((value - low) / (high - low));
}

export function Figure({
  name,
  height,
  children,
}: {
  name: string;
  height: number;
  children: ReactNode;
}) {
  const instructions = useId();
  const [selection, setSelection] = useState("");
  const [hover, setHover] = useState<{ detail: string; x: number; y: number }>();
  return (
    <div className="relative min-w-0">
      <span id={instructions} className="sr-only">
        Use the arrow keys to inspect data points.
      </span>
      <svg
        role="img"
        aria-label={name}
        aria-describedby={instructions}
        viewBox={`0 0 ${WIDTH} ${height}`}
        className="block w-full rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
        tabIndex={0}
        onClick={(event) => {
          const mark = (event.target as Element).closest("[data-point]");
          if (mark) setSelection(mark.getAttribute("data-point") ?? "");
        }}
        onPointerMove={(event) => {
          if (event.pointerType === "touch") return;
          const mark = (event.target as Element).closest("[data-point]");
          const detail = mark?.getAttribute("data-point");
          const bounds = event.currentTarget.getBoundingClientRect();
          setHover(
            detail && bounds.width
              ? {
                  detail,
                  x: Math.max(
                    0,
                    Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100),
                  ),
                  y: Math.max(0, event.clientY - bounds.top),
                }
              : undefined,
          );
        }}
        onPointerLeave={() => setHover(undefined)}
        onKeyDown={(event) => {
          const step =
            event.key === "ArrowRight" || event.key === "ArrowDown"
              ? 1
              : event.key === "ArrowLeft" || event.key === "ArrowUp"
                ? -1
                : 0;
          if (!step) return;
          const points = [...event.currentTarget.querySelectorAll("[data-point]")].map(
            (mark) => mark.getAttribute("data-point") ?? "",
          );
          if (!points.length) return;
          event.preventDefault();
          const index = points.indexOf(selection);
          setSelection(
            points[
              index < 0
                ? step > 0
                  ? 0
                  : points.length - 1
                : (index + step + points.length) % points.length
            ],
          );
        }}
      >
        {children}
      </svg>
      {hover && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 max-w-[min(100%,18rem)] break-words rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow"
          style={{
            left: `${Math.min(hover.x, 100)}%`,
            top: hover.y,
            transform: `translate(-${hover.x}%, calc(-100% - 0.5rem))`,
          }}
        >
          {hover.detail}
        </span>
      )}
      {selection && (
        <p role="status" className="text-sm text-muted-foreground">
          {selection}
        </p>
      )}
    </div>
  );
}

export function mark(detail: string, children: ReactNode, key: number | string) {
  return (
    <g key={key} data-point={detail}>
      {children}
    </g>
  );
}
