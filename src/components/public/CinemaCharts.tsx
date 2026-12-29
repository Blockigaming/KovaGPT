import { useId, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";
import "./cinema-charts.css";

type Story = {
  title: string;
  unit: string;
  series: string[];
  rows: [string, number, number][];
  note: string;
  question: string;
};

const charts: Record<ConsumerModelId, [string, string]> = {
  "kova-xenon-6.2": ["orbit", "Each mark is one packet. Start at the top and read clockwise."],
  "kova-xenon-6.1": ["window", "The dashed line is the 35-minute deadline."],
  "kova-xenon-5": ["race", "Each division represents 100 milliseconds."],
  "kova-xenon-4.6": ["stack", "Each layer represents 10 units per hour."],
  "kova-neon-4.6": ["sound", "One line per vote, counted from the center."],
  "kova-neon-4.5": ["tide", "The height at each end shows the word count."],
  "kova-argon-4.6": ["track", "A complete lap represents 30 minutes."],
  "kova-argon-4.5": ["citrus", "Slice area is proportional to weight."],
};

const invitations: Record<ConsumerModelId, string> = {
  "kova-xenon-6.2": "Select a pass to check how many packets reached the archive.",
  "kova-xenon-6.1": "Select a plan to see if there’s time for a five-minute check.",
  "kova-xenon-5": "Select a build to compare the typical wait with a slow one.",
  "kova-xenon-4.6": "Select a station to check its capacity over four hours.",
  "kova-neon-4.6": "Select an option to compare its share of each group’s votes.",
  "kova-neon-4.5": "Select a section to see how much space it gained or lost.",
  "kova-argon-4.6": "Select a task to see how much of the hour it takes.",
  "kova-argon-4.5": "Select an ingredient to see how much to weigh for each guest.",
};

function compare(id: ConsumerModelId, story: Story, index: number): string {
  const [, a, b] = story.rows[index];
  const total = (col: 1 | 2) => story.rows.reduce((sum, row) => sum + row[col], 0);
  const percent = (part: number, whole: number) => Math.round((100 * part) / whole) + "%";
  switch (id) {
    case "kova-xenon-6.2":
      return a === b
        ? `Both counts are ${a}. Check the packet IDs to rule out duplicates.`
        : `The archive holds ${b} packets, ${percent(b, a)} of the ${a} sent. That leaves ${a - b} to trace.`;
    case "kova-xenon-6.1": {
      const required = a + 5 + b;
      return `Installation, five minutes of checks and recovery take ${required} minutes. ${required > 35 ? `That’s ${required - 35} minutes too long.` : `You have ${35 - required} minutes to spare.`}`;
    }
    case "kova-xenon-5":
      return `The 95th percentile is about ${(b / a).toFixed(1)} times the median. The gap is ${b - a} ms.`;
    case "kova-xenon-4.6":
      return `At ${b} parts per hour, this station can handle ${4 * b} parts in four hours. That’s ${4 * Math.abs(b - a)} ${b < a ? "below" : "above"} the target of ${4 * a}.`;
    case "kova-neon-4.6":
      return `${percent(a, total(1))} of the audience and ${percent(b, total(2))} of the musicians chose this option. That’s ${a + b} votes in all.`;
    case "kova-neon-4.5":
      return `The editor ${b > a ? "added" : "cut"} ${Math.abs(b - a)} words. This section went from ${percent(a, total(1))} of the draft to ${percent(b, total(2))} of the revision.`;
    case "kova-argon-4.6":
      return a === b
        ? `Both plans reserve ${b} minutes for problems. That’s half of the new ${total(2)}-minute plan.`
        : `Trimming ${a - b} minutes leaves ${b} for this task, about ${percent(b, total(2))} of the hour.`;
    case "kova-argon-4.5":
      return `Each serving takes ${a / 4} grams. Two extra guests need another ${b - a} grams, bringing the total to ${b}.`;
  }
}

function moveSelection(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  const rows = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(".story-row");
  if (!rows?.length) return;
  const next: Record<string, number> = {
    ArrowLeft: index - 1,
    ArrowUp: index - 1,
    ArrowRight: index + 1,
    ArrowDown: index + 1,
    Home: 0,
    End: rows.length - 1,
  };
  const target = next[event.key];
  if (typeof target !== "number") return;
  event.preventDefault();
  rows[(target + rows.length) % rows.length].focus();
}

// Stagger marks by data position. All geometry and final values are static.
const cue = (delay: number): CSSProperties => ({
  animationDelay: `calc(var(--cc-cue) + ${delay}ms)`,
});
const sequence = (n: number) => Array.from({ length: n }, (_, i) => i);
const ink = ["var(--film-ink)", "var(--film-pop)"];

function Plot({ kind, values, series }: { kind: string; values: number[]; series: number }) {
  const uid = useId().replace(/:/g, "");
  const shown = (index: number) => index === series || series === -1;
  const [a, b] = values;
  switch (kind) {
    case "orbit":
      return (
        <svg viewBox="-146 -146 292 292" aria-hidden="true">
          {[67, 100, 141].map((r) => (
            <circle
              key={r}
              r={r}
              fill="none"
              stroke="currentColor"
              opacity=".15"
              strokeDasharray={r === 67 ? "1 3" : "0"}
            />
          ))}
          {values.map((v, i) => (
            <g key={i} stroke={ink[i]} opacity={shown(i) ? 1 : 0} className="cc-layer">
              {sequence(80).map((k) => (
                <path
                  key={k}
                  className="cc-tick"
                  style={cue(k * 12 + i * 105)}
                  transform={`rotate(${4.5 * k})`}
                  d={i ? "M0 -80v-15" : "M0 -108v-22"}
                  opacity={k < v ? 1 : 0.1}
                  strokeWidth={i ? 4.3 : 3.2}
                  strokeLinecap="round"
                />
              ))}
            </g>
          ))}
          <circle
            className="cc-delta"
            r={64}
            fill="none"
            stroke={ink[1]}
            strokeWidth="3"
            transform="rotate(-90)"
            pathLength="1"
            strokeDasharray={`${b / a} 1`}
          />
          <g className="cc-radar" fill={ink[1]}>
            <circle cy="-100" r="3" />
            <circle cy="-100" r="8" opacity=".24" />
          </g>
        </svg>
      );
    case "window":
      return (
        <svg viewBox="0 0 500 55" aria-hidden="true" preserveAspectRatio="none">
          <path d="M0 28H500" stroke="currentColor" opacity=".05" strokeWidth="32" />
          {sequence(50).map((k) => (
            <path
              key={k}
              d={`M${k * 10} 8v${k % 5 === 0 ? 39 : 8}`}
              stroke="currentColor"
              strokeOpacity=".25"
            />
          ))}
          <g className="cc-expand">
            {values.map((v, i) => (
              <g key={i} className="cc-layer" opacity={shown(i) ? 1 : 0}>
                <rect width={v * 10} x={i ? a * 10 : 0} y="12" height="32" fill={ink[i]} />
                {i === 1 &&
                  sequence(v).map((k) => (
                    <path
                      key={k}
                      d={`M${(a + k) * 10} 12v32`}
                      stroke="var(--film-base)"
                      opacity=".55"
                      strokeWidth="2"
                    />
                  ))}
              </g>
            ))}
          </g>
          <path
            className="cc-delta"
            d={`M${(a + b) * 10} 51H350`}
            stroke={ink[1]}
            strokeWidth="3"
          />
          <path d="M350 1v53" stroke="var(--film-base)" strokeWidth="5" />
          <path d="M350 1v53" stroke="currentColor" strokeDasharray="4 3" strokeWidth="2" />
        </svg>
      );
    case "race":
      return (
        <svg viewBox="0 0 900 134" aria-hidden="true">
          <path
            className="cc-delta"
            d={`M${a} 60v7H${b}v7`}
            stroke={ink[1]}
            fill="none"
            strokeWidth="2.5"
          />
          {sequence(10).map((k) => (
            <path
              key={k}
              d={`M${k * 100} 5v124`}
              stroke="currentColor"
              strokeWidth="1.5"
              strokeOpacity=".23"
            />
          ))}
          {values.map((v, i) => (
            <g
              key={i}
              className="cc-layer"
              opacity={shown(i) ? 1 : 0}
              transform={`translate(0 ${i ? 96 : 38})`}
            >
              <defs>
                <linearGradient id={uid + i} x2="1" y2="0">
                  <stop stopColor={ink[i]} stopOpacity=".04" />
                  <stop offset="1" stopColor={ink[i]} />
                </linearGradient>
              </defs>
              <g className="cc-expand" style={cue(i * 150)}>
                {sequence(11).map((k) => (
                  <path
                    key={k}
                    stroke={`url(#${uid + i})`}
                    strokeWidth={k === 5 ? 5 : 2.4}
                    strokeOpacity={1 - Math.abs(k - 5) * 0.11}
                    d={`M0 ${(k - 5) * 5} L${v - 5} ${(k - 5) * 3}`}
                  />
                ))}
                <path d={`M${v} -19l-10 38`} stroke={ink[i]} strokeWidth="7" />
              </g>
            </g>
          ))}
        </svg>
      );
    case "stack":
      return (
        <svg viewBox="0 0 300 270" aria-hidden="true">
          <path
            className="cc-delta"
            d={`M144 ${228 - (a - 1) * 17}h6v${(a - b) * 17}h6`}
            fill="none"
            stroke={ink[1]}
            strokeWidth="2"
          />
          {values.map((v, i) => (
            <g key={i} className="cc-layer" fill={ink[i]} opacity={shown(i) ? 1 : 0}>
              {sequence(v / 10).map((k) => (
                <g key={k} transform={`translate(${i ? 220 : 80} ${239 - k * 17})`}>
                  <g className="cc-plate" style={cue(k * 62 + i * 75)}>
                    <path d="M-60 -11L0 -35L60 -11L0 13Z" opacity=".76" />
                    <path d="M-60 -11L0 13V26L-60 2Z" />
                    <path d="M60 -11L0 13V26L60 2Z" opacity=".47" />
                    <path
                      d="M-60 -11L0 13L60 -11M0 13V26"
                      stroke="var(--film-base)"
                      strokeWidth="1.4"
                      fill="none"
                    />
                  </g>
                </g>
              ))}
            </g>
          ))}
        </svg>
      );
    case "sound":
      return (
        <svg viewBox="-320 -44 640 88" aria-hidden="true">
          {values.map((v, i) => (
            <g
              key={i}
              opacity={shown(i) ? 1 : 0}
              transform={i ? "scale(1 1)" : "scale(-1 1)"}
              className="cc-layer"
            >
              {sequence(v).map((k) => (
                <rect
                  key={k}
                  className="cc-frequency"
                  x={10 + k * 13}
                  y="-37"
                  width={i ? 9 : 7}
                  rx="4"
                  height="74"
                  fill={ink[i]}
                  style={cue(k * 31)}
                />
              ))}
            </g>
          ))}
          <path
            className="cc-delta"
            d={`M${-a * 13 - 5} 41H-5M5 41H${b * 13 + 5}`}
            fill="none"
            stroke={ink[1]}
            strokeWidth="2.5"
          />
          <path d="M0 -44V44" stroke="currentColor" strokeWidth="1.6" opacity=".45" />
        </svg>
      );
    case "tide": {
      const left = 207 - a * 0.54,
        right = 207 - b * 0.54;
      return (
        <svg viewBox="0 0 300 214" aria-hidden="true">
          <defs>
            <linearGradient id={uid} x2="1" y2=".2">
              <stop stopColor={ink[0]} stopOpacity=".76" />
              <stop offset="1" stopColor={ink[1]} stopOpacity=".82" />
            </linearGradient>
          </defs>
          {sequence(5).map((k) => (
            <path
              key={k}
              d={`M2 ${207 - k * 48.6}H298`}
              stroke="currentColor"
              opacity=".18"
              strokeDasharray="3 5"
            />
          ))}
          <g className="cc-rise">
            <g className="cc-layer" opacity={series === -1 ? 1 : 0}>
              {sequence(24).map((k) => {
                const y = 207 - ((207 - left) * (k + 1)) / 24,
                  z = 207 - ((207 - right) * (k + 1)) / 24;
                return (
                  <path
                    key={k}
                    d={`M5 ${y}C148 ${y} 152 ${z} 295 ${z}`}
                    stroke={`url(#${uid})`}
                    className="cc-current"
                    style={cue(k * 25)}
                    strokeWidth={k === 23 ? 3 : 1.25}
                    fill="none"
                  />
                );
              })}
            </g>
            <path
              className="cc-delta"
              d={`M5 ${left}L295 ${right}`}
              stroke={ink[0]}
              strokeWidth="2"
              fill="none"
              strokeDasharray="4 4"
            />
            {[left, right].map((y, i) => (
              <rect
                key={i}
                className="cc-layer"
                fill={ink[i]}
                opacity={shown(i) ? 1 : 0}
                x={i ? 291 : 1}
                y={y}
                width="8"
                height={207 - y}
              />
            ))}
          </g>
        </svg>
      );
    }
    case "track":
      return (
        <svg viewBox="0 0 320 222" aria-hidden="true">
          {values.map((v, i) => {
            const d = i
              ? "M160 53h52a58 58 0 0 1 0 116H108a58 58 0 0 1 0 -116Z"
              : "M160 19h52a92 92 0 0 1 0 184H108a92 92 0 0 1 0 -184Z";
            return (
              <g
                key={i}
                className="cc-layer"
                fill="none"
                strokeWidth="28"
                opacity={shown(i) ? 1 : 0}
              >
                <path d={d} stroke={ink[i]} opacity=".09" />
                <path
                  d={d}
                  pathLength="1"
                  stroke={ink[i]}
                  className="cc-lap"
                  strokeDasharray={`${v / 30} 1`}
                  style={{ ...cue(i * 120), "--lap": v / 30 } as CSSProperties}
                />
              </g>
            );
          })}
          <path
            className="cc-delta"
            d="M160 36h52a75 75 0 0 1 0 150H108a75 75 0 0 1 0 -150Z"
            stroke={ink[1]}
            pathLength="1"
            strokeDasharray={`${b / 30} 1`}
            fill="none"
            strokeWidth="3"
          />
          <path d="M160 2V69" stroke="var(--film-base)" strokeWidth="4" />
        </svg>
      );
    case "citrus":
      return (
        <svg viewBox="0 0 300 156" aria-hidden="true">
          <circle
            className="cc-delta"
            cx="75"
            cy="78"
            r={71 * Math.sqrt(b / 300)}
            stroke={ink[1]}
            strokeDasharray="3 3"
            fill="none"
            strokeWidth="1.8"
          />
          {values.map((v, i) => (
            <g
              key={i}
              transform={`translate(${i ? 225 : 75} 78) scale(${Math.sqrt(v / 300)})`}
              fill={ink[i]}
              className="cc-layer"
              opacity={shown(i) ? 1 : 0}
            >
              <g className="cc-slice" style={cue(i * 95)}>
                <circle r="71" fill="none" stroke={ink[i]} strokeWidth="4" />
                {sequence(12).map((k) => (
                  <g key={k} transform={`rotate(${k * 30})`}>
                    <path d="M0 -6L-15 -63 Q0 -68 15 -63Z" opacity={k % 3 === 0 ? 0.82 : 1} />
                    {[-1, 0, 1].map((n) => (
                      <path
                        key={n}
                        d={`M${4 * n} -29L${10 * n} -59`}
                        stroke="var(--film-base)"
                        strokeLinecap="round"
                        opacity=".35"
                        strokeWidth="2.3"
                      />
                    ))}
                  </g>
                ))}
              </g>
            </g>
          ))}
        </svg>
      );
    default:
      return null;
  }
}

export function StoryFigure({ id, story }: { id: ConsumerModelId; story: Story }) {
  const [series, setSeries] = useState(-1);
  const [kind, key] = charts[id];
  const [active, setActive] = useState<number | null>(null);
  const insightId = useId();
  const selected = active !== null && story.rows[active] ? active : null;
  return (
    <figure className="story-figure cc-chart" data-chart={kind}>
      <figcaption>
        <span>Example data · {story.unit}</span>
        <h3>{story.title}</h3>
        <div className="story-legend" role="group" aria-label="Chart series">
          {["Both", ...story.series].map((label, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={series === i - 1}
              onClick={() => {
                setSeries(i - 1);
                setActive(null);
              }}
            >
              {i > 0 && <i aria-hidden="true" style={{ backgroundColor: ink[i - 1] }} />}
              {label}
            </button>
          ))}
        </div>
      </figcaption>
      <div
        className="cc-plot"
        role="group"
        aria-label="Compare values"
        aria-describedby={insightId + "-guide"}
        data-pair={series === -1}
      >
        {story.rows.map(([label, a, b], i) => (
          <button
            key={label}
            type="button"
            className="story-row"
            aria-pressed={selected === i}
            aria-controls={insightId}
            // Keyboard focus can scroll another row beneath a stationary pointer.
            // Only a deliberate move should take the selection back from the keyboard.
            onPointerMove={(event) => {
              if (event.pointerType === "touch" || active === i) return;
              // WebKit can also emit zero-distance moves after a focus scroll.
              if (active !== null && event.movementX === 0 && event.movementY === 0) return;
              setActive(i);
            }}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            onKeyDown={(event) => moveSelection(event, i)}
          >
            <strong>{label}</strong>
            <span className="cc-visual">
              <Plot kind={kind} values={[a, b]} series={series} />
            </span>
            <span className="cc-values">
              {[a, b].map((v, i) => (
                <span key={i} className="cc-reading">
                  {(series === -1 || series === i) && (
                    <span className="story-bar" style={{ color: ink[i] }}>
                      <span className="story-hidden">{story.series[i]} </span>
                      {v}
                    </span>
                  )}
                </span>
              ))}
            </span>
          </button>
        ))}
      </div>
      <div className="cc-summary">
        <span id={insightId + "-guide"} className="story-hidden">
          {invitations[id]}
        </span>
        <output id={insightId} className="cc-insight" aria-live="polite" aria-atomic="true">
          {selected === null ? (
            <span key="overview">{story.note}</span>
          ) : (
            <span key={selected}>
              <strong>{story.rows[selected][0]}</strong> {compare(id, story, selected)}
            </span>
          )}
        </output>
        <small>
          {key}{" "}
          <span className="story-hidden">These examples do not measure model performance.</span>
        </small>
      </div>
    </figure>
  );
}
