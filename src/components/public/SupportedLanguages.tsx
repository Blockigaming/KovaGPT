import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { WEBSITE_LANGUAGES } from "@/lib/website-languages";
import type { SupportedLocale } from "@/lib/locales";
import { PublicShell } from "./PublicShell";
import "./supported-languages.css";

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export function SupportedLanguages() {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SupportedLocale>("en");
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const matches = WEBSITE_LANGUAGES.filter((item) =>
    normalize([item.name, item.native, item.code].join(" ")).includes(normalize(query)),
  );
  const item = WEBSITE_LANGUAGES.find((language) => language.code === selected)!;

  function clear() {
    setQuery("");
    searchRef.current?.focus();
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="lang-main">
        <section className="lang-hero">
          <p className="lang-kicker">KovaGPT resources</p>
          <h1>Supported languages</h1>
          <p className="lang-intro">
            Explore KovaGPT in your language. Find available website translations and learn about
            multilingual conversations.
          </p>
        </section>
        <section className="lang-workspace" aria-labelledby="lang-heading">
          <div className="lang-choices">
            <div className="lang-heading">
              <h2 id="lang-heading">Website languages</h2>
              <span role="status">
                {matches.length} {matches.length === 1 ? "language" : "languages"}
              </span>
            </div>
            <div className="lang-search" role="search">
              <Search size={20} strokeWidth={1.7} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search languages"
                placeholder="Find your language"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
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
            <div
              ref={listRef}
              className="lang-list"
              role="group"
              aria-label="Website languages"
              hidden={matches.length === 0}
            >
              {matches.map((language) => (
                <button
                  type="button"
                  key={language.code}
                  className="lang-option"
                  aria-pressed={language.code === selected}
                  onClick={() => setSelected(language.code)}
                >
                  <span>{language.name}</span>
                  <span className="lang-native" lang={language.code} dir="auto">
                    {language.native}
                  </span>
                </button>
              ))}
            </div>
            {matches.length === 0 ? (
              <div className="lang-empty">
                <h3>No matching languages</h3>
                <p>Try a language name or code.</p>
                <button type="button" className="lang-pill secondary" onClick={clear}>
                  Clear search
                </button>
              </div>
            ) : null}
          </div>
          <div className="lang-preview">
            <div className="lang-preview-top">
              <span>Website preview</span>
              <span id="lang-preview-name">{item.name}</span>
            </div>
            <div className="lang-art" lang={item.code} aria-hidden="true">
              <span>{item.glyph}</span>
            </div>
            <div id="lang-localized" lang={item.code} dir={item.direction} aria-live="polite">
              <span className="lang-product">{item.product}</span>
              <h2 id="lang-title">{item.title}</h2>
              <p id="lang-description">{item.description}</p>
              <a className="lang-pill" href={item.path} id="lang-visit">
                {item.open} <span aria-hidden="true">↗</span>
              </a>
            </div>
            <p className="lang-preview-note">
              Preview of localized website copy, not a full application language setting.
            </p>
          </div>
        </section>
        <section className="lang-guide">
          <h2>Make the most of KovaGPT in your language</h2>
          <div className="lang-info">
            <article>
              <h3>Website and interface</h3>
              <p>
                These eight languages have localized website copy. Other pages and application
                controls may still appear in English.
              </p>
              <a href="/resources/faq">Read the FAQ ↗</a>
            </article>
            <article>
              <h3>Conversations and translation</h3>
              <p>
                Specify the language, audience and regional wording you prefer when chatting. Review
                translations and important details for accuracy.
              </p>
              <a href="/use-cases">Explore KovaGPT ↗</a>
            </article>
            <article>
              <h3>Need help in your language?</h3>
              <p>Ask support about a particular language, feature or accessibility requirement.</p>
              <a href="/contact-support">Contact support ↗</a>
            </article>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
