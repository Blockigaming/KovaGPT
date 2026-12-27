import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";
import { SceneArt } from "./ModelScenes";

type Beat = [title: string, detail: string, caption: string];
type Storyboard = {
  chapter: string;
  scenes: [Beat, Beat, Beat];
  figure: string;
  unit: string;
  answer: string;
  close: string;
};

const films: Record<ConsumerModelId, Storyboard> = {
  "kova-xenon-6.2": {
    chapter: "The missing signal",
    scenes: [
      [
        "Start with the orders",
        "Match the two exports by order ID. Exclude test transactions, retries and refunds. On Tuesday every payment has a matching event. Use that day as the control.",
        "Tuesday · 80 payments · 80 events",
      ],
      [
        "Trace one purchase",
        "On Wednesday, 20 payments have no matching event. Suppose all 20 came from phones. Give Xenon a redacted log and ask where a customer could close the tab after paying, before the confirmation page loads.",
        "Wednesday · 60 matches · 20 gaps",
      ],
      [
        "Try to break the theory",
        "Run a test purchase with an early exit, then another with a page refresh. Each settled order should appear exactly once. If the payment count falls too, reopen the investigation.",
        "Test target · 80 unique events",
      ],
    ],
    figure: "25%",
    unit: "drop in recorded purchases",
    answer:
      "Start with the 20 IDs present only in the settlement report. Compare their devices and redirect logs with matched orders. A pattern in those records gives you a testable lead.",
    close: "Follow the gap back to a single order.",
  },
  "kova-xenon-6.1": {
    chapter: "The release clock",
    scenes: [
      [
        "The seven-minute illusion",
        "A 28-minute deployment leaves seven minutes on the clock. Reversing it takes 22. Ask Xenon to write down the latest safe point to turn back before anyone starts the release.",
        "Full release · 28 + 22 minutes",
      ],
      [
        "Split the release",
        "Two stages bring deployment down to 19 minutes and recovery to 14. That leaves just two minutes to check for errors. The team needs five to see whether the change worked.",
        "Two stages · 19 + 14 minutes",
      ],
      [
        "Start with a small group",
        "Send the change to a small share of traffic first. Budget 12 minutes to deploy, five to observe and eight to reverse. Name the person who can call the rollback.",
        "Canary · 12 + 5 + 8 minutes",
      ],
    ],
    figure: "10",
    unit: "minutes in reserve",
    answer:
      "Only the canary fits all three steps. Set a stop condition before launch and agree on what evidence would justify a wider release in a later window.",
    close: "Leave enough time to change your mind.",
  },
  "kova-xenon-5": {
    chapter: "The long tail",
    scenes: [
      [
        "Two clocks start",
        "Line up the old and new builds under the same load. Ask Xenon to mark the time by which half the requests finish. The midpoint moves from 180 to 140 milliseconds.",
        "Median · 180 ms to 140 ms",
      ],
      [
        "Wait for the last few",
        "Now follow the 95th percentile. In the new build, it takes 890 milliseconds for 95 out of 100 requests to finish. The old build got there in 620.",
        "95th percentile · 620 ms to 890 ms",
      ],
      [
        "Change one condition",
        "Split first visits from repeat visits and compare each group under the same load. If only first visits slow down, trace the work that happens before the cache fills.",
        "Change · median −40 ms · p95 +270 ms",
      ],
    ],
    figure: "+270",
    unit: "milliseconds at the 95th percentile",
    answer:
      "The two percentiles can’t identify a cause. Start by requesting the underlying traces, grouped by cache status, region and route. Change one condition per test.",
    close: "Stay for the last request.",
  },
  "kova-xenon-4.6": {
    chapter: "The afternoon edition",
    scenes: [
      [
        "Ink on paper",
        "Divide the order by the time left. The line must finish 90 copies every hour. At 120 an hour, the press can get all 360 sheets out with an hour to spare.",
        "Press · 120 copies per hour",
      ],
      [
        "A pile starts to grow",
        "Follow a single sheet to the folding table. At 70 copies an hour, the team can fold at most 280 in four hours. Ask Xenon to count the copies still lying flat when the buses leave.",
        "Folding · 70 copies per hour",
      ],
      [
        "Move a pair of hands",
        "Packing can handle 100 an hour. Test whether a second folder can add 20 an hour without slowing packing. Time a small batch before committing to the deadline.",
        "Packing · 100 copies per hour",
      ],
    ],
    figure: "80",
    unit: "copies still waiting for a fold",
    answer:
      "At 70 copies an hour, the extra 80 take about 69 minutes of folding. That assumes a steady supply of sheets. Leave a buffer for setup and the final packing run.",
    close: "Count the copies ready to leave.",
  },
  "kova-neon-4.6": {
    chapter: "A divided vote",
    scenes: [
      [
        "A perfect tie",
        "Thirty people vote for an earlier start. Thirty prefer a later finish. Ten want school hours to stay the same. Ask Neon to keep the third option in sight as it separates the responses.",
        "All 70 votes · 30 / 30 / 10",
      ],
      [
        "Listen to students",
        "Among the 40 students, 24 favor a later finish. Twelve would start earlier and four want no change. Put those counts next to the group size so a reader can see the split.",
        "40 students · 12 / 24 / 4",
      ],
      [
        "Give staff their turn",
        "Of the 30 staff members, 18 favor an earlier start. Six would finish later and six would keep current hours. Both groups have a clear preference. The survey never asked why.",
        "30 staff · 18 / 6 / 6",
      ],
    ],
    figure: "60%",
    unit: "of each group backs a different option",
    answer:
      "Ask everyone the same question. “Which part of your day would become harder if school started earlier or ended later?” Let people describe constraints in their own words.",
    close: "A tie can hold two majorities.",
  },
  "kova-neon-4.5": {
    chapter: "In the margins",
    scenes: [
      [
        "Enter the story later",
        "The first 240 words explain how the interview was arranged. Start at the moment the subject opens the door. Keep one detail that makes the room feel real. The new opening takes 90 words.",
        "Opening · 240 words to 90",
      ],
      [
        "Spend the space",
        "Use 80 of those freed words to show how the main claim was checked. Give Neon the source notes and ask which detail a skeptical reader would want to see first.",
        "Evidence · 280 words to 360",
      ],
      [
        "Find the last line",
        "Cut the paragraph that repeats the opening. End on a consequence the reader can picture. The close now takes 110 words, bringing the piece to 560.",
        "Ending · 160 words to 110",
      ],
    ],
    figure: "120",
    unit: "fewer words in the final draft",
    answer:
      "Keep the sentence that tells the reader how you know. Remove repeated context and any conclusion the reported detail already makes clear.",
    close: "Give the evidence room to breathe.",
  },
  "kova-argon-4.6": {
    chapter: "One hour to practice",
    scenes: [
      [
        "Run the clock forward",
        "Thirty minutes to read, thirty for problems, twenty to review. Put them on a timeline. At the hour mark you would still have the entire review ahead of you.",
        "Original · 30 + 30 + 20 minutes",
      ],
      [
        "Protect the middle",
        "Keep all 30 minutes for the problem set. Ask Argon to narrow the reading to the definitions and examples the problems actually use. Twenty minutes now gets you to the first question.",
        "Reading trimmed · 20 + 30 + 20 minutes",
      ],
      [
        "Close the loop",
        "Use the last ten minutes to retry the two questions that caused the most trouble. Write down anything still unclear for tomorrow, then leave on time.",
        "Final · 20 + 30 + 10 minutes",
      ],
    ],
    figure: "30",
    unit: "minutes of practice kept intact",
    answer:
      "Choose the two mistakes you had the hardest time explaining. Spend five minutes on each, first without notes, then checking your reasoning against the worked example.",
    close: "Finish the last problem before you go.",
  },
  "kova-argon-4.5": {
    chapter: "Around the table",
    scenes: [
      [
        "A recipe for four",
        "Set out 200 grams of flour, 160 of milk and 40 of butter. Give Argon the original amounts and ask it to work out what each guest needs.",
        "Four plates · 40 g butter",
      ],
      [
        "Pull up two chairs",
        "Six divided by four gives a multiplier of 1.5. Weigh out 300 grams of flour and 240 of milk. You’ll also need 60 grams of butter. The wrapper on the counter holds only 50.",
        "Six plates · 60 g butter",
      ],
      [
        "Check the fridge",
        "At ten grams of butter a portion, there’s enough for five full servings. Ask for a five-serving recipe or decide how to share the smaller batch between six guests.",
        "Five full portions · 50 g butter",
      ],
    ],
    figure: "10 g",
    unit: "more butter needed for six",
    answer:
      "Fifty grams makes five full portions with 250 grams of flour and 200 grams of milk. Divide the same batch into six smaller portions if everyone is already at the table.",
    close: "There’s room for one more.",
  },
};

const indexes = (length: number) => Array.from({ length }, (_, i) => i);
const { cos, sin, PI } = Math;
function Picture({ id, step }: { id: ConsumerModelId; step: number }) {
  const ink = "currentColor",
    accent = "var(--film-pop)",
    muted = "var(--film-dim)";
  const count = [4, 6, 5][step];
  switch (id) {
    case "kova-xenon-6.2":
      return (
        <g>
          {indexes(80).map((i) => {
            const lost = i % 4 === 1;
            const gap = step === 1 && lost;
            const target = step === 2 && lost;
            const x = 68 + (i % 10) * 46,
              y = 60 + Math.floor(i / 10) * 40;
            return (
              <g
                key={i}
                className="film-light"
                style={{
                  transform: "translate(" + x + "px," + (y + (gap ? 7 : 0)) + "px)",
                  transitionDelay: (i % 10) * 24 + "ms",
                }}
              >
                <circle
                  r={gap || target ? 11 : 6.8}
                  fill={gap || target ? "none" : accent}
                  stroke={gap ? "#f5774a" : accent}
                  strokeWidth={1.5}
                />
                {gap ? (
                  <path d="M-4 -4L4 4M-4 4L4 -4" stroke="#f5774a" strokeWidth={1.7} />
                ) : target ? (
                  <path
                    d="M-5 0L-1 4L5 -4"
                    fill="none"
                    stroke={accent}
                    strokeWidth="2.7"
                    strokeLinecap="round"
                  />
                ) : (
                  <circle r="2.25" fill="white" />
                )}
              </g>
            );
          })}
        </g>
      );
    case "kova-xenon-6.1": {
      const mins = [50, 33, 25][step];
      return (
        <g transform="translate(275,204)">
          {indexes(60).map((i) => (
            <path
              key={i}
              transform={"rotate(" + i * 6 + ")"}
              d={i % 5 ? "M0 -187v8" : "M0 -187v17"}
              stroke={i < 35 ? ink : muted}
              strokeWidth={i % 5 ? 1 : 3}
            />
          ))}
          <circle r="148" fill="none" stroke={muted} strokeWidth={15} />
          <circle
            r="148"
            fill="none"
            transform="rotate(-90)"
            stroke={accent}
            strokeWidth="15"
            pathLength="60"
            strokeDasharray={mins + " 60"}
          />
          <path d="M0 -133V-169" stroke={ink} strokeWidth={4} transform="rotate(210)" />
          <text y="18" fontSize="104">
            {mins}
          </text>
          <text y="59">MINUTES</text>
        </g>
      );
    }
    case "kova-xenon-5": {
      const pair = [
        [180, 140],
        [620, 890],
        [-40, 270],
      ][step];
      return (
        <g transform="skewY(-8) translate(0,60)">
          {indexes(10).map((i) => (
            <path
              key={i}
              d={"M" + (55 + i * 48) + " 60v286"}
              stroke={muted}
              strokeDasharray="4 8"
            />
          ))}
          {pair.map((n, i) => (
            <g key={i} transform={"translate(46," + (104 + i * 154) + ")"}>
              <text textAnchor="start" fontSize="22">
                {(step === 2 ? ["Median", "p95"] : ["Before", "After"])[i]}
              </text>
              <text x="450" textAnchor="end" fontSize="27">
                {step === 2 && n > 0 ? "+" : ""}
                {n} ms
              </text>
              <rect
                y={15}
                x={step === 2 && i === 1 ? 56 : 0}
                width={Math.abs(n) * (step === 2 ? 1.4 : 0.5)}
                height={47}
                fill={i ? accent : ink}
              />
              <path
                d="M0 15L-25 62 M18 15L-7 62 M36 15L11 62"
                stroke="var(--film-base)"
                strokeWidth="6"
              />
            </g>
          ))}
        </g>
      );
    }
    case "kova-xenon-4.6":
      return (
        <g transform="translate(270 305) skewY(-12)">
          {indexes(12).map((i) => (
            <g
              key={i}
              style={{
                opacity: i < [12, 7, 10][step] ? 1 : 0,
                transform: "translateY(" + -i * 17 + "px)",
                transitionDelay: i * 28 + "ms",
              }}
            >
              <path
                d="M-204 -47L-33 -115L210 -36L46 62Z"
                fill={accent}
                stroke="var(--film-base)"
                strokeWidth="2"
              />
              <path d="M-204 -47v14L46 76V62Z" fill="var(--film-base)" stroke={ink} />
              <path d="M46 62L210 -36v13L46 76Z" fill={ink} stroke="var(--film-base)" />
            </g>
          ))}
          <text
            fill="var(--film-base)"
            transform={"translate(0 " + (-[11, 6, 9][step] * 17 - 6) + ") skewY(20)"}
            fontSize="76"
          >
            {[120, 70, 100][step]}
          </text>
        </g>
      );
    case "kova-neon-4.6":
      return (
        <g>
          {["Earlier", "Later", "Same"].map((name, k) => (
            <text key={name} x={93 + k * 182} y="368" fontSize={23}>
              {name}
            </text>
          ))}
          {indexes(70).map((i) => {
            const j = i < 30 ? 0 : i < 60 ? 1 : 2;
            const index = i - j * 30;
            const student = index < [12, 24, 4][j];
            const active = step === 0 || student === (step === 1);
            const n = step === 2 ? (index + [18, 6, 6][j]) % [30, 30, 10][j] : index;
            return (
              <circle
                key={i}
                style={{
                  transform:
                    "translate(" +
                    (35 + j * 182 + (n % 5) * 29) +
                    "px," +
                    (301 - Math.floor(n / 5) * 43) +
                    "px)",
                  transitionDelay: (index % 5) * 42 + "ms",
                }}
                r={active ? 12 : 5}
                fill={student ? accent : ink}
                opacity={active ? 1 : 0.16}
              />
            );
          })}
        </g>
      );
    case "kova-neon-4.5":
      return (
        <g>
          {indexes(3).map((k) => (
            <g
              key={k}
              transform={"translate(40," + (35 + k * 123) + ")"}
              opacity={k === step ? 1 : 0.38}
            >
              <text fontSize="25" textAnchor="start">
                {["Opening", "Evidence", "Conclusion"][k]}
              </text>
              <text fontSize="25" textAnchor="end" x="462">
                {(k <= step ? [90, 360, 110] : [240, 280, 160])[k]}
              </text>
              {indexes(6).map((i) => (
                <rect
                  key={i}
                  y={19 + i * 12}
                  width={
                    (k <= step ? [110, 446, 138] : [301, 351, 200])[k] *
                    (i === 5 ? 0.6 : 1 - (i % 3) * 0.08)
                  }
                  height="4"
                  fill={k === step ? accent : ink}
                  style={{ transitionDelay: i * 54 + "ms" }}
                />
              ))}
              {k === step && k !== 1 && (
                <path
                  d="M153 15Q251 59 377 30L180 74"
                  fill="none"
                  stroke={accent}
                  strokeWidth={2.5}
                />
              )}
            </g>
          ))}
        </g>
      );
    case "kova-argon-4.6":
      return (
        <g transform="translate(21 32)">
          {["Read", "Practice", "Review"].map((label, i) => {
            const n = [
              [30, 30, 20],
              [20, 30, 20],
              [20, 30, 10],
            ][step][i];
            const base = i === 0 ? 0 : (step ? 20 : 30) + (i === 2 ? 30 : 0);
            return (
              <g key={i} transform={"translate(0 " + i * 100 + ")"}>
                <text y={22} fontSize={21} textAnchor="start">
                  {label} · {n} min
                </text>
                <rect y={38} width="505" height={48} rx={24} fill={muted} />
                <rect
                  y={38}
                  x={base * 6.3}
                  width={n * 6.3}
                  height={48}
                  rx={24}
                  fill={i === 1 ? accent : ink}
                />
              </g>
            );
          })}
          <path d="M378 0v310" stroke={accent} strokeDasharray="4 5" strokeWidth={2} />
          <text x="378" y="340">
            60 MIN
          </text>
        </g>
      );
    case "kova-argon-4.5":
      return (
        <g transform="translate(275 205)">
          <ellipse rx="222" ry="186" fill="var(--film-dim)" stroke={accent} strokeWidth="2" />
          {indexes(6).map((i) => {
            const a = (2 * PI * i) / count;
            return (
              <g
                key={i}
                style={{
                  transform:
                    "translate(" +
                    sin(a) * 155 +
                    "px," +
                    cos(a) * 129 +
                    "px) rotate(" +
                    -a +
                    "rad) scale(" +
                    (i < count ? 1 : 0) +
                    ")",
                }}
              >
                <circle r="47" fill="#fff8e8" stroke="#c67a44" strokeWidth="2" />
                <circle r="40" fill="none" stroke="#366a50" strokeWidth="2" />
                <circle r="33" fill="none" stroke="#e4cfaa" />
                <path
                  d="M-60 -25v50 M-64 -24v15h8v-15 M59 -25V25 M59 -25q-11 18 0 29"
                  fill="none"
                  stroke={ink}
                  strokeWidth="2"
                />
              </g>
            );
          })}
          <text fontSize="66" y="4">
            {count}
          </text>
          <text y="33">SERVINGS</text>
        </g>
      );
  }
}

// Each motif has six layers, one for each effort. Reuse the same geometry in the end title.
export function StorySignature({ id, effort = 5 }: { id: ConsumerModelId; effort?: number }) {
  const motif = (i: number) => {
    const x = 70 + i * 100;
    switch (id) {
      case "kova-xenon-6.2":
        return (
          <g>
            {Array.from({ length: 10 }, (_, j) => (
              <path
                key={j}
                d={`M-12 ${29 + i * 31 + j * 2} C190 ${330 - i * 52} 236 ${-133 + i * 61 + j * 10} 330 112 S478 ${348 - i * 70 - j * 6} 656 ${26 + 30 * i + j * 1.4}`}
                strokeWidth={j === 0 ? 2.4 : 0.7}
              />
            ))}
            <circle cx={320} cy={100 + i * 2} r={5 + i * 4} strokeWidth={1.6} />
          </g>
        );
      case "kova-xenon-6.1":
        return (
          <g transform={`rotate(${i * 60} 320 112)`}>
            <path d="M320 11 A101 101 0 0 1 403 54" strokeWidth="9" strokeDasharray="2 3" />
            <path d="M320 29 A83 83 0 0 1 386 62" strokeWidth="1.2" />
            <path d="M320 21 V51 M320 74V112" strokeWidth="3" />
            <circle cx="320" cy="112" r={16 + i * 5} />
          </g>
        );
      case "kova-xenon-5":
        return (
          <g transform={`translate(${x - 67} 0) skewX(-29)`}>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
              <path
                key={n}
                d={`M${86 + n * 8} ${58 - n * 4}V${188 - n * 7}`}
                strokeWidth={n * 0.96 + 0.5}
              />
            ))}
          </g>
        );
      case "kova-xenon-4.6":
        return (
          <g transform={`translate(${x} 110) rotate(${i * 11 - 28}) skewY(-16)`}>
            {Array.from({ length: 7 }, (_, n) => (
              <rect
                key={n}
                x="-53"
                y={-71 + n * 6}
                width="106"
                height="110"
                fill="var(--film-base)"
                strokeWidth="1.7"
              />
            ))}
            <path d="M-36 -15H34M-36 6H34M-36 23H34M-36 40H18" strokeWidth="5" />
          </g>
        );
      case "kova-neon-4.6":
        return (
          <g transform={`rotate(${i * 30} 320 110)`}>
            {Array.from({ length: 8 }, (_, n) => (
              <ellipse
                key={n}
                cx="320"
                cy="110"
                ry={94 - n * 3.5}
                rx={17 + n * 2.8}
                strokeWidth={1.3}
              />
            ))}
          </g>
        );
      case "kova-neon-4.5":
        return (
          <g transform={`translate(${x - 51} 0)`} strokeLinecap="round">
            <path
              d="M-12 134 C46 102 111 -7 62 49 C23 90 -35 188 32 149 S107 48 65 135 Q48 169 104 132"
              strokeWidth="5"
            />
            <path d="M-20 184Q54 172 92 180" strokeWidth="1.8" />
          </g>
        );
      case "kova-argon-4.6":
        return (
          <g transform={`translate(${x} 110) rotate(32)`}>
            {Array.from({ length: 6 }, (_, n) => (
              <rect
                key={n}
                x={-46 + n * 7}
                y={-88 + n * 7}
                rx={46 - n * 7}
                width={92 - 14 * n}
                height={176 - n * 14}
                strokeWidth="3.5"
              />
            ))}
          </g>
        );
      case "kova-argon-4.5":
        return (
          <g transform={`translate(${x} ${i % 2 ? 149 : 71})`}>
            <circle r="54" fill="var(--film-base)" strokeWidth="3" />
            <circle r="47" strokeDasharray="1 4" strokeWidth="4" />
            <circle r="37" />
            <path
              d="M-17 12 Q-30 -17 8 -18 Q23 20 -17 12Z M-22 19L3 -12 M-9 3Q9 -2 19 16Q4 27 -9 3Z"
              strokeWidth="2"
            />
          </g>
        );
    }
  };
  return (
    <svg
      className="film-signature"
      viewBox="0 0 640 220"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <g key={i} data-active={i <= effort}>
          {motif(i)}
        </g>
      ))}
    </svg>
  );
}

function jump(el: Element | null, block: ScrollLogicalPosition = "start") {
  el?.scrollIntoView({
    block,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

export function StoryRail({ id, children }: { id: ConsumerModelId; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState(false);
  const [end, setEnd] = useState(false);
  const [chapter, setChapter] = useState(0);
  useEffect(() => {
    const rail = nav.current!;
    const root = rail.closest("article")!;
    const parts = Array.from(root.querySelectorAll<HTMLElement>("[data-film-chapter]"));
    let frame = 0;
    function position() {
      frame = 0;
      const bounds = root.getBoundingClientRect();
      const progress = Math.max(
        0,
        Math.min(1, -bounds.top / Math.max(1, bounds.height - window.innerHeight)),
      );
      rail.style.setProperty("--film-progress", String(progress));
      setEnd(progress >= 0.999);
      let active = 0;
      parts.forEach((part, index) => {
        const rect = part.getBoundingClientRect();
        if (rect.top <= window.innerHeight * 0.49) active = index;
        if (rect.bottom >= 0 && rect.top <= window.innerHeight) {
          const f = (window.innerHeight - rect.top) / (window.innerHeight + rect.height);
          part.style.setProperty("--film-pass", String(f));
        }
      });
      setChapter(active);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(position);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) entry.target.setAttribute("data-lit", "true");
          else if (entry.boundingClientRect.top > 0) entry.target.removeAttribute("data-lit");
        }
      },
      { rootMargin: "0px 0px -5% 0px" },
    );
    root
      .querySelectorAll(
        "[data-reveal], .story-row, .story-plans>div, .models-config-content, .public-try-kova",
      )
      .forEach((e) => reveal.observe(e));
    position();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      observer.disconnect();
      reveal.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    const el = nav.current!.closest("article")!;
    let y = window.scrollY,
      prev = performance.now(),
      frame = 0;
    const pause = () => setPlaying(false);
    const manual = (e: Event) => {
      if (
        e.target instanceof Element &&
        e.target.closest(".film-toggle") &&
        (e.type === "pointerdown" ||
          e.type === "touchstart" ||
          (e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ")))
      )
        return;
      pause();
    };
    function advance(now: number) {
      const remaining = el.getBoundingClientRect().bottom - innerHeight;
      if (remaining <= 1 || document.hidden) {
        pause();
        return;
      }
      y += Math.min(
        remaining,
        (Math.min(65, now - prev) * Math.max(62, innerHeight * 0.112)) / 1000,
      );
      prev = now;
      window.scrollTo({ top: y, behavior: "instant" });
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    const events = ["keydown", "pointerdown", "wheel", "touchstart", "hashchange", "blur"];
    events.forEach((type) => window.addEventListener(type, manual, { passive: true }));
    document.addEventListener("visibilitychange", pause);
    return () => {
      events.forEach((type) => window.removeEventListener(type, manual));
      document.removeEventListener("visibilitychange", pause);
      cancelAnimationFrame(frame);
    };
  }, [playing]);
  return (
    <nav className="film-rail" aria-label="Story controls" ref={nav}>
      {children}
      <div className="film-chapters">
        {["Opening", "Story", "Chart", "Verdict", "Try", "Credits"].map((label, i) => (
          <button
            key={label}
            type="button"
            aria-current={chapter === i ? "step" : undefined}
            onClick={() =>
              jump(nav.current!.closest("article")!.querySelectorAll("[data-film-chapter]")[i])
            }
          >
            {label}
          </button>
        ))}
      </div>
      <span className="film-name">{films[id].chapter}</span>
      <button
        className="film-toggle"
        type="button"
        onClick={() => {
          if (end && !playing)
            nav.current!.closest("article")!.scrollIntoView({ behavior: "instant" });
          setPlaying(!playing);
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path
            fill="currentColor"
            d={playing ? "M3 2h4v12H3zM10 2h4v12h-4z" : "M3 1L14 8L3 15Z"}
          />
        </svg>
        {playing ? "Pause" : end ? "Replay" : "Play story"}
      </button>
    </nav>
  );
}

export function StorySequence({
  id,
  title,
  intro,
}: {
  id: ConsumerModelId;
  title: string;
  intro: string;
}) {
  const film = films[id];
  const [step, setStep] = useState(0);
  const reel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = reel.current!;
    const pages = Array.from(root.querySelectorAll<HTMLElement>(".film-beat"));
    const art = root.querySelector<HTMLElement>(".film-stage")!;
    let frame = 0;
    function paint() {
      frame = 0;
      const h = window.innerHeight;
      const box = root.getBoundingClientRect();
      if (box.top > h || box.bottom < 0) return;
      const pinned = window.matchMedia("(max-width: 760px)").matches && art.offsetHeight < h * 0.55;
      const mid = pinned ? h * 0.73 : h * 0.52;
      let i = 0;
      for (const [index, page] of pages.entries()) {
        if (page.getBoundingClientRect().top <= mid) i = index;
      }
      setStep(i);
      const progress = Math.min(1, Math.max(0, (h * 0.5 - box.top) / box.height));
      art.style.setProperty("--film-roll", String(progress));
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    paint();
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);
  return (
    <section className="film-sequence" data-film-chapter="">
      <header className="film-intro" data-reveal="">
        <StorySignature id={id} />
        <p className="film-kicker">A worked example</p>
        <h2>{title}</h2>
        <p>{intro}</p>
      </header>
      <div className="film-reel" ref={reel} data-scene={step}>
        <figure className="film-stage">
          <div className="film-frame">
            <svg
              className="film-visual"
              viewBox="0 0 550 408"
              aria-hidden="true"
              textAnchor="middle"
              fill="currentColor"
            >
              <Picture id={id} step={step} />
            </svg>
            <figcaption key={step}>{film.scenes[step][2]}</figcaption>
            <div className="film-scrub" role="group" aria-label="Story scenes">
              {film.scenes.map(([name], i) => (
                <button
                  type="button"
                  aria-label={name}
                  title={name}
                  key={name}
                  aria-pressed={i === step}
                  onClick={() => {
                    const page = reel.current!.querySelectorAll(".film-beat")[i];
                    const mobile = window.matchMedia("(max-width:760px)").matches;
                    const rect = page.getBoundingClientRect();
                    window.scrollTo({
                      top:
                        scrollY +
                        rect.top +
                        Math.min(rect.height * 0.5, innerHeight * 0.24) -
                        innerHeight * (mobile ? 0.67 : 0.49),
                      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                        ? "instant"
                        : "smooth",
                    });
                  }}
                />
              ))}
            </div>
          </div>
        </figure>
        <div className="film-script">
          {film.scenes.map(([name, description], i) => (
            <section className="film-beat" key={name} data-focus={i === step}>
              <span className="film-kicker">0{i + 1} &nbsp; / &nbsp; 03</span>
              <h2>{name}</h2>
              <p>{description}</p>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}

// A visual resolution, tied to the evidence in each article.
function Resolution({ id }: { id: ConsumerModelId }) {
  const art = () => {
    switch (id) {
      case "kova-xenon-6.2":
        return (
          <g>
            {indexes(8).map((i) => (
              <rect
                key={i}
                x={122 - i * 6}
                y={63 - i * 5}
                rx="30"
                width="240"
                height="310"
                stroke="currentColor"
                strokeOpacity={0.53 - 0.06 * i}
              />
            ))}
            <rect
              x="122"
              y="63"
              width="240"
              height="310"
              rx="30"
              fill="var(--cover)"
              stroke="currentColor"
            />
            <text x="242" y="105" className="shot-note">
              ORDER TRACE
            </text>
            <path d="M122 127H362M122 289H362" stroke="currentColor" strokeDasharray="5 5" />
            <text x="242" y="203" fontSize="73">
              01
              <tspan fontSize="32" opacity=".64">
                {" "}
                / 20
              </tspan>
            </text>
            <text x="242" y="249" className="shot-note">
              EVENT MISSING
            </text>
            {indexes(39).map((i) => (
              <path
                key={i}
                stroke="currentColor"
                strokeWidth={1 + (i % 4)}
                d={`M${164 + i * 4.1} 313v34`}
              />
            ))}
            <path className="shot-scan" stroke="#49ffe5" strokeWidth="3" d="M102 194H382" />
          </g>
        );
      case "kova-xenon-6.1":
        return (
          <g transform="translate(240 200)">
            {indexes(35).map((i) => (
              <path
                key={i}
                transform={`rotate(${(360 * i) / 35})`}
                d="M0 -173V-134"
                strokeWidth="15"
                stroke={i < 25 ? "currentColor" : "var(--film-pop)"}
                opacity={i < 25 ? 0.26 : 1}
              />
            ))}
            <g className="shot-hand">
              <path d="M0 -107V-182" stroke="currentColor" strokeWidth="3" />
              <circle r="6" cy="-102" />
            </g>
            <text y="17" fontSize="84">
              25<tspan fontSize="29"> / 35</tspan>
            </text>
            <text y="59" className="shot-note">
              MINUTES
            </text>
          </g>
        );
      case "kova-xenon-5":
        return (
          <g transform="translate(9 25)">
            <path d="M32 60V315M420 60V315" stroke="currentColor" strokeDasharray="3 9" />
            {[
              [620, 104],
              [890, 232],
            ].map(([time, y]) => (
              <g key={y}>
                <text
                  x="30"
                  y={y}
                  fontSize="54"
                  textAnchor="start"
                  fontWeight="bold"
                  fontStyle="italic"
                >
                  {time} ms
                </text>
                {indexes(6).map((n) => (
                  <path
                    key={n}
                    d={`M32 ${y + 20 + n * 9}h${time * 0.435}`}
                    pathLength="1"
                    strokeDasharray="1"
                    strokeWidth={n + 1}
                    className="shot-streak"
                    stroke={time === 890 ? "#ff8959" : "currentColor"}
                  />
                ))}
              </g>
            ))}
            <text x="226" y="337" className="shot-note">
              95TH PERCENTILE
            </text>
          </g>
        );
      case "kova-xenon-4.6":
        return (
          <g transform="rotate(-7 240 200)">
            {indexes(6).map((i) => (
              <rect
                key={i}
                x={43 - 3 * i}
                y={27 + 4 * i}
                width="404"
                height="316"
                fill="var(--cover)"
                stroke="currentColor"
                strokeWidth="2"
              />
            ))}
            <path d="M48 119H410M48 274H410M48 281H410" stroke="currentColor" strokeWidth="4" />
            <text x="230" y="94" className="shot-note">
              THE AFTERNOON EDITION
            </text>
            <g className="shot-stamp">
              <text x="228" y="241" fontWeight="900" fontSize="138">
                +69
              </text>
            </g>
            <text x="230" y="326" className="shot-note">
              MORE MINUTES TO FOLD
            </text>
          </g>
        );
      case "kova-neon-4.6":
        return (
          <g>
            {["STUDENTS", "STAFF"].map((label, i) => (
              <g key={i} transform={`translate(${i ? 312 : 168} ${i ? 258 : 141})`}>
                {indexes(9).map((n) => (
                  <ellipse
                    key={n}
                    className="shot-halo"
                    rx={121 - n * 3}
                    ry={123 - n * 3}
                    fill="none"
                    stroke={i ? "var(--film-pop)" : "currentColor"}
                    strokeWidth={n === 0 ? 3 : 1}
                    opacity={1 - n * 0.085}
                  />
                ))}
                <text y="-21" className="shot-note">
                  {label}
                </text>
                <text y="35" fontSize="44" fontStyle="italic">
                  {i ? "Earlier" : "Later"}
                </text>
              </g>
            ))}
          </g>
        );
      case "kova-neon-4.5":
        return (
          <g transform="rotate(-4 240 200)">
            {indexes(10).map((n) => (
              <path key={n} d={`M14 ${44 + n * 34}H459`} stroke="currentColor" opacity=".2" />
            ))}
            <text x="230" y="140" fontSize="47" opacity=".66">
              As you can see,
            </text>
            <path
              d="M52 126Q244 140 398 114"
              stroke="var(--film-pop)"
              strokeWidth="6"
              pathLength="1"
              strokeDasharray="1"
              className="shot-streak"
              fill="none"
            />
            <text x="229" y="237" fontStyle="italic" fontSize="64">
              Show me.
            </text>
            <path
              d="M81 254Q260 265 382 246 Q108 267 117 276"
              pathLength="1"
              strokeDasharray="1"
              className="shot-streak"
              stroke="var(--film-pop)"
              strokeWidth="4"
              fill="none"
            />
          </g>
        );
      case "kova-argon-4.6":
        return (
          <g transform="rotate(-13 240 200)">
            {[0, 1].map((i) => (
              <g key={i} transform={`translate(45 ${i * 140 + 67})`}>
                <rect
                  width="390"
                  height="120"
                  rx="60"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <rect
                  width="370"
                  x="10"
                  y="10"
                  height="100"
                  rx="50"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <circle r="36" cx="62" cy="60" className="shot-lane" />
                <text x="189" y="81" fontSize="63" fontStyle="italic" fontWeight="800">
                  5 min
                </text>
              </g>
            ))}
          </g>
        );
      case "kova-argon-4.5":
        return (
          <g transform="translate(240 200)">
            <circle r="176" fill="var(--cover)" stroke="currentColor" strokeWidth="2" />
            <circle
              r="162"
              stroke="currentColor"
              fill="none"
              strokeDasharray="2 5"
              strokeWidth="8"
            />
            {indexes(6).map((n) => (
              <g key={n} transform={`rotate(${n * 60})`}>
                <path
                  d="M-26 -45L-70 -122Q0 -160 70 -122L26 -45Z"
                  className={n === 5 ? "shot-cut" : undefined}
                  stroke="currentColor"
                  fill={n === 5 ? "none" : "#efbd45"}
                  strokeWidth="2"
                  strokeDasharray={n === 5 ? "4 6" : undefined}
                />
              </g>
            ))}
            <text y="18" fontSize="58" fontStyle="italic">
              5
            </text>
          </g>
        );
    }
  };
  return (
    <svg
      className="film-answer"
      fill="currentColor"
      textAnchor="middle"
      viewBox="0 0 480 400"
      aria-hidden="true"
    >
      {art()}
    </svg>
  );
}

export function StoryResult({
  id,
  question,
  children,
}: {
  id: ConsumerModelId;
  question: string;
  children: ReactNode;
}) {
  const film = films[id];
  return (
    <>
      <section className="film-evidence" data-film-chapter="">
        <div className="film-stat" data-reveal="">
          <StorySignature id={id} />
          <strong>{film.figure}</strong>
          <p>{film.unit}</p>
        </div>
        {children}
      </section>
      <section className="film-verdict" data-film-chapter="">
        <SceneArt id={id} offset={10} />
        <Resolution id={id} />
        <div data-reveal="">
          <p className="film-kicker">One last question</p>
          <h2>{question}</h2>
          <p>{film.answer}</p>
        </div>
      </section>
    </>
  );
}

export function StoryClose({ id, children }: { id: ConsumerModelId; children: ReactNode }) {
  return (
    <footer className="film-close" data-film-chapter="">
      <div className="film-final">
        <StorySignature id={id} />
        <div data-reveal="">
          <p className="film-kicker">{films[id].chapter}</p>
          <h2>{films[id].close}</h2>
          <button type="button" onClick={(e) => jump(e.currentTarget.closest("article"))}>
            Back to the beginning ↑
          </button>
        </div>
      </div>
      {children}
    </footer>
  );
}
