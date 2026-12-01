import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { HELP_FAQS, type HelpFaq } from "@/lib/help-center-data";
import {
  HELP_ENVIRONMENTS,
  HELP_CONNECTIONS,
  HELP_PLANS,
  HELP_STAGES,
  contextualHelp,
  diagnosticCoverage,
} from "@/lib/help-diagnostics.mjs";
export function GuidedHelp({ faqs = HELP_FAQS }: { faqs?: readonly HelpFaq[] } = {}) {
  const [issue, setIssue] = useState(faqs[0]?.id ?? ""),
    [environment, setEnvironment] = useState(HELP_ENVIRONMENTS[0].id),
    [connection, setConnection] = useState("online"),
    [plan, setPlan] = useState("free"),
    [stage, setStage] = useState("first");
  const [issueQuery, setIssueQuery] = useState("");
  const faq = faqs.find((item) => item.id === issue) ?? faqs[0];
  if (!faq) return null;
  const matching = faqs
    .filter((item) => item.question.toLowerCase().includes(issueQuery.trim().toLowerCase()))
    .slice(0, 60);
  const options = matching.some((item) => item.id === faq.id) ? matching : [faq, ...matching];
  return (
    <details className="kova-guided-help">
      <summary>
        <span className="kova-guided-help-summary-text">
          <span>Find a fix for your setup</span>
          <small>{diagnosticCoverage(faqs.length).toLocaleString()} guided combinations</small>
        </span>
        <ChevronDown className="kova-guided-help-chevron" aria-hidden="true" />
      </summary>
      <div className="kova-guided-help-body">
        <p>
          Choose your issue and setup for tailored next steps. These paths combine our help
          articles with setup checks; they are not separate reports of every possible problem.
        </p>
        <div className="kova-guided-help-selects">
          <label className="kova-guided-help-wide">
            Search for an issue
            <input
              type="search"
              aria-label="Search help issues"
              placeholder="Find a question..."
              value={issueQuery}
              onChange={(e) => setIssueQuery(e.target.value)}
            />
          </label>
          <label className="kova-guided-help-wide">
            Your issue
            <span className="kova-guided-select-wrap relative block min-w-0">
              <select className="appearance-none pr-10" aria-label="Help issue" value={faq.id} onChange={(e) => setIssue(e.target.value)}>
                {options.map((faq) => (
                  <option key={faq.id} value={faq.id}>
                    {faq.question}
                  </option>
                ))}
              </select>
              <ChevronDown className="kova-help-select-chevron pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
            </span>
          </label>
          <label>
            Browser &amp; device
            <span className="kova-guided-select-wrap relative block min-w-0">
              <select
                className="appearance-none pr-10"
                aria-label="Help browser"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
              >
                {HELP_ENVIRONMENTS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="kova-help-select-chevron pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
            </span>
          </label>
          <label>
            Connection
            <span className="kova-guided-select-wrap relative block min-w-0">
              <select
                className="appearance-none pr-10"
                aria-label="Help connection"
                value={connection}
                onChange={(e) => setConnection(e.target.value)}
              >
                {HELP_CONNECTIONS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="kova-help-select-chevron pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
            </span>
          </label>
          <label>
            Kova plan
            <span className="kova-guided-select-wrap relative block min-w-0">
              <select className="appearance-none pr-10" aria-label="Help plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
                {HELP_PLANS.map((tier) => (
                  <option key={tier} value={tier}>
                    {tier[0].toUpperCase() + tier.slice(1)}
                  </option>
                ))}
              </select>
              <ChevronDown className="kova-help-select-chevron pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
            </span>
          </label>
          <label>
            When it started
            <span className="kova-guided-select-wrap relative block min-w-0">
              <select aria-label="Help stage" value={stage} onChange={(e) => setStage(e.target.value)}>
                {HELP_STAGES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="kova-help-select-chevron pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
            </span>
          </label>
        </div>
        <section className="kova-guided-help-results" aria-labelledby="guided-help-results-heading">
          <h3 id="guided-help-results-heading">Recommended steps</h3>
          <ol aria-label="Troubleshooting steps">
            {contextualHelp(faq, { environment, connection, plan, stage }).map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </section>
      </div>
    </details>
  );
}
