import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import groups from "@/lib/public-faq.json";
import { PublicShell } from "./PublicShell";
import "./public-faq.css";

const ALL = "All questions";
const total = groups.reduce((count, group) => count + group.questions.length, 0);

export function PublicFaqDirectory() {
  const [category, setCategory] = useState(ALL);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = groups
    .filter((group) => category === ALL || group.category === category)
    .map((group) => ({
      ...group,
      questions: group.questions.filter((item) => {
        const text = [group.category, item.question, item.answer].join(" ").toLowerCase();
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((group) => group.questions.length > 0);
  const shown = visible.flatMap((group) => group.questions);
  const topics = [
    { category: ALL, count: total },
    ...groups.map((group) => ({ category: group.category, count: group.questions.length })),
  ];

  function setShown(open: boolean) {
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const item of shown) {
        if (open) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  }

  function toggle(id: number) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSearch(resetCategory = false) {
    setQuery("");
    if (resetCategory) setCategory(ALL);
    searchRef.current?.focus();
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="kova-faq-main">
        <section className="kova-faq-hero">
          <p className="kova-faq-kicker">KovaGPT resources</p>
          <h1>Frequently asked questions</h1>
          <p className="kova-faq-intro">
            Find answers about getting started, plans, features, privacy and more.
          </p>
          <div className="kova-faq-search" role="search">
            <Search size={21} strokeWidth={1.7} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search frequently asked questions"
              placeholder="Search questions"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") clearSearch();
              }}
            />
            {query ? (
              <button
                type="button"
                className="kova-faq-clear"
                aria-label="Clear search"
                onClick={() => clearSearch()}
              >
                <X size={18} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </section>
        <div className="kova-faq-content">
          <aside className="kova-faq-sidebar">
            <h2>Browse topics</h2>
            <div className="kova-faq-cats" role="group" aria-label="Question categories">
              {topics.map((topic) => (
                <button
                  type="button"
                  key={topic.category}
                  className="kova-faq-category"
                  aria-pressed={category === topic.category}
                  onClick={() => setCategory(topic.category)}
                >
                  <span>{topic.category}</span>
                  <span className="kova-faq-num">{topic.count}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="kova-faq-results" aria-labelledby="faq-results-title">
            <div className="kova-faq-top">
              <h2 id="faq-results-title">{category}</h2>
              <div className="kova-faq-tools">
                <button
                  type="button"
                  disabled={!shown.some((item) => !expanded.has(item.id))}
                  onClick={() => setShown(true)}
                >
                  Expand all
                </button>
                <button
                  type="button"
                  disabled={!shown.some((item) => expanded.has(item.id))}
                  onClick={() => setShown(false)}
                >
                  Collapse all
                </button>
              </div>
            </div>
            <p className="kova-faq-count" role="status">
              {shown.length} {shown.length === 1 ? "question" : "questions"}
            </p>
            {visible.map((group) => (
              <section className="kova-faq-group" key={group.category}>
                <h3>{group.category}</h3>
                {group.questions.map((item) => (
                  <details className="kova-faq-row" key={item.id} open={expanded.has(item.id)}>
                    <summary
                      onClick={(event) => {
                        event.preventDefault();
                        toggle(item.id);
                      }}
                    >
                      <span className="kova-faq-question">{item.question}</span>
                      <span className="kova-faq-plus" aria-hidden="true" />
                    </summary>
                    <div className="kova-faq-answer">
                      <p>{item.answer}</p>
                      <a href={item.href}>
                        {item.label} <span aria-hidden="true">↗</span>
                      </a>
                    </div>
                  </details>
                ))}
              </section>
            ))}
            {shown.length === 0 ? (
              <div className="kova-faq-empty">
                <h3>No matching questions</h3>
                <p>Try a different keyword or search across all topics.</p>
                <button type="button" className="kova-faq-pill" onClick={() => clearSearch(true)}>
                  Clear filters
                </button>
              </div>
            ) : null}
          </section>
        </div>
        <section className="kova-faq-support">
          <div>
            <h2>Still have a question?</h2>
            <p>Explore the Help Center or contact our support team.</p>
          </div>
          <div className="kova-faq-actions">
            <a className="kova-faq-pill" href="/help">
              Help Center
            </a>
            <a className="kova-faq-pill kova-faq-secondary" href="/contact-support">
              Contact support
            </a>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
