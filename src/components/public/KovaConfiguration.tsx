import { ModelEvidencePanel } from "./ModelEvidence";
import { useState, useId } from "react";
import { CONSUMER_EFFORTS, hostedEffortProfile } from "@/lib/consumer-effort-policy.mjs";
import type { ConsumerModel, ConsumerModelId } from "@/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import "./kova-configuration.css";

// These are worked editorial examples. The actual levels, budgets and review counts
// are read from the same policy as the hosted chat transport.
type Example = { headline: string; copy: string; checks: [string, string, string, string] };
const examples: Record<ConsumerModelId, Example> = {
  "kova-xenon-6.2": {
    headline: "Find the first bad handoff.",
    copy: "Xenon 6.2 can count missing packets in a short reply. When a release depends on the answer, turn up the effort. KovaGPT asks for a second look at the evidence, then brings the checks together in one reply.",
    checks: [
      "Compare the same packet IDs at transmission, reception and storage.",
      "Check that 20 of 80 packets is a 25% loss. Look for duplicates before counting.",
      "Could a decoder change explain the gap even if the radio worked?",
      "Include a replay test and say which result would rule out the proposed fix.",
    ],
  },
  "kova-xenon-6.1": {
    headline: "Plan for the moment you turn back.",
    copy: "A 28-minute update fits a 35-minute window until someone asks about recovery. KovaGPT lets you give Xenon 6.1 more room to test a schedule against a hard deadline. A quick estimate and a decision to deploy deserve different checks.",
    checks: [
      "Work back from the last minute of connectivity.",
      "Include five minutes of observation and eight minutes for recovery in the sensor trial.",
      "What happens if the transfer takes ten minutes longer?",
      "Name the rollback deadline and the readings that would trigger it.",
    ],
  },
  "kova-xenon-5": {
    headline: "See the delay the median hides.",
    copy: "A single average can send a race team looking in the wrong place. With Xenon 5, KovaGPT can ask for separate checks on the arithmetic and on the assumptions behind a performance claim.",
    checks: [
      "Compare the two builds at the same percentile.",
      "Recalculate the change from 620 to 890 milliseconds using 620 as the baseline.",
      "Check whether a slower first load explains the tail.",
      "Specify a repeatable lap and a release criterion for the next test.",
    ],
  },
  "kova-xenon-4.6": {
    headline: "Test the promise before the shift starts.",
    copy: "Xenon 4.6 can turn an order into an hourly target. KovaGPT lets you add a check for the things a clean calculation can miss, like idle time at the start of a shift or parts waiting between stations.",
    checks: [
      "Follow one housing through cutting, fitting and packing.",
      "Multiply the limiting rate by four hours. Compare the result with 360 parts.",
      "Would packing become the constraint after fitting speeds up?",
      "State the assumed start conditions and the trial needed before promising delivery.",
    ],
  },
  "kova-neon-4.6": {
    headline: "Give the smaller group a fair hearing.",
    copy: "For a quick count, ask Neon 4.6 for the totals. For a decision about the show, KovaGPT can have the same model check group sizes, question the interpretation and flag the people left out of a two-way vote.",
    checks: [
      "Keep the audience and musicians separate before adding votes.",
      "Compare 24 of 40 with 18 of 30. Both are 60%.",
      "Include the ten people who voted against an encore.",
      "Write a follow-up that leaves room for an answer outside the two arrangements.",
    ],
  },
  "kova-neon-4.5": {
    headline: "Keep the detail you can defend.",
    copy: "Neon 4.5 can shorten a line in a single pass. When a documentary cut has to stand up to scrutiny, KovaGPT can ask for checks on the word count and on what the footage actually shows.",
    checks: [
      "Mark the moments where the picture already tells the story.",
      "Reconcile the 200 words cut with the 80 words restored to the observation.",
      "Can the camera establish a family relationship between the whales?",
      "Deliver a 560-word plan with a note for any line that still needs a source.",
    ],
  },
  "kova-argon-4.6": {
    headline: "Spend the hour on the hard part.",
    copy: "Argon 4.6 can give you a short study plan before the bus arrives. When the timing gets tight, KovaGPT lets you add a check on the minutes and ask what to drop if the reading runs long.",
    checks: [
      "Protect the half hour set aside for problems.",
      "Check that reading, practice and review add up to 60 minutes.",
      "Find five minutes to give back if a worked example takes longer.",
      "End with the two mistakes to revisit and a clear stopping time.",
    ],
  },
  "kova-argon-4.5": {
    headline: "Catch the ingredient that runs out.",
    copy: "Argon 4.5 can scale a recipe from four portions to six. Turn up the effort and KovaGPT asks the model to check the calculation against what’s in your kitchen. Fifty grams of butter changes the answer.",
    checks: [
      "Convert the original amounts to one full portion.",
      "Verify that six portions require 60 grams of butter.",
      "Can five full portions feed six guests if the slices are smaller?",
      "List the adjusted weights and identify the pan and timing details to check.",
    ],
  },
};
function effortLabel(value: string) {
  return value === "xhigh" ? "Extra High" : value.charAt(0).toUpperCase() + value.slice(1);
}

const reviews = ["Approach", "Facts and arithmetic", "Exceptions", "Completeness"];
function journeyLabel(n: number, parallel: boolean) {
  if (n === 0) return "Direct reply";
  return parallel ? "Parallel checks" : "Checks in sequence";
}
const format = (n: number) => n.toLocaleString("en-US");
// 2026-12-27. One live run of scripts/verify-kova-openai.mjs --modes-only.
// Each pair is the final API call's input and output, including reasoning in output.
// Review calls are counted separately and are excluded from these token counts.
const sampleOrder = ["instant", "thinking", "high", "extra_high", "max", "ultra"] as const;
type Measurement = [number, number];
type Reading = [Measurement, Measurement, Measurement, Measurement, Measurement, Measurement];
const sample: Record<ConsumerModelId, Reading> = {
  "kova-xenon-6.2": [
    [165, 25],
    [165, 25],
    [264, 25],
    [302, 50],
    [340, 96],
    [379, 123],
  ],
  "kova-xenon-6.1": [
    [163, 25],
    [163, 25],
    [262, 88],
    [300, 96],
    [338, 279],
    [377, 206],
  ],
  "kova-xenon-5": [
    [162, 23],
    [162, 23],
    [259, 47],
    [295, 95],
    [331, 150],
    [368, 160],
  ],
  "kova-xenon-4.6": [
    [162, 25],
    [162, 25],
    [261, 41],
    [299, 47],
    [337, 127],
    [376, 82],
  ],
  "kova-neon-4.6": [
    [164, 24],
    [164, 24],
    [262, 39],
    [299, 77],
    [336, 127],
    [374, 101],
  ],
  "kova-neon-4.5": [
    [164, 21],
    [164, 21],
    [259, 60],
    [293, 71],
    [327, 104],
    [362, 157],
  ],
  "kova-argon-4.6": [
    [163, 22],
    [163, 77],
    [262, 76],
    [300, 85],
    [338, 108],
    [377, 118],
  ],
  "kova-argon-4.5": [
    [165, 25],
    [165, 25],
    [264, 59],
    [302, 89],
    [340, 85],
    [379, 105],
  ],
};
export function ModelEvidence({ model }: { model: ConsumerModel }) {
  return <ModelEvidencePanel model={model} readings={sample[model.id]} />;
}

function MeasuredRun({
  model,
  effort,
  onChange,
}: {
  model: ConsumerModel;
  effort: number;
  onChange: (index: number) => void;
}) {
  const [metric, setMetric] = useState<0 | 1>(1);
  const values = CONSUMER_EFFORTS.map(
    (mode) => sample[model.id][sampleOrder.indexOf(mode.id)][metric],
  );
  const axis = Math.ceil(Math.max(...values) / 50) * 50;
  const selected = CONSUMER_EFFORTS[effort];
  const name = model.label.replace(/^Kova /, "");
  const subject = metric ? "output" : "input";
  return (
    <figure className="measured-run">
      <figcaption>
        <p className="film-kicker">Live API test · December 27, 2026</p>
        <h3>When one call is enough.</h3>
        <p>
          We asked {name} to give its name and multiply 19 by 23 in one sentence. All six settings
          got the name right and answered 437. Lite did it in one call. Ultra used five.
        </p>
        <p>
          Start with Lite for a question like this. Save the extra checks for work where a missed
          detail could change your decision.
        </p>
      </figcaption>
      <div className="run-chart">
        <div className="run-choice" role="group" aria-label="Token count">
          <span>Final call</span>
          <button type="button" aria-pressed={metric === 0} onClick={() => setMetric(0)}>
            Input
          </button>
          <button type="button" aria-pressed={metric === 1} onClick={() => setMetric(1)}>
            Output
          </button>
        </div>
        <div className="run-bars" role="group" aria-label={subject + " tokens per effort level"}>
          {CONSUMER_EFFORTS.map((mode, i) => (
            <button
              type="button"
              key={mode.id}
              aria-pressed={i === effort}
              onClick={() => onChange(i)}
            >
              <span>{mode.label}</span>
              <i aria-hidden="true">
                <i style={{ width: (values[i] / axis) * 100 + "%" }} />
              </i>
              <span>{values[i]}</span>
            </button>
          ))}
        </div>
        <p className="run-result" aria-live="polite" aria-atomic="true">
          {selected.label} · {values[effort]} {subject} tokens · {selected.reviews + 1}{" "}
          {selected.reviews === 0 ? "call" : "calls"} overall
        </p>
      </div>
      <p className="run-note">
        One run per setting on OpenAI’s {HOSTED_MODEL_MAP[model.id]}. Bars start at zero and show
        tokens for the final call only. Output includes reasoning tokens. Separate review calls used
        additional tokens. This small test checks routing and one answer. It can’t establish an
        advantage in speed or accuracy.
      </p>
    </figure>
  );
}

export function KovaConfiguration({
  model,
  effort,
  onChange,
}: {
  model: ConsumerModel;
  effort: number;
  onChange: (level: number) => void;
}) {
  const data = examples[model.id];
  const policy = hostedEffortProfile(model.id, CONSUMER_EFFORTS[effort].id);
  const { reviews: n, parallel } = policy;
  const [step, setStep] = useState(0);
  const current = Math.min(step, n - 1);
  const id = useId();
  const name = model.label.replace(/^Kova /, "");
  return (
    <section id="kova-setup" tabIndex={-1} className="kova-config" aria-labelledby={id}>
      <header data-reveal="">
        <div>
          <p className="film-kicker">What Kova adds to {name}</p>
          <h2 id={id}>{data.headline}</h2>
        </div>
        <p>{data.copy}</p>
      </header>
      <div className="config-meter" role="group" aria-label="Explore KovaGPT effort settings">
        {CONSUMER_EFFORTS.map((p, i) => (
          <button
            key={p.id}
            className="config-stop"
            type="button"
            aria-pressed={effort === i}
            onClick={() => {
              setStep(0);
              onChange(i);
            }}
          >
            <span>{p.label}</span>
          </button>
        ))}
      </div>
      <div className="config-readout" aria-live="polite" aria-atomic="true">
        <div>
          <span className="config-reason" data-api-effort={policy.effort}>
            {effortLabel(policy.effort)}
          </span>
          <small>OpenAI effort</small>
        </div>
        <div>
          <span className="config-reviews">{n}</span>
          <small>Review {n === 1 ? "pass" : "passes"}</small>
        </div>
        <div>
          <span>{format(policy.outputTokens)}</span>
          <small>Output token limit</small>
        </div>
      </div>
      <div className="config-example" key={policy.id}>
        <div
          className="config-route"
          data-layout={n === 0 ? "direct" : parallel ? "parallel" : "serial"}
        >
          <span className="config-path-title">{journeyLabel(n, parallel)}</span>
          {n > 0 ? (
            <div role="group" aria-label="Example review steps" className="config-nodes">
              {reviews.slice(0, n).map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  aria-pressed={i === current}
                  onClick={() => setStep(i)}
                >
                  <span>{i + 1}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="config-direct-line" aria-hidden="true">
              <i />
            </div>
          )}
        </div>
        <div className="config-explain" aria-live="polite">
          <strong>
            {n ? reviews[current] : effort === 0 ? "A short answer" : "More room to explain"}
          </strong>
          <p>
            {n
              ? data.checks[current]
              : effort === 0
                ? "Lite skips separate review calls. Choose High or above to explore how KovaGPT checks this example."
                : "Medium gives the model a larger answer budget. It still answers in a single pass."}
          </p>
        </div>
      </div>
      <details className="config-detail">
        <summary>Compare all six settings</summary>
        <div className="config-table-wrap">
          <table>
            <caption>
              {name} uses OpenAI’s{" "}
              <code className="config-model">{HOSTED_MODEL_MAP[model.id]}</code> at every level.
            </caption>
            <thead>
              <tr>
                <th scope="col">KovaGPT</th>
                <th scope="col">OpenAI effort</th>
                <th scope="col">Checks</th>
                <th scope="col">Token limit</th>
              </tr>
            </thead>
            <tbody>
              {CONSUMER_EFFORTS.map((setting, i) => {
                const p = hostedEffortProfile(model.id, setting.id);
                return (
                  <tr key={setting.id} data-current={effort === i}>
                    <th scope="row">
                      <button
                        type="button"
                        onClick={() => {
                          setStep(0);
                          onChange(i);
                        }}
                      >
                        {p.label}
                      </button>
                    </th>
                    <td>{effortLabel(p.effort)}</td>
                    <td>{p.reviews}</td>
                    <td>{format(p.outputTokens)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p>
          These settings apply to standard streaming chat. A check asks the same model to review one
          aspect of the task. Max runs three checks in sequence. Ultra runs four in parallel before
          the final answer. Checks can miss errors and can take more time.
        </p>
        <p>
          Output limits include reasoning tokens and can be lower when usage limits apply. The
          numbers describe configuration. They don’t measure speed or accuracy.
        </p>
      </details>
      <MeasuredRun
        model={model}
        effort={effort}
        onChange={(index) => {
          setStep(0);
          onChange(index);
        }}
      />
    </section>
  );
}
