import { useEffect, useRef, useState, type ReactNode } from "react";

export type LegalDocSection = Readonly<{ id: string; label: string }>;

/**
 * Shared composition for long legal documents (Terms, Privacy).
 * Reference register: OpenAI legal pages — quiet oversized hero, sticky
 * numbered table of contents on desktop, anchored sections, monochrome only.
 */
export function LegalDocHero({
  eyebrow,
  title,
  meta,
  description,
}: {
  eyebrow: string;
  title: string;
  meta?: string;
  description?: string;
}) {
  return (
    <header data-ui-reference="chatgpt-legal-document" className="legal-hero px-5 sm:px-6">
      <p className="legal-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {meta ? <p className="legal-hero-meta">{meta}</p> : null}
      {description ? <p className="legal-hero-lede">{description}</p> : null}
    </header>
  );
}

function LegalTocList({
  sections,
  activeId,
  onSelect,
}: {
  sections: readonly LegalDocSection[];
  activeId: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <ol className="legal-toc-list" style={{ listStyle: "none" }}>
      {sections.map((section, index) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            data-active={activeId === section.id || undefined}
            aria-current={activeId === section.id ? "location" : undefined}
            onClick={(event) => {
              if (
                event.button === 0 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey
              )
                onSelect?.(section.id);
            }}
          >
            <span className="legal-toc-index shrink-0" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="legal-toc-label">{section.label}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

export function LegalDoc({
  sections,
  children,
  trackSectionOnScroll = true,
}: {
  sections: readonly LegalDocSection[];
  children: ReactNode;
  trackSectionOnScroll?: boolean;
}) {
  const [activeId, setActiveId] = useState<string | null>(sections[0]?.id ?? null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const mobileTocRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!trackSectionOnScroll) {
      const update = () => {
        const section = sections.find((item) => `#${item.id}` === window.location.hash);
        setActiveId(section?.id ?? sections[0]?.id ?? null);
      };
      update();
      window.addEventListener("hashchange", update);
      return () => window.removeEventListener("hashchange", update);
    }
    const root = bodyRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-legal-section]"));
    if (!targets.length) return;

    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
          else visible.delete(entry.target.id);
        }
        if (!visible.size) return;
        let top = Number.POSITIVE_INFINITY;
        for (const value of visible.values()) top = Math.min(top, value);
        const match = targets.find((target) => visible.get(target.id) === top);
        if (match) setActiveId(match.id);
      },
      { rootMargin: "0px 0px -55% 0px", threshold: 0 },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [sections, trackSectionOnScroll]);

  return (
    <div
      data-ui-reference="chatgpt-legal-document"
      className="legal-doc mx-auto w-full max-w-6xl px-5 sm:px-6"
    >
      <details ref={mobileTocRef} className="legal-toc-mobile">
        <summary>
          <span>On this page</span>
          <span aria-hidden="true" className="legal-toc-toggle">
            +
          </span>
        </summary>
        <nav aria-label="Page sections">
          <LegalTocList
            sections={sections}
            activeId={activeId}
            onSelect={(id) => {
              setActiveId(id);
              if (mobileTocRef.current) mobileTocRef.current.open = false;
            }}
          />
        </nav>
      </details>

      <div className="legal-layout mt-8 lg:mt-0">
        <aside className="legal-toc-aside">
          <p className="legal-toc-title">On this page</p>
          <nav aria-label="Page sections">
            <LegalTocList sections={sections} activeId={activeId} onSelect={setActiveId} />
          </nav>
        </aside>
        <div className="legal-body [&_p+p]:mt-5" ref={bodyRef}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function LegalDocEndnote({ children }: { children: ReactNode }) {
  return (
    <footer className="legal-endnote px-5 sm:px-6">
      <span className="legal-endnote-links">{children}</span>
      <a href="#main-content">Back to top</a>
    </footer>
  );
}
