import { Link } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { PUBLIC_WEBSITE_PAGE_BY_PATH, type WebsitePage } from "@/lib/public-website-catalog.mjs";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import "./about-page.css";
import "./features-directory.css";

const groups = [
  {
    title: "Think and learn",
    slugs: ["chat", "reasoning", "search", "research"],
  },
  {
    title: "Create and communicate",
    slugs: ["images", "files", "code", "voice"],
  },
  {
    title: "Make it your workspace",
    slugs: ["projects", "library", "memory", "personalization"],
  },
  {
    title: "Work and automation",
    slugs: ["agents", "cloud-browser", "scheduled-tasks", "connections"],
  },
  {
    title: "Access and control",
    slugs: ["temporary-chats", "shared-chats", "security", "mobile"],
  },
] as const;

// Directory summaries only: the destination guides retain their original copy.
const balancedDescriptions: Readonly<Record<string, string>> = {
  "/features/chat":
    "Start with a question, explore new ideas and build toward a clear answer you can use.",
  "/features/reasoning":
    "Work through complex questions with deeper reasoning, clear steps and thoughtful comparisons.",
  "/features/research":
    "Turn a broad question into a focused investigation, then review findings against their sources.",
  "/features/library":
    "Find and organize saved chats, files and creations, and revisit your work whenever you need it.",
};

export function FeaturesDirectory({ item }: { item: WebsitePage }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const entries = item.related.map((entry) => ({
    ...entry,
    description:
      balancedDescriptions[entry.to] ??
      PUBLIC_WEBSITE_PAGE_BY_PATH.get(entry.to)?.description ??
      "",
  }));
  const results = entries.filter((entry) =>
    terms.every((term) => (entry.label + " " + entry.description).toLowerCase().includes(term)),
  );
  const matchingGroups = groups.map((group) => ({
    ...group,
    entries: group.slugs.flatMap((slug) =>
      results.filter((entry) => entry.to === "/features/" + slug),
    ),
  }));
  const clear = () => {
    setQuery("");
    search.current?.focus();
  };

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about public-features">
        <section className="about-intro" aria-labelledby="features-title">
          <p className="about-kicker">Explore KovaGPT</p>
          <h1 id="features-title">Features</h1>
          <p className="about-lead">
            Discover new ways to think, create and work with intelligence.
          </p>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="features-vision">
          <div className="about-editorial-copy">
            <h2 id="features-vision">More possibilities. One workspace.</h2>
            <p>
              From your first question to your next big idea, explore tools for conversation,
              learning, creative work and everyday productivity.
            </p>
            <p>
              Find the right capability for the task, with availability and access described in each
              feature guide.
            </p>
            <div className="about-actions">
              <PublicAction to="/">Open KovaGPT</PublicAction>
              <a className="public-action is-secondary" href="#feature-directory">
                Explore all features
              </a>
            </div>
          </div>
          <img
            className="feature-artwork"
            src="/images/features/ink-circle.avif"
            alt=""
            width={640}
            height={470}
            decoding="async"
          />
        </section>
        <section className="about-statement" aria-labelledby="features-statement">
          <div className="about-statement-copy">
            <h2 id="features-statement">Intelligence that moves ideas forward.</h2>
            <p>Explore. Understand. Create. Keep going.</p>
          </div>
          <img
            className="feature-artwork"
            src="/images/features/color-field.avif"
            alt=""
            width={960}
            height={275}
            decoding="async"
          />
        </section>
        <section
          className="feature-directory about-principles"
          id="feature-directory"
          aria-labelledby="feature-directory-title"
          tabIndex={-1}
        >
          <div className="about-section-heading">
            <div>
              <h2 id="feature-directory-title">Explore our capabilities</h2>
              <p className="feature-directory-description">
                Find a feature and learn what it can do.
              </p>
            </div>
            <div className="feature-search">
              <Search aria-hidden="true" size={19} />
              <input
                ref={search}
                type="search"
                aria-label="Search features"
                placeholder="Search features..."
                value={query}
                autoComplete="off"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && query) {
                    event.preventDefault();
                    clear();
                  }
                }}
              />
              {query && (
                <button type="button" aria-label="Clear feature search" onClick={clear}>
                  <X aria-hidden="true" size={18} />
                </button>
              )}
            </div>
          </div>
          <p className="feature-count" role="status" aria-live="polite">
            {results.length} {results.length === 1 ? "feature" : "features"}
          </p>
          <div className="feature-groups">
            {matchingGroups
              .filter((group) => group.entries.length > 0)
              .map((group) => (
                <section className="feature-group" key={group.title} aria-label={group.title}>
                  <h3>{group.title}</h3>
                  <div className="feature-entries">
                    {group.entries.map((entry) => (
                      <Link className="feature-entry" to={entry.to as never} key={entry.to}>
                        <strong>{entry.label}</strong>
                        <span>{entry.description}</span>
                      </Link>
                    ))}
                  </div>
                </section>
              ))}
          </div>
          {!results.length && (
            <div className="feature-empty">
              <h3>No matching features</h3>
              <p>Try another search or browse all capabilities.</p>
              <button type="button" className="public-action" onClick={clear}>
                Clear search
              </button>
            </div>
          )}
        </section>
        <section className="about-editorial about-structure" aria-labelledby="features-control">
          <img
            className="feature-artwork"
            src="/images/features/pigment-bloom.avif"
            alt=""
            width={640}
            height={476}
            decoding="async"
          />
          <div className="about-editorial-copy">
            <h2 id="features-control">Your work. Your choices.</h2>
            <p>
              Review permissions, privacy options and feature limitations before sharing sensitive
              information or relying on an important result.
            </p>
            <div className="about-actions">
              <PublicAction to="/data-controls" secondary>
                Data controls
              </PublicAction>
              <PublicAction to="/help" secondary>
                Help Center
              </PublicAction>
            </div>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
