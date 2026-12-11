import { Link } from "@tanstack/react-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { PublicShell } from "./PublicShell";
import "./learn-review.css";

const icons = {
  write: <path d="m4 20 4-1 12-12-3-3L5 16l-1 4zM14 7l3 3M4 20h16" />,
  learn: <path d="M3 5c4-1 7 0 9 3v12c-2-3-5-4-9-3zM21 5c-4-1-7 0-9 3v12c2-3 5-4 9-3z" />,
  code: <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18" />,
  research: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5M8 10h5m-2.5-2.5v5" />
    </>
  ),
  plan: (
    <>
      <rect x="4" y="5" width="16" height="16" rx="3" />
      <path d="M8 3v4m8-4v4M4 10h16m-12 4h3m3 0h3m-9 4h3" />
    </>
  ),
  slides: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M12 16v5m-4 0h8m-9-9 3-3 3 2 4-4" />
    </>
  ),
  sheet: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M4 9h16m-16 6h16M10 9v12m5-12v12" />
    </>
  ),
  health: <path d="M4 8c0-4 5-5 8-1 3-4 8-3 8 1 0 5-8 11-8 11S4 13 4 8zM3 12h5l2-3 3 6 2-3h6" />,
  money: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="3" />
      <path d="M6 12h1m10 0h1" />
    </>
  ),
  cook: <path d="M5 3v6a3 3 0 0 0 6 0V3M8 3v18m11-18c-3 2-4 6-4 10h4m0-10v18" />,
  science: <path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8" />,
  student: <path d="m2 9 10-5 10 5-10 5zM6 11v6c4 3 8 3 12 0v-6m4-2v7" />,
  teach: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 8h8m-8 4h5m-1 4v5m-4 0h8" />
    </>
  ),
  travel: (
    <>
      <path d="M12 21s7-5 7-12a7 7 0 0 0-14 0c0 7 7 12 7 12z" />
      <circle cx="12" cy="9" r="2.5" />
    </>
  ),
  university: <path d="m3 8 9-5 9 5H3zm2 13h14M7 10v8m5-8v8m5-8v8M3 21h18" />,
  veteran: <path d="M12 3 4 6v5c0 5 4 8 8 10 4-2 8-5 8-10V6zM8 12l3 3 5-6" />,
};

const examples = [
  {
    name: "Writing",
    icon: "write",
    title: "Make a first draft better",
    prompt:
      "Rewrite this project update so it is clear, concise, and easy for my team to act on. Keep the important details and flag anything that needs clarification.",
    approach: [
      "Provide the original draft and its intended audience.",
      "Ask for a clearer structure and a specific tone.",
      "Review the changes and revise the final wording.",
    ],
    link: "Explore writing",
    path: "/ai-writer",
  },
  {
    name: "Learning",
    icon: "learn",
    title: "Learn something new",
    prompt:
      "Explain a topic I am studying with a simple example. Ask me one practice question at a time and give hints before showing the solution.",
    approach: [
      "Describe what you already know and your learning goal.",
      "Work through an example and practice the next step.",
      "Explain the answer in your own words to check understanding.",
    ],
    link: "Explore learning",
    path: "/study-assistant",
  },
  {
    name: "Coding",
    icon: "code",
    title: "Work through a bug",
    prompt:
      "Help me understand why this function fails. Explain the likely cause, suggest a small fix, and outline the tests I should run.",
    approach: [
      "Share the relevant code, error, and expected behavior.",
      "Review a focused explanation and proposed correction.",
      "Run tests and verify the behavior before applying changes.",
    ],
    link: "Explore coding",
    path: "/code-helper",
  },
  {
    name: "Research",
    icon: "research",
    title: "Investigate a question",
    prompt:
      "Help me compare the main explanations for a research question. Organize the evidence, note uncertainty, and identify reliable sources I should check.",
    approach: [
      "State the research question and scope.",
      "Compare evidence and review source quality.",
      "Open the original sources and verify important claims.",
    ],
    link: "Explore research",
    path: "/research-assistant",
  },
  {
    name: "Planning",
    icon: "plan",
    title: "Organize your next trip",
    prompt:
      "Help me sketch a weekend itinerary with a few activities, travel time, and a backup plan. List the details I should verify before booking.",
    approach: [
      "Describe the destination, dates, and practical constraints.",
      "Compare activities and organize a flexible itinerary.",
      "Verify availability, prices, and travel details directly.",
    ],
    link: "Explore travel planning",
    path: "/use-cases/travel-and-exploration",
  },
] as const;

const cards = [
  ["Writing", "Work", "Turn rough ideas into a reviewable first draft.", "/ai-writer", "write"],
  [
    "Students",
    "Learning",
    "Support learning and academic integrity.",
    "/use-cases/students",
    "student",
  ],
  [
    "Cooking",
    "Everyday",
    "Plan and adapt recipes with food safety in view.",
    "/use-cases/recipes-cooking",
    "cook",
  ],
  ["Coding", "Work", "Work through code, errors and focused tests.", "/code-helper", "code"],
  [
    "Teachers",
    "Learning",
    "Draft learning materials with educator review.",
    "/use-cases/teachers",
    "teach",
  ],
  [
    "Travel",
    "Everyday",
    "Plan options and verify live details directly.",
    "/use-cases/travel-and-exploration",
    "travel",
  ],
  [
    "Research",
    "Work",
    "Compare evidence and organize reliable sources.",
    "/research-assistant",
    "research",
  ],
  [
    "University educators",
    "Learning",
    "Support course and research workflows.",
    "/use-cases/university-educators",
    "university",
  ],
  [
    "Health",
    "Everyday",
    "Organize general information with safety boundaries.",
    "/use-cases/fitness-wellness-and-health",
    "health",
  ],
  [
    "Presentations",
    "Work",
    "Plan, review, and refine a clear narrative.",
    "/use-cases/chat-with-presentations",
    "slides",
  ],
  [
    "Science and medicine",
    "Learning",
    "Explore evidence with uncertainty visible.",
    "/use-cases/science-medicine",
    "science",
  ],
  [
    "Money",
    "Everyday",
    "Structure comparisons without individualized advice.",
    "/use-cases/money-and-finances",
    "money",
  ],
  [
    "Spreadsheets",
    "Work",
    "Reason about structured data and calculations.",
    "/use-cases/chat-with-spreadsheets",
    "sheet",
  ],
  [
    "Study practice",
    "Learning",
    "Request explanations and practice questions, then check your answers.",
    "/study-assistant",
    "practice",
  ],
  [
    "Veterans",
    "Everyday",
    "Organize questions around official resources.",
    "/use-cases/veterans",
    "veteran",
  ],
  [
    "Files and documents",
    "Work",
    "Review supported files and verify extracted information.",
    "/features/files",
    "documents",
  ],
  [
    "AI fundamentals",
    "Learning",
    "Learn practical AI skills and how to review results.",
    "/academy",
    "academy",
  ],
  [
    "Creative images",
    "Everyday",
    "Explore visual ideas and image generation when available.",
    "/ai-image-generator",
    "creative",
  ],
] as const;

const categories = ["All", "Work", "Learning", "Everyday"] as const;
const INITIAL_CARD_COUNT = 9;
// Match the two-column range in learn-review.css. Phones and desktops keep nine.
const TABLET_CARD_QUERY = "(min-width: 768px) and (max-width: 1023px)";

function subscribeToCardLimit(notify: () => void) {
  const media = window.matchMedia(TABLET_CARD_QUERY);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function getInitialCardCount() {
  return window.matchMedia(TABLET_CARD_QUERY).matches ? 8 : INITIAL_CARD_COUNT;
}

function getServerCardCount() {
  return INITIAL_CARD_COUNT;
}

type Category = (typeof categories)[number];
type CopyStatus = "idle" | "copied" | "error";

function WorkflowIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
}

export function ExplorePage() {
  const [active, setActive] = useState(0);
  const [category, setCategory] = useState<Category>("All");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const sequence = useRef(0);
  const search = useRef<HTMLInputElement>(null);
  const firstFilter = useRef<HTMLButtonElement>(null);
  const example = examples[active];
  const normalized = query.trim().toLowerCase();
  const filtered = cards.filter(
    (card) =>
      (category === "All" || category === card[1]) &&
      (!normalized || card.slice(0, 3).join(" ").toLowerCase().includes(normalized)),
  );
  const initialCardCount = useSyncExternalStore(
    subscribeToCardLimit,
    getInitialCardCount,
    getServerCardCount,
  );
  const visibleCards = expanded ? filtered : filtered.slice(0, initialCardCount);
  const canExpand = filtered.length > initialCardCount;

  function selectExample(index: number) {
    sequence.current++;
    setActive(index);
    setCopyStatus("idle");
  }

  async function copyPrompt() {
    const id = ++sequence.current;
    try {
      await navigator.clipboard.writeText(example.prompt);
      if (id === sequence.current) setCopyStatus("copied");
    } catch {
      if (id === sequence.current) setCopyStatus("error");
    }
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="learn-review">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">Explore KovaGPT</p>
            <h1>Discover what you can do.</h1>
            <p className="lead">
              Find a little inspiration for the way you write, learn, work, and plan. Start with an
              example and make it your own.
            </p>
            <div className="actions">
              <a className="pill" href="#directory">
                Explore use cases <span aria-hidden="true">↓</span>
              </a>
              <Link className="pill secondary" to="/">
                Open KovaGPT <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        </section>
        <section aria-labelledby="directory-title" id="directory">
          <div className="section-head">
            <div>
              <h2 id="directory-title">Find a use case</h2>
              <p>Explore ideas for work, learning, and everyday life.</p>
            </div>
            <div className="search">
              <WorkflowIcon name="research" />
              <input
                aria-label="Search use cases"
                autoComplete="off"
                ref={search}
                placeholder="Search use cases"
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setExpanded(false);
                }}
              />
              <button
                aria-label="Clear search"
                className="clear"
                hidden={!query}
                type="button"
                onClick={() => {
                  setQuery("");
                  setExpanded(false);
                  search.current?.focus();
                }}
              >
                ×
              </button>
            </div>
          </div>
          <div aria-label="Use case categories" className="filters" role="group">
            {categories.map((name, index) => (
              <button
                type="button"
                className="filter"
                key={name}
                ref={index === 0 ? firstFilter : undefined}
                aria-pressed={category === name}
                onClick={() => {
                  setCategory(name);
                  setExpanded(false);
                }}
              >
                {name}
                <span className="filter-count" aria-hidden="true">
                  {name === "All" ? cards.length : cards.filter((card) => card[1] === name).length}
                </span>
              </button>
            ))}
          </div>
          <p className="count" role="status">
            {visibleCards.length < filtered.length
              ? `Showing ${visibleCards.length} of ${filtered.length} use cases`
              : `${filtered.length} ${filtered.length === 1 ? "use case" : "use cases"}`}
          </p>
          <div className="cards" id="learn-use-case-cards">
            {visibleCards.map(([title, group, summary, path, icon]) => (
              <Link className="use-card" key={path} to={path as never} preload="intent">
                <div className="card-art" aria-hidden="true">
                  <img
                    src={"/artwork/learn-card-" + icon + ".svg"}
                    alt=""
                    width={720}
                    height={300}
                    decoding="async"
                  />
                </div>
                <div className="card-body">
                  <div className="card-top">
                    <span className="card-category">{group}</span>
                    <span className="arrow" aria-hidden="true">
                      ↗
                    </span>
                  </div>
                  <h3>{title}</h3>
                  <p>{summary}</p>
                </div>
              </Link>
            ))}
          </div>
          {canExpand && (
            <div className="directory-actions">
              <button
                className="pill secondary"
                type="button"
                aria-controls="learn-use-case-cards"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? "Show less" : "Show all"}
              </button>
            </div>
          )}
          <section className="empty" hidden={filtered.length > 0}>
            <h3>No matching use cases</h3>
            <p>Try a different search or reset your filters to explore all available ideas.</p>
            <button
              className="pill secondary"
              type="button"
              onClick={() => {
                setCategory("All");
                setQuery("");
                setExpanded(false);
                firstFilter.current?.focus();
              }}
            >
              Reset filters
            </button>
          </section>
        </section>
        <section aria-labelledby="demo-title" className="demo">
          <div className="demo-header">
            <h2 id="demo-title">Try an example</h2>
            <p className="eyebrow">Illustrative workflows</p>
          </div>
          <div aria-label="Example workflows" className="tabs" role="group">
            {examples.map((item, index) => (
              <button
                type="button"
                className="tab"
                key={item.name}
                aria-pressed={index === active}
                onClick={() => selectExample(index)}
              >
                <WorkflowIcon name={item.icon} />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
          <div className="example">
            <article className="example-panel">
              <p className="eyebrow">Example prompt</p>
              <h3 id="ex-title">{example.title}</h3>
              <p className="prompt" id="ex-prompt">
                {example.prompt}
              </p>
              <div className="copyrow">
                <button className="copy" type="button" onClick={() => void copyPrompt()}>
                  <svg
                    aria-hidden="true"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    viewBox="0 0 24 24"
                  >
                    <rect height="12" rx="3" width="12" x="8" y="8" />
                    <path d="M16 5H7a3 3 0 0 0-3 3v9" />
                  </svg>
                  <span>
                    {copyStatus === "copied"
                      ? "Copied"
                      : copyStatus === "error"
                        ? "Try again"
                        : "Copy prompt"}
                  </span>
                </button>
                <span className="copy-status" role="status">
                  {copyStatus === "copied"
                    ? "Copied to clipboard"
                    : copyStatus === "error"
                      ? "Could not copy. Select the prompt manually."
                      : ""}
                </span>
              </div>
            </article>
            <article className="example-panel">
              <p className="eyebrow">Suggested approach</p>
              <ol className="approach" id="ex-approach">
                {example.approach.map((item, index) => (
                  <li key={item}>
                    <span className="num" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ol>
              <Link className="example-link" to={example.path as never} preload="intent">
                {example.link} <span aria-hidden="true">↗</span>
              </Link>
            </article>
          </div>
        </section>
        <section className="end">
          <div>
            <h2>Find your own way to use KovaGPT.</h2>
            <p>Start a conversation, or follow the guide to learn the basics.</p>
          </div>
          <div className="links">
            <Link className="pill" to="/">
              Open KovaGPT
            </Link>
            <Link className="pill secondary" to="/getting-started">
              Getting started
            </Link>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
