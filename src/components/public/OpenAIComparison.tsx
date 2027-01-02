import { useState } from "react";
import type { ConsumerModel } from "@/lib/consumer-model-selection.mjs";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import { astraStudy, comparisons, effortCharts, efforts } from "./openaiArticleData";
import "./openai-comparison.css";

const price = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 5,
});
type Row = readonly [item: string, first: number, second: number];
type Figure = {
  title: string;
  insight: string;
  caption: string;
  controls: readonly string[];
  headings: readonly string[];
  dollars: readonly boolean[];
  rows: readonly Row[];
};

function figureFor(api: string, second: boolean): Figure {
  if (api === "gpt-6.3-astra") {
    const controls = ["Terminal tasks", "Research"];
    if (second)
      return {
        controls,
        title: "What does extra effort buy?",
        insight:
          "OpenAI allowed up to 24 hours per math problem in Persistent mode. KernelGen tests code for custom chips.",
        caption:
          "Persistent is a separate OpenAI research setting. KovaGPT Ultra uses Max with four reviews.",
        headings: ["Evaluation", "Max", "Persistent"],
        dollars: [false, false],
        rows: astraStudy.research,
      };
    return {
      controls,
      title: "What does extra effort buy?",
      insight:
        "On Terminal-Bench 4.1, High scored 65.5% at $2.10 per task. Max added 1.8 percentage points at just over twice the cost.",
      caption:
        "OpenAI tested the base model on command-line tasks. Costs are averages in US dollars.",
      headings: ["Effort", "Score", "Cost per task"],
      dollars: [false, true],
      rows: efforts.map(
        (name, i) => [name, effortCharts[api][0].values[i], astraStudy.terminalCosts[i]] as const,
      ),
    };
  }
  const data = comparisons[api];
  return {
    title: data.title,
    insight: data.insight,
    caption: second
      ? "OpenAI’s average cost in US dollars per test task. KovaGPT subscriptions are priced separately."
      : "OpenAI tested the base model at High and Max. Compare scores within each row.",
    controls: ["Score", "Cost per task"],
    headings: ["Benchmark", "High", "Max"],
    dollars: [second, second],
    rows: data.rows.map(([name, high, highPrice, max, maxPrice]) =>
      second ? ([name, highPrice, maxPrice] as const) : ([name, high, max] as const),
    ),
  };
}

export function OpenAIComparison({ model }: { model: ConsumerModel }) {
  const [second, setSecond] = useState(false);
  const api = HOSTED_MODEL_MAP[model.id];
  const source = api === "gpt-6.3-astra" ? astraStudy : comparisons[api];
  if (!source) return null;
  const { title, insight, caption, controls, headings, dollars, rows } = figureFor(api, second);
  const ceiling = Math.max(...rows.flatMap(([, a, b]) => [dollars[0] ? a : 0, dollars[1] ? b : 0]));
  const subject = controls[Number(second)];
  return (
    <section
      className="openai-comparison"
      aria-label={"OpenAI benchmarks for " + model.label}
      data-reveal=""
      data-foundation={api}
    >
      <div className="comparison-copy">
        <p className="comparison-byline">OpenAI evaluations · {source.name}</p>
        <h2>{title}</h2>
        {api === "gpt-6.3-astra" ? (
          <div className="comparison-variants" aria-live="polite">
            {[false, true].map((v) => (
              <p key={String(v)} aria-hidden={second !== v}>
                {figureFor(api, v).insight}
              </p>
            ))}
          </div>
        ) : (
          <p>{insight}</p>
        )}
      </div>
      <div className="comparison-figure">
        <div className="comparison-options" role="group" aria-label="Compare OpenAI results">
          {controls.map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={second === (i === 1)}
              onClick={() => setSecond(i === 1)}
            >
              {label}
            </button>
          ))}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <table key={subject} aria-label={source.name + " · " + subject}>
            <thead>
              <tr>
                {headings.map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, a, b], i) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {[a, b].map((value, index) => (
                    <td key={index}>
                      {dollars[index] ? price.format(value) : value + "%"}
                      <span aria-hidden="true">
                        <i
                          style={{
                            width: (100 * value) / (dollars[index] ? ceiling : 100) + "%",
                            animationDelay: i * 85 + index * 55 + "ms",
                          }}
                        />
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <footer className="comparison-caption">
        <span>{caption}</span>
        <a
          href={"https://openai.com/index/" + source.source + "/"}
          target="_blank"
          rel="noopener noreferrer"
        >
          View OpenAI’s results
        </a>
      </footer>
    </section>
  );
}
