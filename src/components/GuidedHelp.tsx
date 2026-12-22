import { useState, type ReactNode } from "react";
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

function GuideSelect({
  label,
  ariaLabel,
  value,
  onChange,
  children,
  wide = false,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={wide ? "kova-guided-help-wide" : undefined}>
      {label}
      <span className="kova-guided-select-wrap">
        <select
          aria-label={ariaLabel}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {children}
        </select>
        <ChevronDown className="kova-help-select-chevron" aria-hidden="true" />
      </span>
    </label>
  );
}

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
          Choose your issue and setup for tailored next steps. These paths combine our help articles
          with setup checks; they are not separate reports of every possible problem.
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
          <GuideSelect
            label="Your issue"
            ariaLabel="Help issue"
            value={faq.id}
            onChange={setIssue}
            wide
          >
            {options.map((faq) => (
              <option key={faq.id} value={faq.id}>
                {faq.question}
              </option>
            ))}
          </GuideSelect>
          <GuideSelect
            label="Browser & device"
            ariaLabel="Help browser"
            value={environment}
            onChange={setEnvironment}
          >
            {HELP_ENVIRONMENTS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </GuideSelect>
          <GuideSelect
            label="Connection"
            ariaLabel="Help connection"
            value={connection}
            onChange={setConnection}
          >
            {HELP_CONNECTIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </GuideSelect>
          <GuideSelect label="Kova plan" ariaLabel="Help plan" value={plan} onChange={setPlan}>
            {HELP_PLANS.map((tier) => (
              <option key={tier} value={tier}>
                {tier[0].toUpperCase() + tier.slice(1)}
              </option>
            ))}
          </GuideSelect>
          <GuideSelect
            label="When it started"
            ariaLabel="Help stage"
            value={stage}
            onChange={setStage}
          >
            {HELP_STAGES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </GuideSelect>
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
