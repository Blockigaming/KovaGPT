import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { PUBLIC_WEBSITE_PAGE_BY_PATH, type WebsitePage } from "@/lib/public-website-catalog.mjs";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import "./about-page.css";
import "./features-directory.css";

const groups = [
  {
    title: "Think and learn",
    shortLabel: "Think & learn",
    slugs: ["chat", "reasoning", "search", "research"],
  },
  {
    title: "Create and communicate",
    shortLabel: "Create",
    slugs: ["images", "files", "code", "voice"],
  },
  {
    title: "Make it your workspace",
    shortLabel: "Workspace",
    slugs: ["projects", "library", "memory", "personalization"],
  },
  {
    title: "Work and automation",
    shortLabel: "Automation",
    slugs: ["agents", "cloud-browser", "scheduled-tasks", "connections"],
  },
  {
    title: "Access and control",
    shortLabel: "Access & control",
    slugs: ["temporary-chats", "shared-chats", "security", "mobile"],
  },
] as const;

const categories = [{ title: "All", shortLabel: "All" }, ...groups] as const;

const featureStories = [
  {
    label: "Explore",
    title: "Intelligence that moves ideas forward.",
    description: "Explore. Understand. Create. Keep going.",
    category: "All",
    position: "50% 50%",
  },
  {
    label: "Understand",
    title: "Make the unfamiliar feel clearer.",
    description: "Ask questions, examine ideas and work through the details.",
    category: "Think and learn",
    position: "0% 50%",
  },
  {
    label: "Create",
    title: "Give your ideas somewhere to grow.",
    description: "Explore images, writing, code and new ways to communicate.",
    category: "Create and communicate",
    position: "100% 50%",
  },
  {
    label: "Keep going",
    title: "Bring your work together.",
    description: "Keep context, projects and recurring work organized as your ideas develop.",
    category: "Make it your workspace",
    position: "25% 50%",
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
  const [category, setCategory] = useState<string>("All");
  const [story, setStory] = useState<{
    index: number;
    direction?: "forward" | "backward";
    awaitingClick?: boolean;
  }>({ index: 0 });
  const chapter = featureStories[story.index] ?? featureStories[0];
  const storyTabs = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const arrowPress = useRef<{
    target: HTMLButtonElement;
    id: number;
    x: number;
    y: number;
  } | null>(null);
  const handledTouch = useRef<HTMLButtonElement | null>(null);

  const selectChapter = (index: number, awaitingClick = false) => {
    setStory((current) => {
      if (index < 0 || index >= featureStories.length || index === current.index) return current;
      return { index, direction: index > current.index ? "forward" : "backward", awaitingClick };
    });
  };

  // A horizontal touch gesture can suppress the following synthesized click.
  // Activate an unmoved touch press directly, without duplicating native clicks.
  const arrowEvents = (delta: number, disabled: boolean) => ({
    // Setting HTML disabled during pointerup swallows Chrome's following click.
    // Keep the same button available to that event, but block further activation.
    "aria-disabled": disabled,
    disabled: disabled && !story.awaitingClick,
    tabIndex: disabled ? -1 : undefined,
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (disabled || !event.isPrimary) return;
      // WebKit can label the compatibility click after a touch as a mouse
      // click. A real mouse press has its own pointerdown, even on a hybrid.
      handledTouch.current = null;
      if (event.pointerType !== "touch") return;
      arrowPress.current = {
        target: event.currentTarget,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
    },
    onPointerCancel: () => {
      arrowPress.current = null;
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      const start = arrowPress.current;
      arrowPress.current = null;
      if (
        !start ||
        start.target !== event.currentTarget ||
        start.id !== event.pointerId ||
        disabled ||
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12
      )
        return;
      handledTouch.current = event.currentTarget;
      selectChapter(story.index + delta, true);
    },
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      const duplicate = event.detail !== 0 && handledTouch.current === event.currentTarget;
      handledTouch.current = null;
      if (duplicate || disabled) {
        // Firefox can deliver both events before the pointerup render commits.
        setStory((current) =>
          current.awaitingClick ? { ...current, awaitingClick: false } : current,
        );
        return;
      }
      selectChapter(story.index + delta);
    },
  });

  useEffect(() => {
    const rail = storyTabs.current;
    const active = rail?.querySelector('[aria-pressed="true"]');
    if (!rail || !active) return;
    const bounds = rail.getBoundingClientRect();
    const selected = active.getBoundingClientRect();
    if (selected.left < bounds.left) rail.scrollLeft += selected.left - bounds.left - 4;
    else if (selected.right > bounds.right) rail.scrollLeft += selected.right - bounds.right + 4;
  }, [story.index]);

  const browseCategory = (value: string) => {
    setCategory(value);
    setQuery("");
  };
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
  const matchingGroups = groups
    .filter((group) => category === "All" || group.title === category)
    .map((group) => ({
      ...group,
      entries: group.slugs.flatMap((slug) =>
        results.filter((entry) => entry.to === "/features/" + slug),
      ),
    }));
  const resultCount = matchingGroups.reduce((count, group) => count + group.entries.length, 0);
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
              <a
                className="public-action is-secondary"
                href="#feature-directory"
                onClick={() => browseCategory("All")}
              >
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
            <div className="feature-story-stage" aria-live="polite" aria-atomic="true">
              {featureStories.map((entry, index) => {
                const active = index === story.index;
                return (
                  <div
                    key={entry.label}
                    className={active ? "feature-story-content" : undefined}
                    data-direction={active ? story.direction : undefined}
                    aria-hidden={active ? undefined : true}
                  >
                    <h2 id={active ? "features-statement" : undefined}>{entry.title}</h2>
                    <p>{entry.description}</p>
                  </div>
                );
              })}
            </div>
            <div className="feature-story-nav" role="group" aria-label="Story navigation">
              <button
                type="button"
                className="feature-story-arrow"
                aria-label="Previous chapter"
                {...arrowEvents(-1, story.index === 0)}
              >
                <ChevronLeft aria-hidden="true" size={18} />
              </button>
              <div
                ref={storyTabs}
                className="feature-story-tabs"
                role="group"
                aria-label="Choose a chapter"
              >
                {featureStories.map((entry, index) => (
                  <button
                    key={entry.label}
                    type="button"
                    data-chapter={index}
                    aria-pressed={story.index === index}
                    onClick={() => selectChapter(index)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="feature-story-arrow"
                aria-label="Next chapter"
                {...arrowEvents(1, story.index === featureStories.length - 1)}
              >
                <ChevronRight aria-hidden="true" size={18} />
              </button>
            </div>
            <div className="feature-story-caption">
              <span data-chapter-count>
                {story.index + 1} / {featureStories.length}
              </span>
              <span>Swipe or drag the artwork</span>
              <a
                href="#feature-directory"
                data-chapter-browse
                onClick={() => browseCategory(chapter.category)}
              >
                Browse this chapter
              </a>
            </div>
          </div>
          <img
            className="feature-artwork feature-story-art"
            src="/images/features/ideas-in-motion.avif"
            alt=""
            width={1400}
            height={400}
            decoding="async"
            draggable={false}
            style={{ objectPosition: chapter.position }}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
              if (event.pointerType === "mouse") {
                event.currentTarget.setPointerCapture(event.pointerId);
              }
            }}
            onPointerCancel={() => {
              swipe.current = null;
            }}
            onPointerUp={(event) => {
              const start = swipe.current;
              swipe.current = null;
              if (!start || start.id !== event.pointerId) return;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
              const dx = event.clientX - start.x;
              const dy = event.clientY - start.y;
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                selectChapter(story.index + (dx < 0 ? 1 : -1));
              }
            }}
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
          <div
            className="feature-category-rail"
            role="group"
            aria-label="Filter features by category"
          >
            {categories.map((entry) => (
              <button
                type="button"
                key={entry.title}
                aria-label={entry.title}
                aria-pressed={category === entry.title}
                onClick={() => setCategory(entry.title)}
              >
                {entry.shortLabel}
              </button>
            ))}
          </div>
          <p className="feature-count" role="status" aria-live="polite">
            {resultCount} {resultCount === 1 ? "feature" : "features"}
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
          {!resultCount && (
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
