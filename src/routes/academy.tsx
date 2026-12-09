import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PublicShell } from "@/components/public/PublicShell";
import { AcademyCover } from "@/components/public/AcademyCover";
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
const INITIAL_ARTICLE_COUNT = 15;
const startAcademy = {
  label: "Start Academy guides",
  to: "/academy/ai-fundamentals",
} as const;

function AcademyPage() {
  const sectionRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const [showMore, setShowMore] = useState(false);
  const moveRef = useRef<(left: number) => void>(() => {});
  const [position, setPosition] = useState({ left: 0, max: 0 });

  useEffect(() => {
    const section = sectionRef.current;
    const panel = panelRef.current;
    const rail = railRef.current;
    if (!section || !panel || !rail) return;
    const shell = section.closest<HTMLElement>("[data-public-shell]");
    const header = shell?.querySelector<HTMLElement>(".kova-public-header");
    const principles = shell?.querySelector<HTMLElement>(".academy-principles");
    const footer = shell?.querySelector<HTMLElement>("footer");
    const skip = panel.querySelector<HTMLAnchorElement>('a[href="#academy-principles"]');
    const bar = panel.querySelector<HTMLElement>(".academy-progress span");
    if (!shell || !principles || !bar) return;
    const layers = [section, principles, ...(footer ? [footer] : [])];
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const desktop = window.matchMedia("(min-width: 768px), (hover: hover) and (pointer: fine)");
    let pinned = false;
    let distance = 0;
    let start = 0;
    let max = 0;
    let driven = 0;
    let shift = 0;
    let frame = 0;
    let measureFrame = 0;
    let nativeAnimations: Animation[] = [];
    let nativeShift = false;
    let lastLeft = -1;
    let lastMax = -1;
    let lastEdge = "";
    const clampLeft = (left: number) => Math.max(0, Math.min(max, left));
    const headerHeight = () => header?.getBoundingClientRect().height || 65;

    // Keep the rail and progress updates out of React's per-frame rendering.
    const publish = (left: number) => {
      const edge = `${left <= 1}:${max - left <= 1}`;
      if (edge !== lastEdge || max !== lastMax) {
        lastEdge = edge;
        lastMax = max;
        setPosition({ left, max });
      }
      if (left !== lastLeft) {
        lastLeft = left;
        bar.style.transform = `scaleX(${max ? left / max : 1})`;
      }
    };
    const applyShift = (value: number) => {
      if (value === shift) return;
      shift = value;
      if (!nativeShift) {
        for (const layer of layers) layer.style.transform = `translate3d(0,${value}px,0)`;
      }
    };
    const render = () => {
      frame = 0;
      if (pinned) {
        const traveled = Math.max(0, Math.min(distance, window.scrollY - start));
        applyShift(traveled);
        const target = clampLeft(traveled * SCROLL_RATIO);
        if (Math.abs(target - driven) > 0.1) {
          rail.scrollLeft = target;
          driven = rail.scrollLeft;
        }
      } else driven = rail.scrollLeft;
      publish(driven);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };
    const move = (left: number) => {
      const target = clampLeft(left);
      if (pinned) window.scrollTo({ top: start + target / SCROLL_RATIO, behavior: "instant" });
      else {
        rail.scrollLeft = target;
        driven = rail.scrollLeft;
      }
      queue();
    };
    moveRef.current = move;
    const clearAnimations = () => {
      for (const animation of nativeAnimations) animation.cancel();
      nativeAnimations = [];
      nativeShift = false;
    };
    const measure = () => {
      measureFrame = 0;
      clearAnimations();
      for (const layer of layers) layer.style.transform = "none";
      shift = 0;
      max = Math.max(0, rail.scrollWidth - rail.clientWidth);
      start = Math.max(0, window.scrollY + section.getBoundingClientRect().top - headerHeight());
      pinned = desktop.matches && !motion.matches && max > 1;
      distance = pinned ? max / SCROLL_RATIO : 0;
      section.dataset.pinned = String(pinned);
      shell.dataset.academyScroll = String(pinned);
      shell.style.setProperty("--academy-scroll-distance", `${Math.ceil(distance)}px`);

      // Use a compositor-driven scroll timeline when supported, with the same
      // frame-coalesced transform fallback for other browsers.
      const Timeline = (
        window as Window & {
          ScrollTimeline?: new (options: { source: Element; axis: "block" }) => AnimationTimeline;
        }
      ).ScrollTimeline;
      const scrollingElement = document.scrollingElement;
      if (pinned && Timeline && scrollingElement) {
        const total = scrollingElement.scrollHeight - window.innerHeight;
        if (total > 0 && start + distance <= total + 1) {
          try {
            const timeline = new Timeline({ source: scrollingElement, axis: "block" });
            const keys = [
              { offset: 0, transform: "translate3d(0,0,0)" },
              { offset: Math.min(1, start / total), transform: "translate3d(0,0,0)" },
              {
                offset: Math.min(1, (start + distance) / total),
                transform: `translate3d(0,${distance}px,0)`,
              },
              { offset: 1, transform: `translate3d(0,${distance}px,0)` },
            ];
            for (const layer of layers) {
              const animation = new Animation(
                new KeyframeEffect(layer, keys, {
                  duration: "auto",
                  fill: "both",
                  easing: "linear",
                }),
                timeline,
              );
              nativeAnimations.push(animation);
              animation.play();
            }
            nativeShift = true;
          } catch {
            clearAnimations();
          }
        }
      }
      driven = -1;
      lastLeft = -1;
      render();
    };
    const scheduleMeasure = () => {
      if (!measureFrame) measureFrame = requestAnimationFrame(measure);
    };
    const onRailScroll = () => {
      const actual = rail.scrollLeft;
      if (pinned && Math.abs(actual - driven) > 1.1) {
        driven = actual;
        window.scrollTo({ top: start + actual / SCROLL_RATIO, behavior: "instant" });
      }
      queue();
    };
    const onSkip = (event: MouseEvent) => {
      if (!pinned) return;
      event.preventDefault();
      const naturalTop = window.scrollY + principles.getBoundingClientRect().top - shift;
      window.scrollTo({
        top: naturalTop + distance - headerHeight() - 8,
        behavior: "instant",
      });
      queue();
      principles.setAttribute("tabindex", "-1");
      principles.focus({ preventScroll: true });
    };
    const observer = new ResizeObserver(scheduleMeasure);
    for (const element of [rail, panel, section, shell, ...(header ? [header] : [])]) {
      observer.observe(element);
    }
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", scheduleMeasure);
    rail.addEventListener("scroll", onRailScroll, { passive: true });
    skip?.addEventListener("click", onSkip);
    desktop.addEventListener("change", scheduleMeasure);
    motion.addEventListener("change", scheduleMeasure);
    measure();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(measureFrame);
      clearAnimations();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", scheduleMeasure);
      rail.removeEventListener("scroll", onRailScroll);
      skip?.removeEventListener("click", onSkip);
      desktop.removeEventListener("change", scheduleMeasure);
      motion.removeEventListener("change", scheduleMeasure);
      for (const layer of layers) layer.style.removeProperty("transform");
      delete section.dataset.pinned;
      delete shell.dataset.academyScroll;
      shell.style.removeProperty("--academy-scroll-distance");
      moveRef.current = () => {};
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
          <Link className="academy-start" data-public-primary to={startAcademy.to as never}>
            {startAcademy.label} <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
        <section ref={sectionRef} className="academy-sequence" aria-labelledby="academy-guides">
          <div ref={panelRef} className="academy-panel">
            <div className="academy-panel-head">
              <div>
                <h2 id="academy-guides">Explore the guides</h2>
                <p className="academy-scroll-hint">
                  Scroll to explore {INITIAL_ARTICLE_COUNT} articles.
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
              {PUBLIC_ACADEMY_PAGES.slice(0, INITIAL_ARTICLE_COUNT).map((page, index) => (
                <article className="academy-article" key={page.slug}>
                  <Link
                    to={`/academy/${page.slug}` as never}
                    data-academy-article
                    aria-labelledby={`academy-article-${index}`}
                  >
                    <AcademyCover slug={page.slug} />
                    <h3 id={`academy-article-${index}`}>{page.title}</h3>
                    <span className="academy-read">
                      Read article <ArrowRight size={16} aria-hidden="true" />
                    </span>
                  </Link>
                </article>
              ))}
            </div>
            <div className="academy-progress" aria-hidden="true">
              <span />
            </div>
          </div>
          <div className="academy-more-control">
            <button
              type="button"
              className="academy-view-more"
              aria-expanded={showMore}
              aria-controls="academy-more-articles"
              onClick={() => setShowMore((value) => !value)}
            >
              {showMore ? "View fewer" : "View more"}{" "}
              <span aria-hidden="true">{showMore ? "−" : "+"}</span>
            </button>
          </div>
          <div id="academy-more-articles" className="academy-more-grid" hidden={!showMore}>
            {showMore &&
              PUBLIC_ACADEMY_PAGES.slice(INITIAL_ARTICLE_COUNT).map((page, index) => (
                <article className="academy-article" key={page.slug}>
                  <Link
                    to={`/academy/${page.slug}` as never}
                    data-academy-article
                    aria-labelledby={`academy-more-${index}`}
                  >
                    <AcademyCover slug={page.slug} />
                    <h3 id={`academy-more-${index}`}>{page.title}</h3>
                    <span className="academy-read">
                      Read article <ArrowRight size={16} aria-hidden="true" />
                    </span>
                  </Link>
                </article>
              ))}
          </div>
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
