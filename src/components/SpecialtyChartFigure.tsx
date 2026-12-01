import { useState, type ReactNode } from "react";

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
  const [detail, setDetail] = useState("");
  return (
    <>
      <svg
        role="img"
        aria-label={name}
        viewBox={`0 0 ${WIDTH} ${height}`}
        className="block w-full"
        onClick={(event) => {
          const mark = (event.target as Element).closest("[data-point]");
          if (mark) setDetail(mark.getAttribute("data-point") ?? "");
        }}
      >
        {children}
      </svg>
      {detail && (
        <p role="status" className="text-sm text-muted-foreground">
          {detail}
        </p>
      )}
    </>
  );
}

export function mark(detail: string, children: ReactNode, key: number | string) {
  return (
    <g key={key} data-point={detail}>
      <title>{detail}</title>
      {children}
    </g>
  );
}
