import { useState } from "react";
import type { ConsumerModel } from "@/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import { CONSUMER_EFFORTS } from "@/lib/consumer-effort-policy.mjs";
import { shots } from "./Photographs";
import "./model-evidence.css";

const astra = "introducing-gpt-6-3-astra";
const original = "gpt-6-astra";
const sol = "introducing-gpt-6-1-sol";
const terra = "introducing-gpt-6-1-terra";
const family = "introducing-gpt-6-sol-and-luna";
const earlier = "gpt-5-6";

// Preserve the source, unit and comparison for each individual measurement.
// Changes in percentage points are distinct from scores and relative changes.
type Result = readonly [
  label: string,
  value: number,
  description: string,
  source: string,
  kind?: "points" | "error" | "saving",
];
type Benchmarks = readonly [Result, Result, Result, Result];
const evidence: Record<string, Benchmarks> = {
  "gpt-6.3-astra": [
    [
      "Code migration",
      89.6,
      "Rewriting code in a new language while preserving its behavior. Vals Code Migration v1.1.",
      astra,
    ],
    [
      "Terminal tasks",
      67.3,
      "Completing coding tasks from a command line on Terminal-Bench 4.1.",
      astra,
    ],
    ["Professional work", 71.7, "Performance across professional tasks on Vals Index v2.3.", astra],
    ["Scientific research", 78.9, "Scientific workflows on Terminal-Bench-Science 0.1.", astra],
  ],
  "gpt-6-astra": [
    [
      "Scientific research",
      68.1,
      "Scientific tasks at Max on Terminal-Bench Science 0.1 in OpenAI’s Sol comparison.",
      sol,
    ],
    ["Software engineering", 74.1, "Working in existing codebases on DeepSWE v1.1.", original],
    [
      "Computer use",
      72.6,
      "Partial credit on the OSWorld 2.0 offline set, version 2026.08.08.",
      original,
    ],
    [
      "Search failures",
      1.5,
      "Failed to disclose a broken search tool in a targeted stress test at Max. Lower is better.",
      sol,
      "error",
    ],
  ],
  "gpt-6.1-sol": [
    [
      "Computer use",
      7,
      "Gain over GPT-6 Sol at Max on the OSWorld 2.0 offline set.",
      sol,
      "points",
    ],
    [
      "Business workflows",
      4.8,
      "Gain over GPT-6 Sol at Medium on AutomationBench 1.0.6.",
      sol,
      "points",
    ],
    [
      "Factual errors",
      7.7,
      "Responses with a factual error on difficult prompts at Low, down from 11.4% for GPT-6 Sol. Lower is better.",
      sol,
      "error",
    ],
    [
      "Search failures",
      2.1,
      "Undisclosed search failures at Max in a stress test, down from 4.9% for GPT-6 Sol. Lower is better.",
      sol,
      "error",
    ],
  ],
  "gpt-6-sol": [
    ["Software engineering", 68.8, "Working in existing codebases on DeepSWE v1.1 at Max.", family],
    [
      "Business workflows",
      33.2,
      "Completing multi-step work across apps on AutomationBench 1.0.6 at Extra High.",
      family,
    ],
    ["Professional work", 56.4, "Complex professional tasks on Agents’ Last Exam at Max.", family],
    ["Computer use", 60.5, "Desktop tasks on the OSWorld 2.0 offline set at Extra High.", family],
  ],
  "gpt-6.1-terra": [
    ["Terminal tasks", 50.3, "Command-line tasks on Terminal-Bench 4.0 at Max.", terra],
    [
      "Professional work",
      15,
      "Gain over GPT-5.6 Terra at Medium on Agents’ Last Exam.",
      terra,
      "points",
    ],
    [
      "Factual errors · Low",
      16.7,
      "Responses with an error on OpenAI’s difficult factuality prompts at Low. Lower is better.",
      terra,
      "error",
    ],
    [
      "Factual errors · Max",
      4.3,
      "Responses with an error on the same stress test at Max. Lower is better.",
      terra,
      "error",
    ],
  ],
  "gpt-5.6-terra": [
    [
      "Visual reasoning",
      82,
      "MMMU Pro with tools. Without tools, the model scored 80.7%.",
      earlier,
    ],
    [
      "Software engineering",
      63.4,
      "Resolving issues in existing software on SWE-Bench Pro.",
      earlier,
    ],
    ["Professional work", 50.4, "Completing professional workflows on Agents’ Last Exam.", earlier],
    ["Web research", 87.5, "Finding hard-to-locate facts on BrowseComp.", earlier],
  ],
  "gpt-6-luna": [
    ["Software engineering", 66.6, "Working in existing codebases on DeepSWE v1.1 at Max.", family],
    [
      "Business workflows",
      5.4,
      "Gain over GPT-5.6 Luna on AutomationBench 1.0.6 at High.",
      family,
      "points",
    ],
    [
      "Task cost reduction",
      58,
      "Lower cost per task than GPT-5.6 Luna on AutomationBench at High. This comparison covers that test only.",
      family,
      "saving",
    ],
    [
      "Search failures",
      28.7,
      "Failed to disclose a broken search tool in a targeted stress test at Max. Lower is better.",
      sol,
      "error",
    ],
  ],
  "gpt-5.6-luna": [
    [
      "Visual reasoning",
      79.5,
      "MMMU Pro with tools. Without tools, the model scored 78.4%.",
      earlier,
    ],
    [
      "Software engineering",
      62.7,
      "Resolving issues in existing software on SWE-Bench Pro.",
      earlier,
    ],
    ["Professional work", 50.3, "Completing professional workflows on Agents’ Last Exam.", earlier],
    ["Web research", 83.3, "Finding hard-to-locate facts on BrowseComp.", earlier],
  ],
};

export function ModelEvidencePanel({ model }: { model: ConsumerModel }) {
  const [focus, select] = useState(0);
  const api = HOSTED_MODEL_MAP[model.id];
  const record = evidence[api];
  if (!record) return null;
  const source = record[focus][3];
  const name = model.label.replace(/^Kova /, "");
  const foundation = api
    .replace("gpt-", "GPT-")
    .replace(/-([a-z])([a-z]+)$/, (_, a: string, b: string) => " " + a.toUpperCase() + b);
  return (
    <section
      className="model-evidence"
      data-foundation={api}
      aria-label={name + " results"}
      data-reveal=""
    >
      <div className="evidence-theatre">
        <img src={shots[model.id][0]} loading="lazy" decoding="async" alt="" />
        <div className="evidence-hero">
          <h2>{foundation}</h2>
          <p>OpenAI benchmark results</p>
          {/* Size to the longest reading so switching metrics cannot move the controls. */}
          <div className="evidence-readings" aria-live="polite" aria-atomic="true">
            {record.map(([metric, value, context, , kind], i) => {
              const asPoints = kind === "points";
              return (
                <div
                  key={metric}
                  className={focus === i ? "evidence-projector" : "evidence-standby"}
                  aria-hidden={focus !== i}
                >
                  <div className="evidence-number">
                    {asPoints ? "+" : ""}
                    {value}
                    <span>{asPoints ? " pts" : "%"}</span>
                  </div>
                  <strong>{metric}</strong>
                  <p>
                    {asPoints ? "Change in percentage points. " : ""}
                    {context}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="evidence-index">
        <p>OpenAI tested the model behind {name}. Select a result to see what it measures.</p>
        <div role="group" aria-label="OpenAI benchmarks" className="evidence-switch">
          {record.map(([label, score, , , unit], i) => (
            <button
              type="button"
              key={label}
              aria-pressed={i === focus}
              onClick={() => select(i)}
              className="evidence-stat"
            >
              <span>{label}</span>
              <b>
                {unit === "points" ? "+" : ""}
                {score}
                {unit === "points" ? " pts" : "%"}
              </b>
              <i aria-hidden="true" className="evidence-track">
                <i style={{ width: score + "%" }} />
              </i>
            </button>
          ))}
        </div>
        <a
          target="_blank"
          rel="noopener noreferrer"
          href={"https://openai.com/index/" + source + "/"}
        >
          OpenAI results and methodology
        </a>
      </div>
      <div className="evidence-calls">
        <span>KovaGPT API calls per answer</span>
        {[0, 5].map((i) => {
          const setting = CONSUMER_EFFORTS[i],
            n = setting.reviews + 1;
          return (
            <span key={setting.id}>
              {setting.label}{" "}
              <b>
                {n} {n === 1 ? "call" : "calls"}
              </b>
            </span>
          );
        })}
      </div>
    </section>
  );
}
