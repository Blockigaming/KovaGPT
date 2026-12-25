import { NovaLogo } from "@/components/NovaLogo";
import { useEffect, useRef, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import { PublicAction } from "@/components/public/PublicSections";
import { Button } from "@/components/ui/button";
import {
  OverviewProductDemo,
  OverviewReplay,
  overviewExamples as examples,
  useOverviewAtmosphere,
} from "./OverviewDemos";
import "./overview-story.css";
import "./overview-editorial.css";
import { OverviewArtwork } from "./OverviewArtwork";
import { connectOverviewGallery } from "./overview-gallery-scroll";

const products = [
  {
    name: "Chat & models",
    title: "Think through anything.",
    description:
      "From a quick question to a difficult problem, explore Kova's model and reasoning options, writing help, and specialized chats.",
    visual: "models",
    links: [
      ["Chat", "/features/chat"],
      ["Thinking", "/features/reasoning"],
      ["Kovas", "/gpts"],
    ],
  },
  {
    name: "Search & learning",
    title: "Go beyond the first answer.",
    description:
      "Investigate a topic, review source material, compare ideas, and practice what you learn. Search depends on configured providers.",
    visual: "research",
    links: [
      ["Web search", "/features/search"],
      ["Research", "/features/research"],
      ["Study", "/study-assistant"],
      ["Academy", "/academy"],
    ],
  },
  {
    name: "Create",
    title: "Turn an idea into something tangible.",
    description:
      "Explore image generation and editing, writing, document analysis, translations, and supported file workflows.",
    visual: "create",
    links: [
      ["Images & editing", "/features/images"],
      ["Files & analysis", "/features/files"],
      ["Writing", "/writing"],
      ["Documents", "/document-analysis"],
      ["Translation", "/translation"],
    ],
  },
  {
    name: "Work & code",
    title: "Make progress on bigger tasks.",
    description:
      "Explore agents, authorized browser-assisted workflows, coding, and scheduled tasks. Execution requires eligible access and configured services.",
    visual: "work",
    links: [
      ["Agents", "/features/agents"],
      ["Cloud Browser", "/features/cloud-browser"],
      ["Scheduled Tasks", "/features/scheduled-tasks"],
      ["Code", "/features/code"],
      ["Code Helper", "/code-helper"],
    ],
  },
  {
    name: "Voice",
    title: "Talk through your ideas.",
    description:
      "Explore microphone input, transcription, spoken responses and read-aloud options, subject to voice availability and usage limits.",
    visual: "voice",
    links: [
      ["Voice", "/features/voice"],
      ["Mobile experience", "/features/mobile"],
      ["Platform availability", "/downloads"],
    ],
  },
  {
    name: "Your workspace",
    title: "Keep everything in context.",
    description:
      "Organize conversations and supported files, revisit saved material, and choose how memory and personalization work for you.",
    visual: "workspace",
    links: [
      ["Projects", "/features/projects"],
      ["Library", "/features/library"],
      ["Memory", "/features/memory"],
      ["Personalization", "/features/personalization"],
      ["Temporary Chat", "/features/temporary-chats"],
      ["Shared chats", "/features/shared-chats"],
    ],
  },
  {
    name: "Connections",
    title: "Bring your tools together.",
    description:
      "Discover supported connections, review their permissions, and use authorized context without giving unrelated services access to your account.",
    visual: "connections",
    links: [
      ["Connection directory", "/connections"],
      ["How connections work", "/features/connections"],
    ],
  },
  {
    name: "Developer API",
    title: "Build with Kova.",
    description:
      "Explore documented model discovery, text responses, images, authentication and usage controls. Public API execution remains subject to release and operator enablement.",
    visual: "api",
    links: [
      ["Developer overview", "/developers"],
      ["Documentation", "/developers/docs"],
      ["Models", "/developers/models"],
      ["Quickstart", "/developers/quickstart"],
      ["Responses", "/developers/responses"],
      ["Images API", "/developers/images"],
      ["Usage & limits", "/developers/rate-limits"],
    ],
  },
] as const;

export function ProductOverview() {
  const [selected, setSelected] = useState(0);
  const [motion, setMotion] = useState(true);
  const atmosphere = useOverviewAtmosphere(motion);
  const gallery = useRef<HTMLDivElement>(null);
  const galleryChapter = useRef<HTMLDivElement>(null);
  const galleryScroll = useRef<ReturnType<typeof connectOverviewGallery> | null>(null);
  useEffect(() => {
    if (!motion || !galleryChapter.current || !gallery.current) return;
    const controller = connectOverviewGallery(galleryChapter.current, gallery.current);
    galleryScroll.current = controller;
    return () => {
      controller.dispose();
      galleryScroll.current = null;
    };
  }, [motion]);
  const [chapter, setChapter] = useState(0);
  const galleryProducts = products.slice(4);

  function syncChapter() {
    const rail = gallery.current;
    if (!rail) return;
    const cards = Array.from(rail.querySelectorAll<HTMLElement>(".public-product-card"));
    const left =
      rail.getBoundingClientRect().left +
      (parseFloat(getComputedStyle(rail).scrollPaddingInlineStart) || 0);
    const end = rail.scrollWidth - rail.clientWidth;
    if (!cards.length) return;
    if (end > 0 && rail.scrollLeft >= end - 2) {
      setChapter(cards.length - 1);
      return;
    }
    let nearest = 0;
    cards.forEach((card, index) => {
      if (
        Math.abs(card.getBoundingClientRect().left - left) <
        Math.abs(cards[nearest].getBoundingClientRect().left - left)
      ) {
        nearest = index;
      }
    });
    setChapter(nearest);
  }

  function moveChapter(index: number) {
    const rail = gallery.current;
    const target = rail?.querySelectorAll<HTMLElement>(".public-product-card")[index];
    if (!rail || !target) return;
    const left =
      rail.scrollLeft +
      target.getBoundingClientRect().left -
      rail.getBoundingClientRect().left -
      (parseFloat(getComputedStyle(rail).scrollPaddingInlineStart) || 0);
    if (galleryScroll.current?.moveTo(left)) return;
    rail.scrollTo({
      left,
      behavior:
        !motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
    });
  }

  function renderProduct(product: (typeof products)[number]) {
    const palette = {
      models: "cobalt",
      research: "sage",
      create: "coral",
      work: "violet",
    } as const;
    const color = palette[product.visual as keyof typeof palette];
    return (
      <article
        className="public-product-card"
        data-product={product.visual}
        data-overview-atmosphere={color}
        key={product.name}
      >
        <div className="public-product-preview">
          <OverviewArtwork subject={product.visual} />
        </div>
        <div className="public-product-copy">
          <p className="public-product-name">{product.name}</p>
          <h3>{product.title}</h3>
          <p>{product.description}</p>
          <div className="public-product-links">
            {product.links.map(([label, to]) => (
              <PublicAction key={to} to={to} secondary>
                {label}
              </PublicAction>
            ))}
          </div>
          <details className="overview-demo-disclosure">
            <summary>Try {product.name.toLowerCase()} examples</summary>
            <div className="public-product-window">
              <OverviewProductDemo product={product.visual} />
            </div>
          </details>
        </div>
      </article>
    );
  }

  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        ref={atmosphere}
        className="public-overview public-overview-story public-overview-editorial"
        data-overview-motion={motion ? "on" : "off"}
        data-ui-reference="grok-product-overview"
      >
        <div className="overview-atmosphere" aria-hidden="true">
          <div />
          <div />
          <div />
        </div>
        <div className="overview-hero-stage" data-overview-atmosphere="amber">
          <div className="overview-hero-inset">
            <div className="overview-hero-heading">
              <div className="overview-hero-title">
                <p className="overview-brand-line">
                  <NovaLogo decorative className="h-6 w-6" /> KovaGPT
                </p>
                <h1 id="public-hero-title">One AI workspace. Endless possibilities.</h1>
              </div>
              <div className="overview-hero-intro">
                <p>
                  Think, create, learn and get things done. Discover a more connected way to work
                  with intelligence.
                </p>
                <div className="public-actions">
                  <PublicAction to="/">Open KovaGPT</PublicAction>
                  <PublicAction to="/features" secondary>
                    Explore features
                  </PublicAction>
                </div>
              </div>
            </div>
            <details className="overview-example-disclosure">
              <summary>Try a conversation example</summary>
              <div className="overview-application-stage" data-scenario={selected}>
                <div className="overview-stage-light" aria-hidden="true" />

                <section
                  className="public-workflow-example"
                  data-ui-reference="kova-interactive-product-demonstration"
                  aria-labelledby="workflow-example-title"
                >
                  <aside className="public-example-sidebar">
                    <span className="public-example-sidebar-brand">
                      <NovaLogo decorative className="h-6 w-6" /> KovaGPT
                    </span>
                    <small>Try an example</small>
                    <div
                      className="public-example-options"
                      role="group"
                      aria-label="Choose an example"
                    >
                      {examples.map((item, index) => (
                        <Button
                          key={item.label}
                          type="button"
                          variant={selected === index ? "secondary" : "ghost"}
                          aria-pressed={selected === index}
                          aria-controls="workflow-example-content"
                          onClick={() => setSelected(index)}
                        >
                          <span
                            className="overview-scenario-mark"
                            data-scenario={index}
                            aria-hidden="true"
                          />
                          {item.label}
                        </Button>
                      ))}
                    </div>
                  </aside>
                  <div className="public-example-main">
                    <div className="public-example-toolbar">
                      <h2 id="workflow-example-title">Start with a conversation.</h2>
                    </div>
                    <div
                      id="workflow-example-content"
                      className="public-example-conversation"
                      aria-live="polite"
                    >
                      <OverviewReplay key={selected} selected={selected} motion={motion} />
                    </div>
                    <div className="public-example-start">
                      <p className="public-example-caption">
                        Interactive local examples. Explore the actual response controls, without
                        connecting an account.
                      </p>
                      <PublicAction to="/">Start your own conversation</PublicAction>
                    </div>
                  </div>
                </section>
              </div>
              <div className="overview-motion-bar">
                <span>Explore KovaGPT at your own pace.</span>
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={!motion}
                  onClick={() => setMotion((value) => !value)}
                >
                  {motion ? "Pause visual effects" : "Resume visual effects"}
                </Button>
              </div>
            </details>
          </div>
        </div>

        <section
          className="public-use-cases public-product-suite"
          aria-labelledby="use-cases-title"
        >
          <div className="public-section-heading overview-editorial-heading">
            <div>
              <p className="overview-chapter-label">Intelligence in action</p>
              <h2 id="use-cases-title">Explore what Kova can do.</h2>
            </div>
            <p>
              Explore the products and capabilities behind your everyday conversations. Explore a
              product or open an interactive example.
            </p>
          </div>
          <div className="public-product-grid public-product-story">
            {products.slice(0, 4).map(renderProduct)}
          </div>
          <div
            ref={galleryChapter}
            className="overview-gallery-chapter"
            data-overview-atmosphere="violet"
          >
            <div className="overview-gallery-panel">
              <div className="public-gallery-heading">
                <div>
                  <h2>Explore even more.</h2>
                  <p>Scroll to explore, swipe sideways or choose a chapter.</p>
                </div>
                <div
                  className="public-gallery-controls"
                  role="group"
                  aria-label="Product gallery controls"
                >
                  <span className="public-gallery-counter" aria-live="polite">
                    {chapter + 1} / {galleryProducts.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => moveChapter(chapter - 1)}
                    disabled={chapter === 0}
                    aria-controls="overview-product-gallery"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => moveChapter(chapter + 1)}
                    disabled={chapter === galleryProducts.length - 1}
                    aria-controls="overview-product-gallery"
                  >
                    Next
                  </button>
                </div>
              </div>
              <div
                className="public-gallery-chapters"
                role="group"
                aria-label="Choose a product chapter"
              >
                {galleryProducts.map((product, index) => (
                  <button
                    key={product.visual}
                    type="button"
                    aria-controls="overview-product-gallery"
                    aria-pressed={chapter === index}
                    onClick={() => moveChapter(index)}
                  >
                    {product.name}
                  </button>
                ))}
              </div>
              <div
                id="overview-product-gallery"
                ref={gallery}
                role="region"
                aria-label="More KovaGPT products"
                tabIndex={0}
                className="public-product-gallery"
                onScroll={syncChapter}
              >
                {galleryProducts.map(renderProduct)}
              </div>
            </div>
          </div>
        </section>

        <section
          className="public-overview-features public-organization-suite"
          data-overview-atmosphere="midnight"
          aria-labelledby="overview-features-title"
        >
          <div className="public-section-heading">
            <h2 id="overview-features-title">Built for the way organizations work.</h2>
            <p>
              Explore individual subscriptions, collaborative workplaces and contract-specific
              enterprise options.
            </p>
          </div>
          <div className="public-organization-grid">
            <article>
              <p className="public-product-name">Business</p>
              <h3>A workspace for your team.</h3>
              <p>Review seat billing, member invitations and planned shared workspace controls.</p>
              <PublicAction to="/business" secondary>
                Explore Business
              </PublicAction>
              <PublicAction to="/team">Review seats</PublicAction>
            </article>
            <article>
              <p className="public-product-name">Enterprise</p>
              <h3>Designed around your requirements.</h3>
              <p>
                Evaluate security, identity, administration, contractual capacity and planned
                API-credit options with KovaGPT.
              </p>
              <PublicAction to="/business/enterprise" secondary>
                Explore Enterprise
              </PublicAction>
            </article>
          </div>
        </section>

        <section
          className="public-plan-band"
          data-overview-atmosphere="cobalt"
          aria-labelledby="overview-plans-title"
        >
          <div>
            <h2 id="overview-plans-title">A plan for the way you work.</h2>
            <p>
              Compare Free, Plus, Pro, Business and Enterprise, including published allowances and
              workspace options.
            </p>
          </div>
          <PublicAction to="/pricing">Explore plans</PublicAction>
        </section>

        <section
          className="public-control-section"
          data-overview-atmosphere="sage"
          aria-labelledby="overview-control-title"
        >
          <div className="public-section-heading">
            <h2 id="overview-control-title">Your work. Your choices.</h2>
            <p>Understand your settings and take a thoughtful approach to every answer.</p>
          </div>
          <div className="public-control-grid">
            <article>
              <h3>Know your privacy options.</h3>
              <p>
                Review how KovaGPT handles information and where to find your account and data
                controls.
              </p>
              <div className="public-control-actions">
                <PublicAction to="/consumer-privacy" secondary>
                  Explore privacy controls
                </PublicAction>
                <PublicAction to="/features/security" secondary>
                  Security controls
                </PublicAction>
                <PublicAction to="/data-controls" secondary>
                  Data controls
                </PublicAction>
              </div>
            </article>
            <article>
              <h3>Keep your judgment in the loop.</h3>
              <p>
                AI can make mistakes. Check sources, review important details, and decide what works
                for you.
              </p>
              <div className="public-control-actions">
                <PublicAction to="/" secondary>
                  Start a conversation
                </PublicAction>
                <PublicAction to="/features/search" secondary>
                  Explore web search
                </PublicAction>
                <PublicAction to="/safety" secondary>
                  AI safety
                </PublicAction>
              </div>
            </article>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
