import { useState } from "react";
import type { ConsumerModel } from "@/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import { CONSUMER_EFFORTS } from "@/lib/consumer-effort-policy.mjs";
import {
  evidence,
  moreResults,
  effortCharts,
  apiDetails,
  efforts,
  type Result,
  type Curve,
} from "./openaiArticleData";
import "./model-evidence.css";

const views = ["Highlights", "More tests", "By effort", "API specs"] as const;
type View = (typeof views)[number];

function Readings({ record, focus }: { record: readonly Result[]; focus: number }) {
  return (
    <div className="evidence-readings" aria-live="polite" aria-atomic="true">
      {record.map(([metric, value, context, , kind], i) => {
        const points = kind === "points";
        return (
          <div
            key={metric}
            className={focus === i ? "evidence-projector" : "evidence-standby"}
            aria-hidden={focus !== i}
          >
            <div className="evidence-number">
              {points ? "+" : ""}
              {value}
              <span>{points ? " pts" : "%"}</span>
            </div>
            <strong>{metric}</strong>
            <p>
              {points ? "Change in percentage points. " : ""}
              {context}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function Results({
  record,
  focus,
  select,
}: {
  record: readonly Result[];
  focus: number;
  select: (index: number) => void;
}) {
  return (
    <>
      <Readings record={record} focus={focus} />
      <div role="group" aria-label="OpenAI benchmarks" className="evidence-switch">
        {record.map(([label, score, , , kind], i) => (
          <button
            type="button"
            key={label}
            aria-pressed={i === focus}
            onClick={() => select(i)}
            className="evidence-stat"
          >
            <span>{label}</span>
            <b>
              {kind === "points" ? "+" : ""}
              {score}
              {kind === "points" ? " pts" : "%"}
            </b>
            <i aria-hidden="true" className="evidence-track">
              <i style={{ width: score + "%" }} />
            </i>
          </button>
        ))}
      </div>
    </>
  );
}

function EffortResults({
  curves,
  active,
  change,
}: {
  curves: Curve[];
  active: number;
  change: (index: number) => void;
}) {
  const [index, choose] = useState(efforts.length - 1);
  const series = curves[active];
  return (
    <>
      <div className="evidence-readings" aria-live="polite" aria-atomic="true">
        {curves.map((curve, i) => (
          <div
            key={curve.label + index}
            className={i === active ? "evidence-projector" : "evidence-standby"}
            aria-hidden={i !== active}
          >
            <div className="evidence-number">
              {curve.values[index]}
              <span>%</span>
            </div>
            <strong>
              {curve.label} · {efforts[index]}
            </strong>
            <p>{curve.description}</p>
          </div>
        ))}
      </div>
      <div className="effort-results">
        {curves.length > 1 && (
          <div className="curve-choice" role="group" aria-label="Choose benchmark">
            {curves.map(({ label }, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={active === i}
                onClick={() => change(i)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div
          className="effort-columns"
          role="group"
          aria-label={series.label + " by OpenAI effort"}
        >
          {series.values.map((value, i) => (
            <button
              type="button"
              key={efforts[i]}
              aria-pressed={index === i}
              onClick={() => choose(i)}
              aria-label={efforts[i] + ", " + value + "%"}
            >
              <b>{value}%</b>
              <i aria-hidden="true">
                <i style={{ height: value + "%" }} />
              </i>
              <span>{efforts[i]}</span>
            </button>
          ))}
        </div>
        <p className="effort-note">
          OpenAI tested five effort levels. KovaGPT Ultra uses Max with four additional reviews.
        </p>
      </div>
    </>
  );
}

function Specs({ api }: { api: string }) {
  const [cutoff, input, cached, output] = apiDetails[api];
  return (
    <>
      <div className="evidence-readings">
        <div className="evidence-projector">
          <div className="evidence-number">
            1.05<span>M</span>
          </div>
          <strong>Context window</strong>
          <p>
            The base model can process up to 1,050,000 tokens in context. KovaGPT sets a separate
            output limit for each mode.
          </p>
        </div>
      </div>
      <div className="model-specs">
        <dl>
          <div>
            <dt>Maximum output</dt>
            <dd>128,000 tokens</dd>
          </div>
          <div>
            <dt>Knowledge cutoff</dt>
            <dd>{cutoff}</dd>
          </div>
        </dl>
        <p>OpenAI API · USD per million text tokens</p>
        <dl className="evidence-rates">
          <div>
            <dt>Input</dt>
            <dd>${input}</dd>
          </div>
          <div>
            <dt>Cached input</dt>
            <dd>${cached}</dd>
          </div>
          <div>
            <dt>Output</dt>
            <dd>${output}</dd>
          </div>
        </dl>
        <p className="effort-note">
          Standard rates on Dec 29, 2026 for up to 272,000 input tokens. KovaGPT subscriptions are
          priced separately.
        </p>
        <details className="prompt-rates">
          <summary>Long prompts and cache writes</summary>
          <p>
            When input exceeds 272,000 tokens, OpenAI applies these rates to the entire request.
          </p>
          <table aria-label="Long context prices per million text tokens">
            <tbody>
              <tr>
                <th scope="row">Input</th>
                <td>${(Number(input) * 2).toFixed(2)}</td>
              </tr>
              <tr>
                <th scope="row">Output</th>
                <td>${(Number(output) * 1.5).toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          <p>
            For requests at or below that threshold, writing a million tokens to the cache costs $
            {Number((Number(input) * 1.25).toFixed(3)).toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 3,
            })}{" "}
            at the standard rate.
          </p>
        </details>
      </div>
    </>
  );
}

export function ModelEvidencePanel({ model }: { model: ConsumerModel }) {
  const [view, setView] = useState<View>("Highlights");
  const [focus, select] = useState(0);
  const [curve, setCurve] = useState(0);
  const api = HOSTED_MODEL_MAP[model.id];
  const record = (view === "More tests" ? moreResults : evidence)[api];
  const curves = effortCharts[api];
  if (!record || !curves || !apiDetails[api]) return null;
  const specs = view === "API specs";
  const byEffort = view === "By effort";
  const source = byEffort ? curves[curve].source : record[focus][3];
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
      <header className="evidence-header">
        <div>
          <p>OpenAI data for {name}</p>
          <h2>{foundation}</h2>
        </div>
        <div className="evidence-tabs" role="group" aria-label="OpenAI data views">
          {views.map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={view === tab}
              onClick={() => {
                if (tab === view) return;
                select(0);
                setCurve(0);
                setView(tab);
              }}
            >
              {tab}
            </button>
          ))}
        </div>
      </header>
      <div className="evidence-body" key={view}>
        {specs ? (
          <Specs api={api} />
        ) : byEffort ? (
          <EffortResults curves={curves} active={curve} change={setCurve} />
        ) : (
          <Results record={record} focus={focus} select={select} />
        )}
      </div>
      <div className="evidence-source">
        <span>
          {specs
            ? "OpenAI model specifications"
            : "OpenAI tested the base model. KovaGPT uses its own settings."}
        </span>
        <a
          target="_blank"
          rel="noopener noreferrer"
          href={
            specs
              ? "https://developers.openai.com/api/docs/models/" + api
              : "https://openai.com/index/" + source + "/"
          }
        >
          {specs ? "OpenAI API documentation" : "OpenAI results and methodology"}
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
