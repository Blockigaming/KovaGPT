import { useId, useRef, useState } from "react";
import { serializeChartSvg } from "@/lib/chart-svg-export";
import { safeResponseFilename } from "@/lib/response-files.mjs";
import type { GraphicBlock } from "@/lib/interactive-ui.mjs";

const COLORS = ["#4285d4", "#32866d", "#c06d1e", "#935bd0", "#b74e7d"];

export function ResponseGraphic({ block }: { block: GraphicBlock }) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [hidden, setHidden] = useState<number[]>([]);
  const [detail, setDetail] = useState<string>();
  return (
    <figure className="my-4 min-w-0" aria-labelledby={id}>
      <figcaption id={id} className="font-semibold">
        {block.title}
      </figcaption>
      {block.description && <p className="text-sm text-muted-foreground">{block.description}</p>}
      {block.layers.length > 1 && (
        <div role="group" aria-label="Visible series" className="my-2 flex flex-wrap gap-x-4">
          {block.layers.map((layer, index) => (
            <label key={index} className="inline-flex min-h-10 items-center gap-2">
              <input
                type="checkbox"
                className="accent-current"
                checked={!hidden.includes(index)}
                onChange={() => {
                  setDetail(undefined);
                  setHidden((previous) =>
                    previous.includes(index)
                      ? previous.filter((item) => item !== index)
                      : [...previous, index],
                  );
                }}
              />
              <span>{layer.label}</span>
            </label>
          ))}
        </div>
      )}
      <svg
        ref={svg}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${block.width} ${block.height}`}
        className="block h-auto w-full"
        role="img"
        aria-label={block.title}
      >
        {block.layers.map(
          (layer, index) =>
            !hidden.includes(index) && (
              <g key={index} fill={layer.color ?? COLORS[index % COLORS.length]}>
                {layer.marks.map((mark, item) => (
                  <g key={item} onClick={mark.label ? () => setDetail(mark.label) : undefined}>
                    {mark.label && <title>{mark.label}</title>}
                    {mark.kind === "path" ? (
                      <path
                        d={mark.d}
                        fill={mark.fill ? undefined : "none"}
                        stroke={layer.color ?? COLORS[index % COLORS.length]}
                        strokeWidth={2}
                      />
                    ) : mark.kind === "circle" ? (
                      <circle cx={mark.x} cy={mark.y} r={mark.r} />
                    ) : (
                      <text
                        x={mark.x}
                        y={mark.y}
                        fill="currentColor"
                        fontSize={Math.max(12, block.width / 47)}
                      >
                        {mark.text}
                      </text>
                    )}
                  </g>
                ))}
              </g>
            ),
        )}
      </svg>
      {detail && (
        <p aria-live="polite" role="status" className="text-sm">
          {detail}
        </p>
      )}
      <button
        type="button"
        className="min-h-10 rounded-md px-2 text-sm hover:bg-accent"
        onClick={() => {
          if (!svg.current) return;
          const url = URL.createObjectURL(
            new Blob([serializeChartSvg(svg.current)], { type: "image/svg+xml" }),
          );
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = safeResponseFilename(`${block.title}.svg`);
          anchor.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        Download image
      </button>
      <details className="mt-2 text-sm">
        <summary className="min-h-9 cursor-pointer py-2">Inspect data</summary>
        <ul>
          {block.layers
            .filter((_, index) => !hidden.includes(index))
            .map((layer, index) => (
              <li key={index}>
                {layer.label}
                <ul>
                  {layer.marks
                    .filter((mark) => Boolean(mark.label))
                    .map((mark, item) => (
                      <li key={item}>{mark.label}</li>
                    ))}
                </ul>
              </li>
            ))}
        </ul>
      </details>
    </figure>
  );
}
