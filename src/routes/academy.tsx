import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PublicShell } from "@/components/public/PublicShell";
import "@/components/public/academy-articles.css";
import { PUBLIC_ACADEMY_PAGES } from "@/lib/public-academy-content";

const academy = {
  title: "KovaGPT Academy",
  eyebrow: "Learning hub",
  description:
    "Build practical AI skills with original KovaGPT guidance and responsible-use boundaries.",
  summary:
    "Start with the product basics, practice on low-risk work, and learn how to verify output before using AI in consequential workflows.",
  sections: [
    {
      title: "Learn by doing",
      body: "Begin with a clear task, provide only necessary context, compare the result with your source material, and revise with specific feedback.",
    },
    {
      title: "Use judgment",
      body: "Treat generated content as a draft. Sensitive, regulated, financial, legal, medical, and safety-critical decisions need qualified review.",
    },
    {
      title: "Respect data boundaries",
      body: "Do not upload secrets or personal information that the task does not require. Follow your organization's approved tools and retention rules.",
    },
  ],
} as const;

export const Route = createFileRoute("/academy")({
  head: () => ({
    meta: [
      { title: `${academy.title} | KovaGPT` },
      { name: "description", content: academy.description },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: `${academy.title} | KovaGPT` },
      { property: "og:description", content: academy.description },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://kovagpt.com/og/writer.jpg" },
    ],
    links: [{ rel: "canonical", href: "https://kovagpt.com/academy" }],
  }),
  component: AcademyPage,
});

const SCROLL_RATIO = 2;

function AcademyPage() {
  const sectionRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const moveRef = useRef<(left: number) => void>(() => {});
  const [position, setPosition] = useState({ left: 0, max: 0 });

  useEffect(() => {
    const section = sectionRef.current;
    const panel = panelRef.current;
    const rail = railRef.current;
    const spacer = spacerRef.current;
    if (!section || !panel || !rail || !spacer) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let pinned = false;
    let drivenLeft = rail.scrollLeft;
    const maxLeft = () => Math.max(0, rail.scrollWidth - rail.clientWidth);
    const pinTop = () => Number.parseFloat(getComputedStyle(panel).top) || 0;
    const startY = () => window.scrollY + section.getBoundingClientRect().top - pinTop();
    const clampLeft = (left: number) => Math.min(maxLeft(), Math.max(0, left));
    const publish = () => {
      const left = Math.round(rail.scrollLeft);
      const max = maxLeft();
      setPosition((current) =>
        current.left === left && current.max === max ? current : { left, max },
      );
    };
    const update = () => {
      if (pinned) {
        const left = clampLeft((window.scrollY - startY()) * SCROLL_RATIO);
        if (Math.abs(rail.scrollLeft - left) > 1) rail.scrollLeft = left;
        drivenLeft = rail.scrollLeft;
      }
      publish();
    };
    const move = (left: number) => {
      const next = clampLeft(left);
      if (pinned) {
        window.scrollTo({ top: startY() + next / SCROLL_RATIO, behavior: "instant" });
        update();
      } else {
        rail.scrollLeft = next;
        publish();
      }
    };
    moveRef.current = move;
    const measure = () => {
      const max = maxLeft();
      pinned =
        !motion.matches && max > 1 && panel.offsetHeight + pinTop() + 8 <= window.innerHeight;
      section.dataset.pinned = String(pinned);
      spacer.style.height = pinned ? Math.ceil(max / SCROLL_RATIO) + "px" : "0px";
      update();
    };
    const onRailScroll = () => {
      // A native horizontal swipe, scrollbar drag, or focus scroll must keep
      // the document at the matching point in the sticky article sequence.
      if (pinned && Math.abs(rail.scrollLeft - drivenLeft) > 1) move(rail.scrollLeft);
      else publish();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(rail);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", measure);
    rail.addEventListener("scroll", onRailScroll, { passive: true });
    motion.addEventListener("change", measure);
    measure();

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", measure);
      rail.removeEventListener("scroll", onRailScroll);
      motion.removeEventListener("change", measure);
      moveRef.current = () => {};
      delete section.dataset.pinned;
      spacer.style.height = "0px";
    };
  }, []);

  const step = (direction: number) => {
    const rail = railRef.current;
    if (rail) moveRef.current(rail.scrollLeft + direction * rail.clientWidth * 0.85);
  };

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="academy-landing">
        <section className="academy-hero">
          <p className="academy-kicker">{academy.eyebrow}</p>
          <h1>{academy.title}</h1>
          <p className="academy-intro">{academy.summary}</p>
          <Link className="academy-start" data-public-primary to="/academy/ai-fundamentals">
            Start Academy guides <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
        <section ref={sectionRef} className="academy-sequence" aria-labelledby="academy-guides">
          <div ref={panelRef} className="academy-panel">
            <div className="academy-panel-head">
              <div>
                <h2 id="academy-guides">Explore the guides</h2>
                <p className="academy-scroll-hint">
                  Scroll to explore all {PUBLIC_ACADEMY_PAGES.length} articles.
                </p>
              </div>
              <div className="academy-controls">
                <a href="#academy-principles">Skip articles</a>
                <button
                  type="button"
                  aria-label="Previous articles"
                  disabled={position.left <= 1}
                  onClick={() => step(-1)}
                >
                  <ArrowLeft size={20} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Next articles"
                  disabled={position.max - position.left <= 1}
                  onClick={() => step(1)}
                >
                  <ArrowRight size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div
              ref={railRef}
              className="academy-rail"
              aria-label="Academy articles"
              onFocusCapture={(event) => {
                const rail = railRef.current;
                const link = event.target.closest<HTMLElement>("[data-academy-article]");
                if (!rail || !link) return;
                const bounds = rail.getBoundingClientRect();
                const item = link.getBoundingClientRect();
                if (item.left < bounds.left || item.right > bounds.right) {
                  moveRef.current(rail.scrollLeft + item.left - bounds.left - 16);
                }
              }}
            >
              {PUBLIC_ACADEMY_PAGES.map((page, index) => (
                <article className="academy-article" key={page.slug}>
                  <Link
                    to={`/academy/${page.slug}` as never}
                    data-academy-article
                    aria-labelledby={`academy-article-${index}`}
                  >
                    <span className="academy-cover" aria-hidden="true">
                      <span>KOVA / ACADEMY</span>
                      <strong>{String(index + 1).padStart(2, "0")}</strong>
                    </span>
                    <span className="academy-article-kicker">Academy guide</span>
                    <h3 id={`academy-article-${index}`}>{page.title}</h3>
                    <p>{page.summary}</p>
                    <span className="academy-read">
                      Read article <ArrowRight size={16} aria-hidden="true" />
                    </span>
                  </Link>
                </article>
              ))}
            </div>
            <div className="academy-progress" aria-hidden="true">
              <span
                style={{
                  width: position.max ? `${(position.left / position.max) * 100}%` : "100%",
                }}
              />
            </div>
          </div>
          <div ref={spacerRef} aria-hidden="true" />
        </section>
        <section className="academy-principles" id="academy-principles">
          <h2>Learn with purpose</h2>
          <div>
            {academy.sections.map((section) => (
              <article key={section.title}>
                <h3>{section.title}</h3>
                <p>{section.body}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
