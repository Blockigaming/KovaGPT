import "./legal-directory.css";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { PUBLIC_WEBSITE_PAGE_BY_PATH, type WebsitePage } from "@/lib/public-website-catalog.mjs";
import { PublicShell } from "./PublicShell";

const publishedDocuments: Readonly<Record<string, string>> = {
  "/legal/terms": "/terms",
  "/legal/privacy": "/privacy",
  "/legal/refunds": "/refund",
};

// Keep short directory descriptions useful and visually balanced. The source
// policy documents and their metadata are not changed by these summaries.
const directoryDescriptions: Readonly<Record<string, string>> = {
  "/legal/terms": "Read the current KovaGPT terms, including rules for using the service.",
  "/legal/refunds": "Review the published refund policy for billing issues and refund requests.",
  "/legal/acceptable-use":
    "Review acceptable-use guidance and the current rules for using KovaGPT.",
};

function directoryEntries(item: WebsitePage) {
  return item.related.map((entry) => ({
    title: entry.label,
    to: publishedDocuments[entry.to] ?? entry.to,
    description:
      directoryDescriptions[entry.to] ??
      PUBLIC_WEBSITE_PAGE_BY_PATH.get(entry.to)?.description ??
      "",
    published: Boolean(publishedDocuments[entry.to]),
  }));
}

export function LegalDirectory({ item }: { item: WebsitePage }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const entries = directoryEntries(item);
  const results = entries.filter((entry) => {
    const searchable = (entry.title + " " + entry.description).toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  return (
    <PublicShell fullWidthHeader decorativeMotion={false}>
      <main id="main-content" tabIndex={-1} className="kova-legal-directory min-w-0 flex-1">
        <header className="kova-legal-directory-hero">
          <h1>{item.title}</h1>
          <p>Find KovaGPT's published policies and information about using the service.</p>
          <div className="kova-legal-directory-search">
            <Search className="kova-legal-search-icon" aria-hidden="true" />
            <input
              ref={search}
              type="search"
              aria-label="Search policies"
              placeholder="Search policies..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  clear();
                }
              }}
              autoComplete="off"
            />
            {query && (
              <button type="button" aria-label="Clear policy search" onClick={clear}>
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
        </header>

        <div className="kova-legal-directory-content">
          <p className="kova-legal-directory-count" role="status" aria-live="polite">
            {results.length} {results.length === 1 ? "result" : "results"}
          </p>
          {(
            [
              {
                published: true,
                title: "Published policies",
                description: "Read the current governing documents.",
              },
              {
                published: false,
                title: "Policy guidance",
                description:
                  "Additional information and links to the relevant published policies. These guides do not change the terms.",
              },
            ] as const
          ).map((group) => {
            const matching = results.filter((entry) => entry.published === group.published);
            if (!matching.length) return null;
            const id = group.published ? "published-policies" : "policy-guidance";
            return (
              <section key={id} aria-labelledby={id} className="kova-legal-directory-group">
                <h2 id={id}>{group.title}</h2>
                <p className="kova-legal-directory-description">{group.description}</p>
                <ul>
                  {matching.map((entry) => (
                    <li key={entry.to}>
                      <Link to={entry.to as never} className="kova-legal-directory-link">
                        <span className="min-w-0">
                          <strong>{entry.title}</strong>
                          <span className="kova-legal-entry-description">{entry.description}</span>
                        </span>
                        <ArrowRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {!results.length && (
            <section className="kova-legal-directory-empty">
              <h2>No matching policies</h2>
              <p>Try another search or browse all policies.</p>
              <button type="button" onClick={clear}>
                Clear search
              </button>
            </section>
          )}
          <section className="kova-legal-directory-support" aria-labelledby="legal-support-heading">
            <div>
              <h2 id="legal-support-heading">Have a question?</h2>
              <p>
                Contact KovaGPT Support for help locating or understanding the current policies.
              </p>
            </div>
            <Link to="/contact-support">
              Contact support <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </section>
        </div>
      </main>
    </PublicShell>
  );
}
