import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { Link } from "@tanstack/react-router";
import { PublicShell } from "@/components/public/PublicShell";
import {
  CONSUMER_MODELS,
  type ConsumerModel,
  type ConsumerModelId,
} from "@/lib/consumer-model-selection.mjs";
import { CAPABILITY_REGISTRY } from "@/lib/capability-registry";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import "./models-page.css";
import { PublicTryKova } from "./PublicTryKova";

const CONFIGURATIONS = CAPABILITY_REGISTRY.modesByTier.pro;
const FAMILIES = [
  {
    name: "Xenon",
    role: "PREMIUM_REASONING",
    summary: "Complex questions and advanced reasoning.",
  },
  {
    name: "Neon",
    role: "ADVANCED_REASONING",
    summary: "A balance of speed, detail and structured thinking.",
  },
  {
    name: "Argon",
    role: "DEFAULT_CHAT",
    summary: "Everyday questions and quick, useful responses.",
  },
];
// Editorial examples, not measured speed or quality claims. Keep model identities
// and plan eligibility sourced from the consumer catalog, not a second registry.
const ARTICLES: Record<
  ConsumerModelId,
  { title: string; summary: string; intro: string; examples: readonly string[] }
> = {
  "kova-xenon-6.2": {
    title: "Introducing Xenon 6.2",
    summary: "Follow a problem from the first clue to a fix you can check.",
    intro:
      "A chart dips the morning after a release. Did customers leave, or did the new checkout stop counting purchases? Xenon 6.2 brings OpenAI’s GPT-6.3 Astra to KovaGPT for questions that cross the boundaries between code, design and research.",
    examples: [
      "Which checkout event should I verify first?",
      "List three explanations for a drop in recorded purchases.",
      "Compare these two event handlers. Find a path where payment succeeds but tracking fails.",
      "Review this mobile checkout screenshot and the event log. Where do the two disagree?",
      "Design a test that separates a real drop in orders from a tracking failure. Include a control.",
      "Audit this checkout change from the interface through payment and analytics. Give me a minimal fix, regression tests and the evidence I still need before shipping.",
    ],
  },
  "kova-xenon-6.1": {
    title: "Reason through your most complex work",
    summary: "Explore demanding questions, complex projects and careful analysis.",
    intro:
      "Choose Xenon 6.1 for work with multiple constraints, competing options or a need for careful evaluation. Adjust response effort to suit the scope of the question, rather than changing models for every step.",
    examples: [
      "Summarize a complicated issue in three sentences.",
      "Break a challenging project into milestones and dependencies.",
      "Investigate a difficult coding problem and check assumptions.",
      "Compare several architectures, constraints and trade-offs.",
      "Develop a detailed research plan with alternatives and limitations.",
      "Review a complex project from several perspectives, identify risks and produce a comprehensive plan.",
    ],
  },
  "kova-xenon-5": {
    title: "Advanced reasoning for demanding tasks",
    summary: "Work through demanding reasoning and multi-step decisions.",
    intro:
      "Xenon 5 is an advanced-reasoning product choice. Use it for structured analysis, problems that require several steps, and work where explaining trade-offs is more useful than giving an immediate answer.",
    examples: [
      "Give the key takeaway from a technical question.",
      "Outline a solution to a multi-step problem.",
      "Work through a math problem and check the result.",
      "Evaluate competing solutions against explicit requirements.",
      "Review a long specification for inconsistencies and omissions.",
      "Build a comprehensive decision analysis, including assumptions, alternatives and a verification checklist.",
    ],
  },
  "kova-xenon-4.6": {
    title: "Solve problems with structured thinking",
    summary: "A previous-generation Xenon option for structured problem solving.",
    intro:
      "Xenon 4.6 remains a separate product selection in the Xenon family. Explore it for established workflows such as technical explanations, planning and comparisons. Choose the effort that fits the task.",
    examples: [
      "Condense a technical explanation into its main point.",
      "Organize requirements into a practical checklist.",
      "Explain a multi-stage calculation step by step.",
      "Review an existing plan and identify overlooked dependencies.",
      "Compare implementation approaches and document the reasoning.",
      "Audit a detailed project plan for gaps, assumptions, dependencies and possible improvements.",
    ],
  },
  "kova-neon-4.6": {
    title: "Balanced intelligence for everyday work",
    summary: "Combine everyday productivity with more structured thinking.",
    intro:
      "Neon 4.6 is the balanced-intelligence option. It is a useful choice to explore when your request benefits from both concise communication and a considered, organized response.",
    examples: [
      "Rewrite a short message with clearer wording.",
      "Turn meeting notes into decisions and next steps.",
      "Analyze a small table and explain its main patterns.",
      "Compare two approaches to a project and recommend next steps.",
      "Create a detailed report outline with supporting questions.",
      "Develop a thorough project brief that integrates requirements, alternatives and review criteria.",
    ],
  },
  "kova-neon-4.5": {
    title: "Organize, write and analyze",
    summary: "A previous-generation Neon option for writing and practical analysis.",
    intro:
      "Neon 4.5 is a separate model choice in the balanced family. Try it for familiar writing, organization and analysis workflows, selecting a deeper configuration when the request becomes more involved.",
    examples: [
      "Improve the clarity of a short paragraph.",
      "Create an organized outline for a presentation.",
      "Compare several drafts against the same requirements.",
      "Review a document for inconsistencies and missing context.",
      "Organize scattered notes into a structured planning document.",
      "Prepare a complete editorial review with revisions, rationale and a final checklist.",
    ],
  },
  "kova-argon-4.6": {
    title: "Fast answers for everyday questions",
    summary: "Start with quick answers, explanations and everyday tasks.",
    intro:
      "Argon 4.6 is the default everyday model choice. Use it for quick questions, straightforward writing and explanations. Increase response effort for tasks that need more organization or detail.",
    examples: [
      "Explain a term in a sentence or two.",
      "Explain a new concept with a short worked example.",
      "Create a step-by-step guide and check the instructions.",
      "Compare several everyday options with pros and cons.",
      "Turn a long list of tasks into a detailed schedule.",
      "Work through a complicated everyday planning request, explaining constraints and checking the proposed steps.",
    ],
  },
  "kova-argon-4.5": {
    title: "Keep everyday tasks simple",
    summary: "A previous-generation Argon option for familiar everyday tasks.",
    intro:
      "Argon 4.5 is another distinct selection in the Argon family. Explore it for short questions, simple writing tasks and practical organization, with more effort when you want a fuller explanation.",
    examples: [
      "Write a concise reply to a routine message.",
      "Summarize a short set of notes into a useful list.",
      "Explain a practical process with examples.",
      "Review a checklist for missing steps and unclear wording.",
      "Develop an organized study or project outline with milestones.",
      "Create a detailed, structured guide from a set of requirements and review it for gaps.",
    ],
  },
};
// Suggested task categories for every distinct model and response configuration.
const MODEL_USES: Record<ConsumerModelId, readonly (readonly string[])[]> = {
  "kova-xenon-6.2": [
    ["First checks", "Focused questions"],
    ["Hypotheses", "Event timelines"],
    ["Code review", "Failure paths"],
    ["Interface reviews", "Evidence comparison"],
    ["Controlled tests", "Regression plans"],
    ["Release reviews", "Cross-system debugging"],
  ],
  "kova-xenon-6.1": [
    ["Technical summaries", "Key takeaways", "Focused questions"],
    ["Project milestones", "Dependency mapping", "Structured explanations"],
    ["Debugging complex code", "Checking assumptions", "Multi-step analysis"],
    ["Architecture trade-offs", "Competing requirements", "Technical decisions"],
    ["Research planning", "Comparing alternatives", "Detailed risk review"],
    ["Multi-perspective analysis", "Complex project planning", "Comprehensive verification"],
  ],
  "kova-xenon-5": [
    ["Concise technical answers", "Problem summaries", "Quick clarifications"],
    ["Solution outlines", "Step-by-step planning", "Logical explanations"],
    ["Multi-step math", "Reasoned troubleshooting", "Checking calculations"],
    ["Evaluating solutions", "Requirement comparisons", "Decision criteria"],
    ["Specification reviews", "Identifying omissions", "Detailed reasoning"],
    ["Decision analysis", "Examining alternatives", "Verification checklists"],
  ],
  "kova-xenon-4.6": [
    ["Technical definitions", "Short summaries", "Focused explanations"],
    ["Requirements checklists", "Organizing constraints", "Problem decomposition"],
    ["Worked calculations", "Technical walkthroughs", "Solution checking"],
    ["Plan review", "Dependency analysis", "Evaluating constraints"],
    ["Implementation comparisons", "Documenting rationale", "Structured reviews"],
    ["Project plan audits", "Identifying assumptions", "Planning improvements"],
  ],
  "kova-neon-4.6": [
    ["Quick rewrites", "Short explanations", "Everyday questions"],
    ["Meeting summaries", "Action items", "Organizing information"],
    ["Interpreting tables", "Finding patterns", "Structured analysis"],
    ["Project alternatives", "Pros and cons", "Practical recommendations"],
    ["Report outlines", "Research questions", "Detailed organization"],
    ["Comprehensive briefs", "Requirements synthesis", "Review criteria"],
  ],
  "kova-neon-4.5": [
    ["Paragraph edits", "Clearer wording", "Concise responses"],
    ["Presentation outlines", "Summarizing notes", "Writing plans"],
    ["Comparing drafts", "Evaluating criteria", "Structured feedback"],
    ["Document consistency", "Identifying missing context", "Editing for clarity"],
    ["Long-form organization", "Combining notes", "Planning documents"],
    ["Editorial review", "Detailed revision plans", "Final review checklists"],
  ],
  "kova-argon-4.6": [
    ["Quick definitions", "Short messages", "Everyday Q&A"],
    ["Learning new concepts", "Worked examples", "Simple planning"],
    ["Step-by-step guides", "Checking instructions", "Practical explanations"],
    ["Everyday comparisons", "Pros and cons", "Choosing between options"],
    ["Task organization", "Detailed schedules", "Planning routines"],
    ["Complex everyday planning", "Handling constraints", "Reviewing proposed steps"],
  ],
  "kova-argon-4.5": [
    ["Routine messages", "Simple rewrites", "Quick questions"],
    ["Note summaries", "Useful lists", "Organizing information"],
    ["Practical processes", "Worked examples", "Clear instructions"],
    ["Checklist reviews", "Clarifying wording", "Finding missing steps"],
    ["Study outlines", "Project milestones", "Detailed task lists"],
    ["Structured guides", "Combining requirements", "Checking for gaps"],
  ],
};
const EFFORT_GUIDE = [
  {
    title: "Quick and direct",
    body: "Keep the response short and focused. Useful when the question is straightforward and speed matters.",
    uses: ["Short explanations", "Quick rewrites", "Simple questions"],
  },
  {
    title: "A considered answer",
    body: "Ask for a more careful, structured response, with useful context and a clear explanation.",
    uses: ["Worked examples", "Organized notes", "Everyday planning"],
  },
  {
    title: "Careful reasoning",
    body: "Request a deeper examination of the problem, including assumptions, steps and a check of the result.",
    uses: ["Multi-step problems", "Technical explanations", "Checking your work"],
  },
  {
    title: "Explore the alternatives",
    body: "Give the response more room to consider different approaches, compare trade-offs and address constraints.",
    uses: ["Complex comparisons", "Project decisions", "Reviewing requirements"],
  },
  {
    title: "More complete work",
    body: "Request a comprehensive, polished response that anticipates useful follow-through and checks important details.",
    uses: ["Detailed plans", "Document reviews", "Multi-part requests"],
  },
  {
    title: "The deepest configuration",
    body: "Use the highest available response effort for demanding questions that benefit from extensive analysis and verification.",
    uses: ["Complex analysis", "Long-form planning", "Thorough reviews"],
  },
];
const MODEL_ART: Record<
  ConsumerModelId,
  [string[], [number, number, number, number, number, number][]]
> = {
  "kova-xenon-6.2": [
    ["#0A4764", "#FFB58B", "#7ACED2"],
    [
      [20, 80, 68, 26, -35, 0],
      [84, 20, 56, 35, -28, 1],
      [75, 92, 49, 22, -38, 0],
      [13, 4, 40, 18, -36, 1],
    ],
  ],
  "kova-xenon-6.1": [
    ["#8D78C8", "#75A4D6", "#B7B5E7"],
    [
      [18, 55, 22, 96, -31, 0],
      [82, 16, 67, 26, 24, 1],
      [86, 89, 46, 47, -12, 0],
      [42, 30, 29, 43, 39, 1],
    ],
  ],
  "kova-xenon-5": [
    ["#DE7855", "#F0B37D", "#C45A63"],
    [
      [72, 25, 93, 22, 26, 0],
      [18, 84, 26, 81, -26, 1],
      [97, 90, 45, 51, 4, 0],
      [42, 7, 28, 27, -8, 1],
    ],
  ],
  "kova-xenon-4.6": [
    ["#53ACB5", "#85CEAD", "#699DD0"],
    [
      [85, 55, 21, 94, -38, 0],
      [9, 20, 70, 33, -12, 1],
      [24, 100, 74, 26, 19, 0],
      [45, 48, 25, 34, 32, 1],
    ],
  ],
  "kova-neon-4.6": [
    ["#B074B8", "#EDB1CA", "#CE7D9E"],
    [
      [37, 23, 95, 20, -20, 0],
      [16, 80, 39, 59, 31, 1],
      [93, 82, 24, 92, 25, 0],
      [75, -4, 36, 31, 0, 1],
    ],
  ],
  "kova-neon-4.5": [
    ["#D69C65", "#EED798", "#D6B773"],
    [
      [23, 17, 21, 88, 18, 0],
      [76, 77, 88, 24, -37, 1],
      [98, 8, 44, 33, 4, 0],
      [13, 84, 23, 35, -23, 1],
    ],
  ],
  "kova-argon-4.6": [
    ["#6596CB", "#97D1DF", "#7794D1"],
    [
      [56, 71, 99, 17, -34, 0],
      [13, 8, 37, 54, -16, 1],
      [98, 83, 23, 86, 29, 1],
      [42, 14, 30, 35, 8, 0],
    ],
  ],
  "kova-argon-4.5": [
    ["#6EAF8B", "#D0D993", "#A6C985"],
    [
      [78, 16, 28, 94, 47, 0],
      [13, 66, 83, 23, 25, 1],
      [83, 89, 57, 38, -10, 0],
      [12, 4, 29, 42, 23, 1],
      [48, 45, 17, 22, 0, 1],
    ],
  ],
};
const MODEL_BACKGROUNDS = new Map(
  Object.entries(MODEL_ART).map(([id, [colors, fields]], index) => {
    const gradients = fields.map((field, i) => {
      const color = colors[field[5]];
      const core = [25, 37, 31, 22, 35][(index + i) % 5];
      const edge = [62, 67, 65, 59][(index + i) % 4];
      return `<radialGradient id="g${i}"><stop stop-color="${color}" offset="0"/><stop stop-color="${color}" offset="${core}%"/><stop stop-color="${color}" stop-opacity=".82" offset="${edge}%"/><stop stop-color="${color}" stop-opacity=".34" offset="85%"/><stop stop-color="${color}" stop-opacity="0" offset="100%"/></radialGradient>`;
    });
    const ellipses = fields
      .map(
        ([x, y, rx, ry, angle], i) =>
          `<ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" transform="translate(${x} ${y}) rotate(${angle})" fill="url(#g${i})"/>`,
      )
      .reverse();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs>${gradients.join("")}</defs><path fill="${colors[2]}" d="M0 0H100V100H0Z"/>${ellipses.join("")}</svg>`;
    return [id, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`] as const;
  }),
);

function ModelArtwork({ model, reader = false }: { model: ConsumerModel; reader?: boolean }) {
  return (
    <div
      className={`models-card-art${reader ? " models-reader-art" : ""}`}
      data-model-art={model.id}
      aria-hidden="true"
      style={{ backgroundImage: MODEL_BACKGROUNDS.get(model.id) }}
    >
      <span className="models-art-label">{model.label.replace(/^Kova /, "")}</span>
    </div>
  );
}
function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={back ? { transform: "rotate(180deg)" } : undefined}
    >
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  );
}
function modelFromHash() {
  if (typeof window === "undefined") return null;
  return CONSUMER_MODELS.find((model) => `#${model.id}` === window.location.hash) ?? null;
}
function PlanNames({ model, effort }: { model: ConsumerModel; effort: number }) {
  const names = (["free", "plus", "pro"] as const)
    .filter(
      (tier) =>
        model.tiers.includes(tier) &&
        CAPABILITY_REGISTRY.modesByTier[tier].some((mode) => mode.id === CONFIGURATIONS[effort].id),
    )
    .map((tier) => CAPABILITY_REGISTRY.plans[tier].name);
  return <span>{names.join(", ")}</span>;
}
function EffortSlider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const id = useId();
  const thumbRail = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointerId: number;
    bounds: DOMRect;
    startX: number;
    moved: boolean;
  } | null>(null);
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const last = CONFIGURATIONS.length - 1;
  function positionFor(event: PointerEvent<HTMLInputElement>, bounds: DOMRect) {
    return Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
  }
  function slide(event: PointerEvent<HTMLInputElement>) {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) return;
    if (!active.moved && Math.abs(event.clientX - active.startX) < 4) return;
    active.moved = true;
    const position = positionFor(event, active.bounds);
    setDragPosition(position);
    onChange(Math.round(position * last));
  }
  function finish() {
    drag.current = null;
    setDragPosition(null);
  }
  function release(event: PointerEvent<HTMLInputElement>) {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) return;
    onChange(Math.round(positionFor(event, active.bounds) * last));
    finish();
  }
  return (
    <div className="kova-effort-picker kova-consumer-effort models-effort-picker">
      <div className="models-effort-caption">
        <label htmlFor={id}>Response effort</label>
        <strong className="kova-consumer-effort-value" data-selected-effort>
          {CONFIGURATIONS[value].label}
        </strong>
      </div>
      <div
        className="kova-effort-control"
        data-dragging={dragPosition !== null}
        style={{ "--effort-position": `${(dragPosition ?? value / last) * 100}%` } as CSSProperties}
      >
        <div className="kova-effort-track" aria-hidden="true">
          <div className="kova-effort-fill" />
        </div>
        <div ref={thumbRail} className="kova-effort-stops" aria-hidden="true">
          {CONFIGURATIONS.map((mode, index) => (
            <span key={mode.id} data-slot="effort-tick" data-filled={index <= value} />
          ))}
          <span className="kova-consumer-effort-thumb" data-slot="effort-thumb" />
        </div>
        <input
          id={id}
          type="range"
          className="kova-effort-range"
          min={0}
          max={last}
          step={1}
          value={value}
          aria-valuetext={CONFIGURATIONS[value].label}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || !thumbRail.current) return;
            const bounds = thumbRail.current.getBoundingClientRect();
            if (!bounds.width) return;
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              pointerId: event.pointerId,
              bounds,
              startX: event.clientX,
              moved: false,
            };
          }}
          onPointerMove={slide}
          onPointerUp={release}
          onLostPointerCapture={finish}
          onPointerCancel={finish}
        />
      </div>
      <div className="models-effort-labels" aria-label="Effort levels">
        {CONFIGURATIONS.map((mode, index) => (
          <button
            type="button"
            key={mode.id}
            aria-pressed={index === value}
            onClick={() => onChange(index)}
          >
            {mode.label}
          </button>
        ))}
      </div>
    </div>
  );
}
const STORIES: Record<
  ConsumerModelId,
  {
    title: string;
    unit: string;
    series: string[];
    rows: [string, number, number][];
    note: string;
    question: string;
  }
> = {
  "kova-xenon-6.2": {
    title: "Where did 20 purchases go?",
    unit: "Orders",
    series: ["Settled", "Recorded"],
    rows: [
      ["Tuesday", 80, 80],
      ["Wednesday", 80, 60],
    ],
    note: "Recorded purchases fell 25% while settled orders held steady. Compare order IDs before treating the gap as lost revenue.",
    question: "Which mobile orders appear in only one list?",
  },
  "kova-xenon-6.1": {
    title: "Which release fits the maintenance window?",
    unit: "Minutes",
    series: ["Deploy", "Rollback"],
    rows: [
      ["Full release", 28, 22],
      ["Two stages", 19, 14],
      ["Canary", 12, 8],
    ],
    note: "The window closes after 35 minutes. The full release fits only if everything goes right. A staged deploy leaves two minutes after a rollback.",
    question: "What would you choose if verification takes five more minutes?",
  },
  "kova-xenon-5": {
    title: "When averages hide the problem",
    unit: "Milliseconds",
    series: ["Median", "95th percentile"],
    rows: [
      ["Before", 180, 620],
      ["After", 140, 890],
    ],
    note: "The typical request got faster, but the slowest users wait longer. Separate cached requests from first visits before calling the change a win.",
    question: "Which requests explain the extra 270 milliseconds at the 95th percentile?",
  },
  "kova-xenon-4.6": {
    title: "Find the bottleneck in a print run",
    unit: "Copies per hour",
    series: ["Required", "Capacity"],
    rows: [
      ["Print", 90, 120],
      ["Fold", 90, 70],
      ["Pack", 90, 100],
    ],
    note: "The printer has room to spare. Folding limits the entire line to 70 copies an hour, 20 short of the target.",
    question: "How many extra folding hours would cover a four-hour run?",
  },
  "kova-neon-4.6": {
    title: "Turn a survey into a decision",
    unit: "Votes",
    series: ["Students", "Staff"],
    rows: [
      ["Earlier start", 12, 18],
      ["Later finish", 24, 6],
      ["No change", 4, 6],
    ],
    note: "The first two options tie at 30 votes each. Separating the groups reveals why the next meeting needs to address scheduling constraints.",
    question: "Draft a follow-up question that gives both groups a voice.",
  },
  "kova-neon-4.5": {
    title: "Give the strongest section room",
    unit: "Words",
    series: ["Draft", "Revision"],
    rows: [
      ["Opening", 240, 90],
      ["Evidence", 280, 360],
      ["Conclusion", 160, 110],
    ],
    note: "Cutting 150 words from the introduction makes room for 80 more words of evidence. The revised piece still comes in 120 words shorter.",
    question: "Which claims deserve the extra space, and what can be cut?",
  },
  "kova-argon-4.6": {
    title: "Make a study plan that fits",
    unit: "Minutes",
    series: ["Original", "Revised"],
    rows: [
      ["Reading", 30, 20],
      ["Practice", 30, 30],
      ["Review", 20, 10],
    ],
    note: "There’s one hour before practice. Trimming reading and review frees up 20 minutes while protecting the full problem set.",
    question: "Which two topics should I review in the final ten minutes?",
  },
  "kova-argon-4.5": {
    title: "Scale a recipe for six",
    unit: "Grams",
    series: ["Four servings", "Six servings"],
    rows: [
      ["Flour", 200, 300],
      ["Milk", 160, 240],
      ["Butter", 40, 60],
    ],
    note: "Six servings take one and a half times the ingredients for four. Weigh the butter first if you’re close to running out.",
    question: "How many portions can I make with 50 grams of butter?",
  },
};
function Foundation({ id }: { id: ConsumerModelId }) {
  const model = HOSTED_MODEL_MAP[id];
  const name = model
    .split("-")
    .map((part, i) => (i === 0 ? "GPT" : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ")
    .replace("GPT ", "GPT-");
  return (
    <p className="model-source">
      Powered by OpenAI’s <strong>{name}</strong> <code>{model}</code>
    </p>
  );
}
function StoryFigure({ id }: { id: ConsumerModelId }) {
  const story = STORIES[id];
  const [series, setSeries] = useState(-1);
  const max = Math.max(...story.rows.flatMap(([, a, b]) => [a, b]));
  return (
    <figure className="story-figure">
      <figcaption>
        <span>Illustrative example · {story.unit}</span>
        <h3>{story.title}</h3>
      </figcaption>
      <div role="group" aria-label="Chart series" className="story-legend">
        {["Both", ...story.series].map((label, i) => (
          <button
            key={label}
            type="button"
            aria-pressed={series === i - 1}
            onClick={() => setSeries(i - 1)}
          >
            {i > 0 && <i data-series={i - 1} />}
            {label}
          </button>
        ))}
      </div>
      {story.rows.map(([label, a, b]) => (
        <div className="story-row" key={label}>
          <strong>{label}</strong>
          <div>
            {[a, b].map((n, i) =>
              series === -1 || series === i ? (
                <div className="story-bar" key={i}>
                  <i data-series={i} style={{ width: (n / max) * 100 + "%" }} />
                  <span className="story-hidden">{story.series[i]} </span>
                  {n}
                </div>
              ) : null,
            )}
          </div>
        </div>
      ))}
      <p>{story.note}</p>
      <small>
        Example data only. These figures illustrate the task and do not measure model performance.
      </small>
    </figure>
  );
}

export function ModelsPage() {
  const [selected, setSelected] = useState<ConsumerModel | null>(null);
  const [effort, setEffort] = useState(0);
  const focusHeading = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const sync = () => {
      setSelected(modelFromHash());
      setEffort(0);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false;
      window.scrollTo({ top: 0, behavior: "instant" });
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [selected]);
  function navigate(model: ConsumerModel | null) {
    focusHeading.current = true;
    setSelected(model);
    setEffort(0);
    const hash = model ? `#${model.id}` : "";
    if (window.location.hash !== hash)
      window.history.pushState(window.history.state, "", hash || "#");
  }
  function follow(event: MouseEvent<HTMLAnchorElement>, model: ConsumerModel | null) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(model);
  }
  const article = selected ? ARTICLES[selected.id] : null;
  const guide = EFFORT_GUIDE[effort];
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="models-public">
        <nav className="models-crumb" aria-label="Breadcrumb">
          <Link to="/">KovaGPT</Link>
          <span aria-hidden="true">/</span>
          {selected ? (
            <>
              <a href="/modes" onClick={(event) => follow(event, null)}>
                Models
              </a>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{selected.label.replace(/^Kova /, "")}</span>
            </>
          ) : (
            <span aria-current="page">Models</span>
          )}
        </nav>
        {!selected || !article ? (
          <>
            <header className="models-hero">
              <h1 ref={headingRef} tabIndex={-1}>
                Models
              </h1>
              <p>
                Eight models. <strong>Choose how you think.</strong>
              </p>
              <div className="models-intro">
                Explore each model and discover what it can do at different response effort levels.
              </div>
            </header>
            {FAMILIES.map((family) => (
              <section
                key={family.name}
                className="models-family"
                aria-label={`${family.name} models`}
              >
                <div className="models-family-heading">
                  <h2>{family.name}</h2>
                  <p>{family.summary}</p>
                </div>
                <div className="models-grid">
                  {CONSUMER_MODELS.filter((model) => model.role === family.role).map((model) => (
                    <article key={model.id} className="models-card">
                      <a
                        href={`#${model.id}`}
                        data-model-article={model.id}
                        onClick={(event) => follow(event, model)}
                        aria-label={`Read article: ${model.label} — ${ARTICLES[model.id]?.title ?? model.description}`}
                      >
                        <ModelArtwork model={model} />
                        <div className="models-card-copy">
                          <span className="models-card-model">{model.label}</span>
                          <h3>{ARTICLES[model.id]?.title ?? model.description}</h3>
                          <p>{ARTICLES[model.id]?.summary ?? model.description}</p>
                          <div className="models-card-bottom">
                            <span>Read article</span>
                            <Arrow />
                          </div>
                        </div>
                      </a>
                    </article>
                  ))}
                </div>
              </section>
            ))}
            <PublicTryKova />
            <p className="models-footnote">
              Model selection and response effort are separate. Plan access and service availability
              apply.{" "}
              <Link to="/pricing">
                Compare plans <Arrow />
              </Link>
            </p>
          </>
        ) : (
          <article
            key={selected.id}
            className="models-reader"
            data-active-model={selected.id}
            style={{ "--story-color": MODEL_ART[selected.id][0][0] } as CSSProperties}
          >
            <div aria-hidden="true" className="story-progress" />
            <a href="/modes" className="models-back" onClick={(event) => follow(event, null)}>
              <Arrow back /> All models
            </a>
            <header className="models-reader-head">
              <div>
                <p className="models-eyebrow">KovaGPT · Models</p>
                <h1 ref={headingRef} tabIndex={-1}>
                  {selected.label}
                </h1>
                <Foundation id={selected.id} />
                <p className="models-reader-summary">{article.summary}</p>
                <button
                  className="models-jump"
                  type="button"
                  onClick={() => {
                    const el = document.getElementById("model-config");
                    el?.focus({ preventScroll: true });
                    el?.scrollIntoView({
                      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                        ? "instant"
                        : "smooth",
                    });
                  }}
                >
                  Try {selected.label.replace(/^Kova /, "")} ↓
                </button>
              </div>
              <ModelArtwork model={selected} reader />
            </header>
            <div className="models-story">
              <h2>{article.title}</h2>
              <p>{article.intro}</p>
              <StoryFigure id={selected.id} />
              <blockquote>{STORIES[selected.id].question}</blockquote>
              {selected.id === "kova-xenon-6.2" ? (
                <>
                  <h2>Start with the orders</h2>
                  <p>
                    Imagine the dashboard shows 80 purchases on Tuesday and 60 on Wednesday. The
                    payment processor shows 80 settled orders on both days. Before changing the
                    checkout, ask Xenon to match the two lists by order ID and set aside refunds,
                    retries and test transactions.
                  </p>
                  <p>
                    If all 20 missing events came from phones, you have a smaller question to
                    investigate. What happens between a successful payment and the confirmation
                    screen on mobile?
                  </p>
                  <h2>Trace one purchase</h2>
                  <p>
                    Give Xenon the checkout code and a redacted event log. Ask it to follow one
                    order through the redirect. A tracking call that runs only after the
                    confirmation page loads could miss a customer who closes the tab early.
                  </p>
                  <blockquote>
                    Write a test that closes the tab immediately after payment. Then repeat it with
                    a refresh. In both cases, count the order exactly once.
                  </blockquote>
                  <h2>What would change the conclusion?</h2>
                  <p>
                    If the processor also shows fewer orders, fixing analytics alone won’t explain
                    the drop. Ask Xenon to list the observations that would rule out each
                    explanation and mark any test it hasn’t run. That gives the next person
                    reviewing the release a concrete place to start.
                  </p>
                </>
              ) : (
                <>
                  <h2>Working with {selected.label.replace(/^Kova /, "")}</h2>
                  <p>Start with a focused question. Here’s an example at Lite effort.</p>
                  <blockquote>{article.examples[0]}</blockquote>
                  <p>
                    For a more involved task, give the model the relevant material and describe the
                    decision you need to make. Here’s an example at Max effort.
                  </p>
                  <blockquote>{article.examples[4]}</blockquote>
                </>
              )}
              <h2>Plan access</h2>
              <div className="story-plans" aria-label="Effort levels included by plan" role="group">
                {(["free", "plus", "pro"] as const).map((tier) => {
                  const count = selected.tiers.includes(tier)
                    ? CAPABILITY_REGISTRY.modesByTier[tier].length
                    : 0;
                  return (
                    <div key={tier}>
                      <strong>{CAPABILITY_REGISTRY.plans[tier].name}</strong>
                      <span aria-hidden="true">
                        {CONFIGURATIONS.map((mode, i) => (
                          <i key={mode.id} data-on={i < count} />
                        ))}
                      </span>
                      <b>
                        {count} / {CONFIGURATIONS.length}
                      </b>
                    </div>
                  );
                })}
              </div>
              <p>
                {selected.id === "kova-argon-4.6" ? "Free includes Lite and Medium. " : ""}Plus
                includes Lite through Max. Pro also includes Ultra.
              </p>
            </div>
            <section
              id="model-config"
              tabIndex={-1}
              className="models-config-panel"
              aria-label="Explore response configurations"
            >
              <div className="models-config-header">
                <h2>Choose a configuration</h2>
                <p>Change the effort, not the model.</p>
              </div>
              <EffortSlider value={effort} onChange={setEffort} />
              <div
                className="models-config-content"
                aria-live="polite"
                data-configuration={CONFIGURATIONS[effort].label}
              >
                <div className="models-config-description">
                  <div className="models-selection">
                    <span>{selected.label}</span>
                    <strong>{CONFIGURATIONS[effort].label}</strong>
                  </div>
                  <h3>{guide.title}</h3>
                  <p>{guide.body}</p>
                  <div className="models-plan">
                    Available on <PlanNames model={selected} effort={effort} />
                  </div>
                </div>
                <div className="models-use-case">
                  <h3>Good for</h3>
                  <ul>
                    {(MODEL_USES[selected.id]?.[effort] ?? guide.uses).map((use) => (
                      <li key={use}>{use}</li>
                    ))}
                  </ul>
                  <div className="models-example">
                    <span>Try asking</span>
                    <p>{article.examples[effort]}</p>
                  </div>
                </div>
              </div>
            </section>
            <PublicTryKova
              key={selected.id}
              model={selected}
              configuration={CONFIGURATIONS[effort]}
              example={article.examples[effort]}
            />
            <section className="models-reader-next">
              <h2>Explore other models</h2>
              <div>
                {CONSUMER_MODELS.filter((model) => model.id !== selected.id).map((model) => (
                  <a
                    key={model.id}
                    href={`#${model.id}`}
                    data-model-article={model.id}
                    onClick={(event) => follow(event, model)}
                  >
                    {model.label}
                    <Arrow />
                  </a>
                ))}
              </div>
            </section>
            <p className="models-footnote">
              This article describes suggested uses, not benchmark results. All six effort levels
              are shown for exploration; actual access depends on your plan and service
              availability.{" "}
              <Link to="/pricing">
                Compare plans <Arrow />
              </Link>
            </p>
          </article>
        )}
      </main>
    </PublicShell>
  );
}
