import type { ConsumerModel } from "@/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import "./model-evidence.css";

const sol = "introducing-gpt-6-1-sol";
const terra = "introducing-gpt-6-1-terra";
const family = "introducing-gpt-6-sol-and-luna";
const earlier = "gpt-5-6";

type Result = [label: string, percent: number, context: string];
type Evidence = {
  title: string;
  example: string;
  source: string;
  scores: [Result, Result];
};

// Key the citations to the foundation so a routing change cannot silently relabel a score.
const evidence: Record<string, Evidence> = {
  "gpt-6.3-astra": {
    title: "Where did the packets go?",
    example:
      "Counting missing packets takes one subtraction. Finding the bug means checking duplicates, gaps and the order of events. Use Lite for the count and Ultra to review a proposed fix.",
    source: "introducing-gpt-6-3-astra",
    scores: [
      ["Terminal-Bench 4.1", 67.3, "Coding in a terminal"],
      ["Vals Code Migration v1.1", 89.6, "Migrating code between systems"],
    ],
  },
  "gpt-6-astra": {
    title: "A rollback needs a deadline.",
    example:
      "Ask Lite for the minutes left in a maintenance window. Switch to High for a second pass over the plan, including whether there’s time to undo a failed installation.",
    source: sol,
    scores: [
      ["Terminal-Bench Science 0.1", 68.1, "Scientific workflows at maximum effort"],
      ["Undisclosed search failures", 1.5, "Stress test at maximum effort. Lower is better."],
    ],
  },
  "gpt-6.1-sol": {
    title: "Check the slowest requests, too.",
    example:
      "Lite can summarize a release report. For a launch decision, ask Max to check the averages against the slowest requests and flag missing evidence before recommending a rollout.",
    source: sol,
    scores: [
      ["Answers with a factual error", 7.7, "Difficult prompts at low effort. Lower is better."],
      ["Undisclosed search failures", 2.1, "Stress test at maximum effort. Lower is better."],
    ],
  },
  "gpt-6-sol": {
    title: "Find the step that sets the pace.",
    example:
      "Lite can total a shift’s output. High adds a review that can catch a common planning mistake, using the fastest station’s rate for the whole line.",
    source: family,
    scores: [
      ["DeepSWE v1.1", 68.8, "Software engineering at maximum effort"],
      ["AutomationBench 1.0.6", 33.2, "Business workflows at extra high effort"],
    ],
  },
  "gpt-6.1-terra": {
    title: "Whose vote changed the result?",
    example:
      "Lite can tally a poll. Use Extra High to check the arithmetic and look for a group whose preferences disappear when the results are combined.",
    source: terra,
    scores: [
      ["Terminal-Bench 4.0", 50.3, "Command-line tasks at maximum effort"],
      [
        "Factual error rate",
        4.3,
        "OpenAI’s internal stress test at maximum effort. Lower is better.",
      ],
    ],
  },
  "gpt-5.6-terra": {
    title: "Cut the length. Keep the evidence.",
    example:
      "Use Lite for a shorter line. When the wording matters, ask High to check the revision against the source and flag claims the footage can’t support.",
    source: earlier,
    scores: [
      ["Agents’ Last Exam", 50.4, "Professional workflows"],
      ["SWE-Bench Pro", 63.4, "Resolving software issues"],
    ],
  },
  "gpt-6-luna": {
    title: "Make the study plan fit.",
    example:
      "Lite can divide an hour into study blocks. If a deadline moves, ask High to check that the revised plan still includes practice, breaks and review.",
    source: family,
    scores: [
      ["DeepSWE v1.1", 66.6, "Software engineering at maximum effort"],
      ["AutomationBench cost reduction", 58, "Per task versus GPT-5.6 Luna at high effort"],
    ],
  },
  "gpt-5.6-luna": {
    title: "Scale the recipe before you shop.",
    example:
      "Use Lite to convert a single measurement. Ask High to check every ingredient against the pantry before you double the batch.",
    source: earlier,
    scores: [
      ["Agents’ Last Exam", 50.3, "Professional workflows"],
      ["SWE-Bench Pro", 62.7, "Resolving software issues"],
    ],
  },
};
export function ModelEvidencePanel({
  model,
  readings,
}: {
  model: ConsumerModel;
  readings: readonly (readonly number[])[];
}) {
  const api = HOSTED_MODEL_MAP[model.id];
  const record = evidence[api];
  if (!record) return null;
  const name = model.label.replace(/^Kova /, "");
  const [lite, ultra] = [readings[0], readings[5]];
  return (
    <section className="model-evidence" aria-label={name + " results"} data-foundation={api}>
      <div className="evidence-lead">
        <p>{name} · Under the hood</p>
        <h2>{record.title}</h2>
        <p>{record.example}</p>
        <p>
          OpenAI provides the model through its API. KovaGPT sets the reasoning effort, limits the
          response length and decides how many times the model checks its work based on the mode you
          choose.
        </p>
      </div>
      <div className="evidence-pair">
        <div>
          <h3>OpenAI benchmark results</h3>
          <p>
            OpenAI tested <strong>{api}</strong> under its own conditions. These scores describe the
            foundation model alone.
          </p>
          {record.scores.map(([label, value, context]) => (
            <div key={label} className="evidence-stat">
              <div>
                <strong>{label}</strong>
                <b>{value}%</b>
              </div>
              <div className="evidence-track" aria-hidden="true">
                <span style={{ width: value + "%" }} />
              </div>
              <p>{context}</p>
            </div>
          ))}
          <a
            href={"https://openai.com/index/" + record.source + "/"}
            target="_blank"
            rel="noopener noreferrer"
          >
            OpenAI results and methodology
          </a>
        </div>
        <div>
          <h3>What KovaGPT measured</h3>
          <p>
            We asked {name} for its name and the result of 19 × 23. All six modes returned the right
            name and 437.
          </p>
          <div className="evidence-calls">
            <div>
              <strong>Lite</strong>
              <b>1 call</b>
              <p>
                {lite[0]} input · {lite[1]} output tokens
              </p>
            </div>
            <div>
              <strong>Ultra</strong>
              <b>5 calls</b>
              <p>
                {ultra[0]} input · {ultra[1]} output tokens
              </p>
            </div>
          </div>
          <p>
            Lite used four fewer API calls for the same result. Ultra ran four reviews in parallel
            before answering.
          </p>
          {!model.id.startsWith("kova-xenon-") && (
            <details>
              <summary>How we tested</summary>
              <p>
                On December 27, 2026 we ran one streaming request per mode. Token counts cover the
                final call only and include reasoning in the output. Reviews use additional tokens.
                This check verifies one answer and routing. It cannot establish speed, cost savings
                or fewer errors versus the direct API.
              </p>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
