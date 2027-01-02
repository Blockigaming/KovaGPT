import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import { EditorialCoverArt } from "./EditorialCoverArt";
import {
  EDITORIAL_CATEGORIES,
  EDITORIAL_DRAFTS,
  EDITORIAL_PAGE_SIZE,
  type EditorialCategory,
  type EditorialDraft,
} from "@/lib/editorial-drafts";
import { HOSTED_MODEL_MAP } from "@/lib/kova-foundation-models.mjs";
import "./editorial-archive.css";

const ARTICLE_MODELS: Partial<Record<number, string>> = {
  26: "kova-argon-4.6",
  27: "kova-neon-4.6",
  28: "kova-xenon-5",
};

const MODEL_LABELS: Record<number, string> = {
  26: "ARGON",
  27: "NEON",
  28: "XENON",
};

function EditorialCover({ item }: { item: EditorialDraft }) {
  const label = MODEL_LABELS[item.id];
  const privacy = item.id === 3;
  const treatment = label ? label.toLowerCase() : privacy ? "privacy" : "blend";
  return (
    <div
      className="editorial-cover"
      aria-hidden="true"
      data-cover-treatment={treatment}
      style={{ "--cover": item.cover } as CSSProperties}
    >
      <EditorialCoverArt articleId={item.id} />
      {label ? <span className="editorial-model">{label}</span> : null}
      {privacy ? (
        <svg className="editorial-lock" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <path
            className="editorial-shackle"
            d="M30 48V31a20 20 0 0 1 40 0v17"
            fill="none"
            stroke="currentColor"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          <rect x="19" y="45" width="62" height="46" rx="11" fill="currentColor" />
          <path
            className="editorial-keyhole"
            d="M50 58a6 6 0 0 0-3.5 10.9V77h7v-8.1A6 6 0 0 0 50 58Z"
            fill="#ace8da"
          />
        </svg>
      ) : null}
    </div>
  );
}

export function EditorialArchive({
  category,
  page,
  onCategory,
  onPage,
}: {
  category: EditorialCategory;
  page: number;
  onCategory: (category: EditorialCategory) => void;
  onPage: (page: number) => void;
}) {
  const items =
    category === "All"
      ? EDITORIAL_DRAFTS
      : EDITORIAL_DRAFTS.filter((item) => item.category === category);
  const pages = Math.max(1, Math.ceil(items.length / EDITORIAL_PAGE_SIZE));
  const current = Math.min(page, pages);
  const start = (current - 1) * EDITORIAL_PAGE_SIZE;
  const visible = items.slice(start, start + EDITORIAL_PAGE_SIZE);

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="editorial-archive">
        <h1>What’s new</h1>
        {current === 1 && (category === "All" || category === "Models") && (
          <a
            href="/modes#kova-xenon-6.2"
            style={{
              display: "block",
              marginBlock: "2rem",
              padding: "clamp(24px,6vw,72px)",
              borderRadius: 24,
              background: "linear-gradient(125deg,#082938,#135466 55%,#683c37)",
              color: "white",
              textDecoration: "none",
            }}
          >
            <span>Featured · Models</span>
            <strong
              style={{
                display: "block",
                fontSize: "clamp(28px,5vw,60px)",
                lineHeight: 1.1,
                letterSpacing: "-.045em",
                marginBlock: "1rem",
              }}
            >
              Introducing Xenon 6.2
            </strong>
            <span>Read the article →</span>
          </a>
        )}
        <div className="editorial-toolbar">
          <div className="editorial-filters" role="group" aria-label="Article categories">
            {EDITORIAL_CATEGORIES.map((entry) => (
              <button
                key={entry}
                type="button"
                className="editorial-filter"
                aria-pressed={entry === category}
                onClick={() => onCategory(entry)}
              >
                {entry}
              </button>
            ))}
          </div>
          <span className="editorial-count" role="status">
            {items.length} {items.length === 1 ? "article" : "articles"}
          </span>
        </div>
        <div className="editorial-grid">
          {visible.map((item) => (
            <article className="editorial-cell" key={item.slug}>
              <Link
                to="/$section/$articleSlug"
                params={{ section: "changelog", articleSlug: item.slug }}
                className="editorial-card"
              >
                <EditorialCover item={item} />
                <h2>{item.title}</h2>
                <div className="editorial-meta">
                  <span>{item.category}</span>
                  <span>Draft</span>
                </div>
              </Link>
            </article>
          ))}
        </div>
        <nav className="editorial-pagination" aria-label="Article pages">
          <button
            type="button"
            className="editorial-page-arrow"
            disabled={current === 1}
            aria-label="Previous page"
            onClick={() => onPage(current - 1)}
          >
            ‹
          </button>
          {Array.from({ length: pages }, (_, index) => (
            <button
              key={index}
              type="button"
              aria-label={`Page ${index + 1}`}
              aria-current={index + 1 === current ? "page" : undefined}
              onClick={() => onPage(index + 1)}
            >
              {index + 1}
            </button>
          ))}
          <button
            type="button"
            className="editorial-page-arrow"
            disabled={current === pages}
            aria-label="Next page"
            onClick={() => onPage(current + 1)}
          >
            ›
          </button>
        </nav>
        <p className="editorial-page-note">
          Showing {items.length ? start + 1 : 0}–
          {Math.min(start + EDITORIAL_PAGE_SIZE, items.length)} of {items.length} articles
        </p>
      </main>
    </PublicShell>
  );
}

export function EditorialArticle({ item }: { item: EditorialDraft }) {
  const model = ARTICLE_MODELS[item.id];
  const index = EDITORIAL_DRAFTS.findIndex((draft) => draft.slug === item.slug);
  const page = Math.floor(Math.max(0, index) / EDITORIAL_PAGE_SIZE) + 1;
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="editorial-archive">
        <article className="editorial-reader">
          <Link to="/changelog" search={{ category: "All", page }} className="editorial-back">
            ← Back to what’s new
          </Link>
          <div className="editorial-meta">
            <span>{item.category}</span>
            <span>Unpublished draft</span>
          </div>
          <h1>{item.title}</h1>
          {model && (
            <p>
              Powered by OpenAI <code>{HOSTED_MODEL_MAP[model]}</code> ·{" "}
              <a href={`/modes#${model}`}>Explore the model and charts ↗</a>
            </p>
          )}
          <p className="editorial-dek">{item.description}</p>
          <EditorialCover item={item} />
          <div className="editorial-body">
            {item.body.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
          <div className="editorial-related">
            <Link to={item.relatedPath as never}>Explore related KovaGPT information ↗</Link>
          </div>
          <p className="editorial-note">Editorial draft; not a release announcement.</p>
        </article>
      </main>
    </PublicShell>
  );
}
