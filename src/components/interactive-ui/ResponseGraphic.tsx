import { useId, useState } from "react";
import type { GraphicBlock } from "@/lib/interactive-ui.mjs";

const COLORS = ["#4285d4", "#32866d", "#c06d1e", "#935bd0", "#b74e7d"];

export function ResponseGraphic({ block }: { block: GraphicBlock }) {
  const id = useId();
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
