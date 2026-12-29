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
import { KovaConfiguration, ModelEvidence } from "./KovaConfiguration";
import { SceneArt } from "./ModelScenes";
import { shots } from "./Photographs";
import { StoryFigure } from "./CinemaCharts";
import { StoryRail, StorySignature, StorySequence, StoryResult, StoryClose } from "./ModelStory";
import "./models-page.css";
import "./model-films.css";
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
    title: "Twenty packets vanish between orbit and Earth.",
    summary: "Find the missing signal.",
    intro:
      "Xenon 6.2 is the KovaGPT model to try when the code and the evidence tell different stories. Give it a pair of logs and a question with a testable answer. Where, exactly, did these records disappear?",
    examples: [
      "How many packets are missing if we sent 80 and archived 60?",
      "List three places a received packet can disappear before storage.",
      "Write a function that compares sent and archived IDs and reports duplicates separately.",
      "Compare these three redacted logs. Mark the first stage where each missing ID drops out.",
      "Design a replay that could disprove the theory that the new decoder lost 20 packets.",
      "Audit these decoder changes against both passes. Propose the smallest fix, a regression test and a list of assumptions the logs cannot resolve.",
    ],
  },
  "kova-xenon-6.1": {
    title: "The station goes offline in 35 minutes.",
    summary: "Know when to turn back.",
    intro:
      "A research team has one short connection to update the software on a glacier weather station. Use Xenon 6.1 to work backward from the last second of that window. The team needs time to check the readings and restore the old version if the new one fails.",
    examples: [
      "How much of a 35-minute connection is left after a 28-minute update?",
      "Which of these plans leaves time to restore the previous version?",
      "Schedule a 12-minute update, a five-minute check and an eight-minute rollback in a 35-minute window.",
      "Work backward from the cutoff. Where does each proposed schedule first become impossible?",
      "Compare a full update, a staged release and a single sensor trial. Give each a stop condition.",
      "Write a field checklist for this station. Include verification readings, recovery time, who makes the call and what to defer if the link drops.",
    ],
  },
  "kova-xenon-5": {
    title: "The dashboard got faster. The pit crew disagrees.",
    summary: "Speed has a blind spot.",
    intro:
      "The race team just shipped a new telemetry dashboard. On a typical refresh, it beats the old build. At the exact moment the engineers need it, it sometimes hangs. Ask Xenon 5 to look beyond the middle of the timing data.",
    examples: [
      "What does p95 mean in a timing report?",
      "Summarize the change from a 180 ms median to 140 ms and a 620 ms p95 to 890 ms.",
      "Check the percentage changes in both percentiles and explain why they move in opposite directions.",
      "Design a test that distinguishes first-load delays from a slowdown on every refresh.",
      "Given these traces, group by route and cache status and identify the comparisons with too little data.",
      "Plan a controlled replay of one race lap. Include traffic shape, instrumentation, a release decision and a way to check for bias.",
    ],
  },
  "kova-xenon-4.6": {
    title: "Three stations. Four hours. 360 parts.",
    summary: "Find what holds the line.",
    intro:
      "Xenon 4.6 can help check a production promise by following one part through the whole factory. The first robot finishes a housing every thirty seconds. A customer only counts the ones that leave in a box.",
    examples: [
      "What hourly rate produces 360 housings in four hours?",
      "Identify the limiting station at 120, 70 and 100 parts an hour.",
      "Calculate the number of unfinished assemblies at four hours, assuming a steady flow.",
      "Estimate the effect of moving an operator from packing to fitting. List what we have to measure.",
      "Compare adding a fixture with extending the shift. Show the assumptions behind both options.",
      "Model the factory from a cold start. Include the first part, batch transfers, downtime and a short test before committing to the order.",
    ],
  },
  "kova-neon-4.6": {
    title: "The encore is tied.",
    summary: "Hear both sides of the room.",
    intro:
      "The last song fades. Half the people with a preference want one more electric track. The other half want the singer alone with a guitar. Use Neon 4.6 to turn a split vote into a better question for the next show.",
    examples: [
      "Summarize this 30, 30, 10 vote without losing the third option.",
      "Write a neutral follow-up question for a concert audience.",
      "Compare 24 of 40 audience members with 18 of 30 musicians. Which group has the stronger preference?",
      "Turn these survey results into a rehearsal brief. Separate what respondents said from our guesses.",
      "Design a listening session that gives people who preferred no encore equal time.",
      "Build a plan to compare two arrangements. Include counterbalanced listening order, neutral prompts and a decision rule agreed before rehearsal.",
    ],
  },
  "kova-neon-4.5": {
    title: "Let the whale enter first.",
    summary: "The art of leaving space.",
    intro:
      "A director has a beautiful first shot and 680 words of narration. The cut allows 560. Neon 4.5 can help an editor decide where the image can carry the story and where a viewer needs the evidence spoken aloud.",
    examples: [
      "Trim this line to a single observation.",
      "Draft an opening that lets the first surfacing happen in silence.",
      "Make a 560-word budget for an opening, an observation and an ending.",
      "Mark every inference this narration makes about the two whales. Which need field notes?",
      "Compare these two cuts for precision, pacing and space for natural sound.",
      "Review this voiceover against the timecoded dive log. Return a 560-word edit, a factual checklist and the shots that should play without narration.",
    ],
  },
  "kova-argon-4.6": {
    title: "Practice starts in an hour.",
    summary: "Make the hour count.",
    intro:
      "The bus to the track leaves in sixty minutes. There’s a chapter to read and a problem set due tomorrow. Ask Argon 4.6 to turn a list of good intentions into a study session that actually ends on time.",
    examples: [
      "How many minutes over budget is a 30, 30, 20 plan for one hour?",
      "Fit reading, problem solving and review into one hour.",
      "Give me a minute-by-minute plan that keeps 30 minutes for practice.",
      "Pick the two problems I should retry from this error log and explain why.",
      "Build a one-hour plan with a fallback if the reading takes five extra minutes.",
      "Use this chapter outline and problem set to plan the next hour. Protect practice time, identify what to defer and give me a ten-minute self-check.",
    ],
  },
  "kova-argon-4.5": {
    title: "A blood orange cake for six.",
    summary: "Two more for dessert.",
    intro:
      "Two friends just joined the table. You have a recipe for four and a piece of butter on the scale. Ask Argon 4.5 to check the ingredients before you start measuring.",
    examples: [
      "What do I multiply a recipe for four by to serve six?",
      "Scale 200 g flour, 160 g juice and 40 g butter from four portions to six.",
      "How many full portions can I make with 50 g of butter?",
      "Give me a table for four, five and six portions, and flag any amount over my supplies.",
      "Compare making five portions for six people with buying more butter. How much smaller is each serving?",
      "Scale this full cake recipe to the butter I have. Show exact weights, note ingredients that need special handling and list which pan or timing details I should check.",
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
function ModelArtwork({ model }: { model: ConsumerModel }) {
  return (
    <div
      className="models-card-art"
      data-model-art={model.id}
      aria-hidden="true"
      style={{ "--model-photo": `url("${shots[model.id][0]}")` } as CSSProperties}
    >
      <span className="models-art-label">{model.label.replace(/^Kova /, "")}</span>
    </div>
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
    title: "Where does the signal stop?",
    unit: "Packets",
    series: ["Sent", "Archived"],
    rows: [
      ["Pass 01", 80, 80],
      ["Pass 02", 80, 60],
    ],
    note: "The archive has 25% fewer packets on the second pass. Transmission counts alone can’t tell us where they were lost.",
    question: "What would clear the radio link?",
  },
  "kova-xenon-6.1": {
    title: "The cost of going back",
    unit: "Minutes",
    series: ["Install", "Restore"],
    rows: [
      ["Full", 28, 22],
      ["Staged", 19, 14],
      ["One sensor", 12, 8],
    ],
    note: "Add five minutes of observation to each pair. The plans need 55, 38 and 25 minutes respectively.",
    question: "When does the team stop?",
  },
  "kova-xenon-5": {
    title: "Two speeds, one release",
    unit: "Milliseconds",
    series: ["Median", "95th percentile"],
    rows: [
      ["Old build", 180, 620],
      ["New build", 140, 890],
    ],
    note: "The median improved by 22% while the 95th percentile rose by roughly 44%. These numbers describe the fictional dashboard, not KovaGPT response times.",
    question: "Which requests cost 270 milliseconds?",
  },
  "kova-xenon-4.6": {
    title: "Capacity at every station",
    unit: "Parts per hour",
    series: ["Target", "Capacity"],
    rows: [
      ["Cut", 90, 120],
      ["Fit", 90, 70],
      ["Pack", 90, 100],
    ],
    note: "Fitting falls 20 parts per hour short of the target. At steady output, 80 units will still need bearings when the truck arrives.",
    question: "Can a second operator close the gap?",
  },
  "kova-neon-4.6": {
    title: "One vote, two audiences",
    unit: "Votes",
    series: ["Audience", "Musicians"],
    rows: [
      ["Electric", 12, 18],
      ["Acoustic", 24, 6],
      ["No encore", 4, 6],
    ],
    note: "Each group has a clear favorite. Equal totals hide that difference. Ten people would leave the show exactly as it is.",
    question: "What should the band ask next?",
  },
  "kova-neon-4.5": {
    title: "The shape of the edit",
    unit: "Words",
    series: ["Draft", "Revision"],
    rows: [
      ["Opening", 240, 90],
      ["Evidence", 280, 360],
      ["Ending", 160, 110],
    ],
    note: "The opening and ending lose 200 words between them. Eighty go back into the observation, leaving a net cut of 120.",
    question: "Which line earns its place?",
  },
  "kova-argon-4.6": {
    title: "Where the minutes went",
    unit: "Minutes",
    series: ["Original", "Revised"],
    rows: [
      ["Read", 30, 20],
      ["Solve", 30, 30],
      ["Review", 20, 10],
    ],
    note: "Reading and review each give up ten minutes. The problem set still gets the full half hour.",
    question: "What gets the last ten minutes?",
  },
  "kova-argon-4.5": {
    title: "From four servings to six",
    unit: "Grams",
    series: ["Four servings", "Six servings"],
    rows: [
      ["Flour", 200, 300],
      ["Juice", 160, 240],
      ["Butter", 40, 60],
    ],
    note: "A six-serving batch needs ten grams more butter than you have. The comparison covers three ingredients from an example recipe.",
    question: "How big is everyone’s slice?",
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
      <main
        id="main-content"
        tabIndex={-1}
        className="models-public"
        data-reader={Boolean(selected)}
      >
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
                Eight models. <strong>Choose how much to check.</strong>
              </p>
              <div className="models-intro">
                Each uses an OpenAI foundation. KovaGPT lets you choose a quick reply or add checks
                for missed constraints, calculation errors and gaps in the answer.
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
              apply. <Link to="/pricing">Compare plans</Link>
            </p>
          </>
        ) : (
          <article key={selected.id} className="models-reader" data-active-model={selected.id}>
            <StoryRail id={selected.id}>
              <a href="/modes" className="models-back" onClick={(event) => follow(event, null)}>
                All models
              </a>
            </StoryRail>
            <header className="models-reader-head" data-film-chapter="">
              <SceneArt id={selected.id} shot={0} />
              <div className="film-title">
                <p className="film-kicker">
                  KovaGPT &nbsp; / &nbsp;{" "}
                  {selected.role === "PREMIUM_REASONING"
                    ? "Reasoning"
                    : selected.role === "ADVANCED_REASONING"
                      ? "Analysis"
                      : "Everyday"}
                </p>
                <h1 ref={headingRef} tabIndex={-1}>
                  <span className="story-hidden">Kova </span>
                  {selected.label
                    .replace(/^Kova /, "")
                    .split(" ")
                    .map((part, i) => (
                      <span key={i} className={i ? "version" : "family"}>
                        {i ? " " : ""}
                        {part}
                      </span>
                    ))}
                </h1>
                <p className="models-reader-summary">{article.summary}</p>
                <Foundation id={selected.id} />
                <div className="film-actions">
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
                    Try {selected.label.replace(/^Kova /, "")}
                  </button>
                  <button
                    className="film-config-link"
                    type="button"
                    onClick={() => {
                      const panel = document.getElementById("kova-setup");
                      panel?.focus({ preventScroll: true });
                      panel?.scrollIntoView({
                        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                          ? "instant"
                          : "smooth",
                      });
                    }}
                  >
                    What Kova adds
                  </button>
                </div>
              </div>
            </header>
            <ModelEvidence model={selected} />
            <StorySequence id={selected.id} title={article.title} intro={article.intro} />
            <StoryResult id={selected.id} question={STORIES[selected.id].question}>
              <StoryFigure id={selected.id} story={STORIES[selected.id]} />
            </StoryResult>
            <section className="film-workshop" data-film-chapter="">
              <KovaConfiguration model={selected} effort={effort} onChange={setEffort} />
              <div className="film-access" data-reveal="">
                <div>
                  <p className="film-kicker">{selected.label}</p>
                  <h2>Plan access</h2>
                </div>
                <div>
                  <div
                    className="story-plans"
                    aria-label="Effort levels included by plan"
                    role="group"
                  >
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
              </div>
              <section
                id="model-config"
                tabIndex={-1}
                className="models-config-panel"
                aria-label="Explore response configurations"
              >
                <div className="models-config-header">
                  <StorySignature id={selected.id} effort={effort} />
                  <h2>Choose response effort</h2>
                  <p>
                    Pick a level to change the example. Use the plus button below to put it in the
                    message box.
                  </p>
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
            </section>
            <StoryClose id={selected.id}>
              <section className="models-reader-next">
                <h2>More from KovaGPT</h2>
                <div>
                  {CONSUMER_MODELS.filter((model) => model.id !== selected.id).map((model) => (
                    <a
                      key={model.id}
                      href={`#${model.id}`}
                      data-model-article={model.id}
                      onClick={(event) => follow(event, model)}
                    >
                      <img alt="" loading="lazy" src={shots[model.id][0]} />{" "}
                      <span>{model.label}</span>
                    </a>
                  ))}
                </div>
              </section>
              <p className="models-footnote">
                The scenario and figures are illustrative. Images were generated for this article.
                All six effort levels are shown for exploration. Access depends on your plan and
                service availability. <Link to="/pricing">Compare plans</Link>
              </p>
            </StoryClose>
          </article>
        )}
      </main>
    </PublicShell>
  );
}
