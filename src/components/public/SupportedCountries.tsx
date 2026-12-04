import { Globe, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import countries from "@/lib/public-countries.json";
import { PublicShell } from "./PublicShell";
import "./supported-countries.css";

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export function SupportedCountries() {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const q = normalize(query);
  const terms = q.split(/\s+/).filter(Boolean);
  const rank = (item: (typeof countries)[number]) => {
    const name = normalize(item.name);
    if (!q || name === q || normalize(item.code) === q) return 0;
    if (name.startsWith(q)) return 1;
    return name.includes(q) ? 2 : 3;
  };
  const matches = countries
    .filter((item) => {
      const text = normalize([item.name, item.code, ...item.aliases].join(" "));
      return terms.every((term) => text.includes(term));
    })
    .sort((a, b) => rank(a) - rank(b));
  const item = countries.find((country) => country.code === selected);

  function updateQuery(value: string) {
    setQuery(value);
    if (listRef.current) listRef.current.scrollTop = 0;
  }

  function clear() {
    updateQuery("");
    searchRef.current?.focus();
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="countries-main">
        <section className="countries-hero">
          <p className="countries-kicker">KovaGPT resources</p>
          <h1>Supported countries</h1>
          <p className="countries-intro">
            Check your country or region. A verified availability list has not yet been published.
          </p>
        </section>
        <section className="countries-workspace" aria-labelledby="lookup-title">
          <div className="countries-picker">
            <h2 id="lookup-title">Find your country or region</h2>
            <div className="countries-search" role="search">
              <Search size={21} strokeWidth={1.7} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search countries and regions"
                placeholder="Search countries and regions"
                autoComplete="off"
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") clear();
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    listRef.current?.querySelector("button")?.focus();
                  }
                }}
              />
              {query ? (
                <button type="button" aria-label="Clear search" onClick={clear}>
                  <X size={18} strokeWidth={1.8} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <div className="countries-listhead">
              <span role="status">
                {matches.length} {matches.length === 1 ? "result" : "results"}
              </span>
              <span>Country / region</span>
            </div>
            <div
              ref={listRef}
              className="countries-list"
              role="group"
              aria-label="Countries and regions"
              hidden={matches.length === 0}
            >
              {matches.map((country) => (
                <button
                  type="button"
                  key={country.code}
                  className="country-option"
                  aria-pressed={selected === country.code}
                  onClick={() => setSelected(country.code)}
                >
                  <span>{country.name}</span>
                  <span className="country-code">{country.code}</span>
                </button>
              ))}
            </div>
            {matches.length === 0 ? (
              <div className="countries-empty">
                <h3>No matching countries</h3>
                <p>Try another name or country code.</p>
                <button type="button" className="countries-pill secondary" onClick={clear}>
                  Clear search
                </button>
              </div>
            ) : null}
          </div>
          <div className="countries-result" aria-live="polite">
            <div className="countries-result-icon" aria-hidden="true">
              <Globe size={54} strokeWidth={1.2} />
            </div>
            <div>
              <p className="countries-result-kicker">
                {item ? "Availability information" : "Geographic availability"}
              </p>
              <h2>{item ? item.name : "Select a country or region"}</h2>
              <p>
                {item
                  ? "Availability has not yet been confirmed for this location. Contact support before subscribing or relying on a particular feature."
                  : "Choose a location to review its availability information. KovaGPT has not yet published a verified country-by-country support list."}
              </p>
            </div>
            <div className="countries-actions">
              <a className="countries-pill" href="/contact-support">
                Contact support <span aria-hidden="true">↗</span>
              </a>
              <a className="countries-pill secondary" href="/terms">
                View terms
              </a>
            </div>
          </div>
        </section>
        <section className="countries-guidance">
          <h2>What to know before getting started</h2>
          <div className="countries-info">
            <article>
              <h3>Access and accounts</h3>
              <p>
                Website access does not guarantee that every account or feature is available in a
                particular location.
              </p>
              <a href="/getting-started">
                Getting started <span aria-hidden="true">↗</span>
              </a>
            </article>
            <article>
              <h3>Plans and payments</h3>
              <p>Confirm applicable subscription and payment options before purchasing a plan.</p>
              <a href="/pricing">
                Explore plans <span aria-hidden="true">↗</span>
              </a>
            </article>
            <article>
              <h3>Questions about availability?</h3>
              <p>
                Contact support for information about your location and the feature you want to use.
              </p>
              <a href="/help">
                Visit the Help Center <span aria-hidden="true">↗</span>
              </a>
            </article>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
