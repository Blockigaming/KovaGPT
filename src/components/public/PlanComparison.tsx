import { PUBLISH_TASK_INTERVALS } from "@/lib/public-task-intervals.mjs";
import { useRef, useState } from "react";
import {
  CAPABILITY_REGISTRY,
  PLAN_ALLOWANCE_COPY,
  TASK_SLOT_LIMITS,
} from "@/lib/capability-registry";

const tiers = ["free", "plus", "pro"] as const;
const rows = [
  {
    label: "Chat modes",
    values: tiers.map((tier) =>
      CAPABILITY_REGISTRY.modesByTier[tier].map((mode) => mode.label).join(", "),
    ),
  },
  {
    label: "Usage",
    values: ["Very limited", "Expanded dynamic usage", "Highest dynamic usage"],
  },
  { label: "Basic chat", values: ["Limited", "Expanded", "Highest allowance"] },
  {
    label: "Advanced chat",
    values: ["Argon Medium, limited", "All models, limited", "All advanced models, limited"],
  },
  { label: "Images and files", values: ["Limited", "Expanded", "Highest allowance"] },
  { label: "Cloud storage", values: ["Included", "Included", "Included"] },
  {
    label: "Cloud Browser (coming soon)",
    values: [
      "Up to 1 hour per week. Free requests wait when capacity is reserved for Plus and Pro.",
      "Priority access ahead of Free, behind Pro.",
      "Highest priority when browser capacity is limited.",
    ],
  },
] as const;

export function PlanComparison({ detailed = false }: { detailed?: boolean } = {}) {
  return (
    <section className="public-plan-comparison mt-12" aria-labelledby="plan-comparison-title">
      <h2 id="plan-comparison-title" className="text-2xl font-semibold tracking-tight">
        Compare the essentials
      </h2>
      <p className="mb-6 mt-3 text-sm leading-6 text-muted-foreground">
        Model access and relative usage for each individual plan.
      </p>
      <div className="public-phone-plan-comparison" role="region" aria-label="Plan comparison">
        {rows.map(({ label, values }) => (
          <section key={label} className="public-phone-plan-row">
            <h3>{label}</h3>
            <dl>
              {tiers.map((tier, index) => (
                <div key={tier}>
                  <dt>{CAPABILITY_REGISTRY.plans[tier].name}</dt>
                  <dd>{values[index]}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div
        className="public-table-scroll overflow-x-auto rounded-2xl border border-border"
        role="region"
        aria-label="Plan comparison"
        tabIndex={0}
      >
        <table className="w-full min-w-[36rem] table-fixed border-collapse text-left text-sm [&_:is(th,td)]:px-4 [&_:is(th,td)]:py-3 [&_:is(th,td)]:align-top [&_tbody_tr]:border-t [&_tbody_tr]:border-border [&_tbody_th]:font-medium [&_td]:text-muted-foreground">
          <caption className="sr-only">KovaGPT Free, Plus, and Pro plan comparison</caption>
          <thead className="bg-muted">
            <tr>
              <th scope="col" className="w-[29%]">
                Included
              </th>
              {tiers.map((tier) => (
                <th key={tier} scope="col">
                  {CAPABILITY_REGISTRY.plans[tier].name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                {tiers.map((tier, index) => (
                  <td key={tier}>{row.values[index]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {detailed ? <DetailedPlanComparison /> : null}
    </section>
  );
}

type DetailRow = { label: string; values: readonly string[] };
type DetailGroup = { name: string; rows: readonly DetailRow[] };

function detailedGroups(): readonly DetailGroup[] {
  const same = (label: string, value: string): DetailRow => ({
    label,
    values: tiers.map(() => value),
  });
  // Use the published tier copy and capability descriptions, not new quotas.
  return [
    {
      name: "Models and memory",
      rows: [
        {
          label: "Memory capacity",
          values: tiers.map((tier) =>
            CAPABILITY_REGISTRY.plans[tier].features.at(-1)!.replace(" memory", ""),
          ),
        },
        same("Chat usage limits", "Apply to all chat models"),
      ],
    },
    {
      name: "Images, files and creation",
      rows: [
        {
          label: "Image generation",
          values: tiers.map((tier) =>
            PLAN_ALLOWANCE_COPY[tier].image.replace("image generation", "allowance"),
          ),
        },
        same("Image editing", "Provider dependent"),
        {
          label: "File uploads",
          values: tiers.map((tier) =>
            PLAN_ALLOWANCE_COPY[tier].upload.replace("file uploads", "allowance"),
          ),
        },
        same("Document analysis", "Limited text extraction"),
        same("Data analysis", "Tables and charts; limited"),
        same("Canvas", "Editor and export; session-only versions"),
      ],
    },
    {
      name: "Workspace and tools",
      rows: [
        same("Projects", "Included"),
        same("Library", "Included"),
        same("Search", "Provider dependent"),
        same("Connections", "Provider dependent"),
        same("Conversation history", "Account sync when available"),
        same("Voice", "Provider dependent"),
        same("Multi-factor authentication", "Supported sign-in methods"),
        PUBLISH_TASK_INTERVALS
          ? {
              label: "Scheduled tasks",
              values: tiers.map((tier) => {
                const limit = TASK_SLOT_LIMITS[tier];
                const fastest =
                  tier === "pro"
                    ? "every 15 minutes"
                    : tier === "plus"
                      ? "every 30 minutes"
                      : "every hour";
                return `${limit === null ? "No plan-based slot limit" : limit + " task slots"} · ${fastest}`;
              }),
            }
          : same("Scheduled execution", "Unavailable until an approved scheduler is connected"),
      ],
    },
  ];
}

function DetailedPlanComparison() {
  const [query, setQuery] = useState("");
  const [differences, setDifferences] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const normalized = query.trim().toLowerCase();
  const groups = detailedGroups()
    .map((group) => ({
      ...group,
      rows: group.rows.filter(
        (row) =>
          (!differences || new Set(row.values).size > 1) &&
          [group.name, row.label, ...row.values].join(" ").toLowerCase().includes(normalized),
      ),
    }))
    .filter((group) => group.rows.length > 0);
  const count = groups.reduce((total, group) => total + group.rows.length, 0);

  return (
    <details className="pricing-detailed-comparison">
      <summary>
        <span>See all plan features</span>
        <span className="pricing-detail-indicator" aria-hidden="true" />
      </summary>
      <div className="pricing-detail-content">
        <div className="pricing-detail-controls">
          <label className="pricing-detail-search">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <input
              ref={input}
              type="search"
              aria-label="Find a feature"
              placeholder="Find a feature"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="pricing-detail-differences">
            <input
              type="checkbox"
              checked={differences}
              onChange={(event) => setDifferences(event.target.checked)}
            />
            Show only differences
          </label>
          <span role="status" className="pricing-detail-count">
            {count} {count === 1 ? "feature" : "features"}
          </span>
        </div>
        {groups.map((group) => (
          <section className="pricing-detail-group" key={group.name}>
            <h3>{group.name}</h3>
            <div className="pricing-detail-table" role="table" aria-label={group.name}>
              <div className="pricing-detail-row pricing-detail-header" role="row">
                <div role="columnheader">Included</div>
                {tiers.map((tier) => (
                  <div key={tier} role="columnheader">
                    {CAPABILITY_REGISTRY.plans[tier].name}
                  </div>
                ))}
              </div>
              {group.rows.map((row) => (
                <div
                  className="pricing-detail-row pricing-detail-feature"
                  key={row.label}
                  role="row"
                >
                  <div role="rowheader">{row.label}</div>
                  {tiers.map((tier, index) => (
                    <div
                      key={tier}
                      role="cell"
                      aria-label={CAPABILITY_REGISTRY.plans[tier].name + ": " + row.values[index]}
                    >
                      <span className="pricing-detail-phone-label" aria-hidden="true">
                        {CAPABILITY_REGISTRY.plans[tier].name}
                      </span>
                      {row.values[index]}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
        {count === 0 && (
          <div className="pricing-detail-empty">
            <p>No matching features.</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setDifferences(false);
                input.current?.focus();
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        <p className="pricing-detail-note">
          {PUBLISH_TASK_INTERVALS && (
            <>
              Paused tasks count toward your slot limit. The fastest intervals shown are per task.
              All tasks share a daily limit of 24 runs on Free, 48 on Plus, or 300 on Pro. Limits
              reset at midnight UTC. Account usage limits also apply.{" "}
            </>
          )}
          Service-dependent features require configured providers, eligible plans, account
          permissions and available allowances. These comparisons do not imply unlimited usage.
        </p>
      </div>
    </details>
  );
}
