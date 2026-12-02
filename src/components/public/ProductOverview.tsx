import { NovaLogo } from "@/components/NovaLogo";
import { useEffect, useRef, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import { PublicAction, PublicHero } from "@/components/public/PublicSections";
import { Button } from "@/components/ui/button";

const examples = [
  {
    label: "Write",
    prompt: "Write a short introduction for a community science fair.",
    title: "Find the thread in your ideas.",
    body: "Bring your curiosity to the community science fair. Meet young inventors, explore experiments, and discover how small ideas can solve real problems.",
    steps: ["A clear opening", "The details that matter", "A next step your reader can take"],
  },
  {
    label: "Learn",
    prompt: "Why does a heavier object not always fall faster?",
    title: "Make room for the next question.",
    body: "In a vacuum, gravity accelerates objects at the same rate regardless of mass. Air resistance changes what we observe in everyday life. Try comparing a flat sheet of paper with the same sheet crumpled.",
    steps: ["Understand the idea", "Work through an example", "Try it for yourself"],
  },
  {
    label: "Plan",
    prompt: "Help me organize a two-week school newspaper project.",
    title: "Give the work a place to start.",
    body: "Start with the story list and assign interviews, writing and photography. Use the first week to collect material and the second week to edit, verify and assemble the pages.",
    steps: ["Define the outcome", "Set a few milestones", "Choose the first task"],
  },
] as const;

const products = [
  {
    name: "Chat & models",
    title: "Think through anything.",
    description: "From a quick question to a difficult problem, explore Kova's model and reasoning options, writing help, and specialized chats.",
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
    description: "Investigate a topic, review source material, compare ideas, and practice what you learn. Search depends on configured providers.",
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
    description: "Explore image generation and editing, writing, document analysis, translations, and supported file workflows.",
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
    description: "Explore agents, authorized browser-assisted workflows, coding, and scheduled tasks. Execution requires eligible access and configured services.",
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
    description: "Explore microphone input, transcription, spoken responses and read-aloud options, subject to voice availability and usage limits.",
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
    description: "Organize conversations and supported files, revisit saved material, and choose how memory and personalization work for you.",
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
    description: "Discover supported connections, review their permissions, and use authorized context without giving unrelated services access to your account.",
    visual: "connections",
    links: [
      ["Connection directory", "/connections"],
      ["How connections work", "/features/connections"],
    ],
  },
  {
    name: "Developer API",
    title: "Build with Kova.",
    description: "Explore documented model discovery, text responses, images, authentication and usage controls. Public API execution remains subject to release and operator enablement.",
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

const productPreviews: Record<string, { title: string; rows: readonly string[]; note: string }> = {
  models: {
    title: "Find your approach",
    rows: ["Argon · Quick everyday questions", "Neon · Balanced work", "Xenon · Demanding tasks"],
    note: "Model and effort options depend on your plan.",
  },
  research: {
    title: "Research outline",
    rows: ["Define a question", "Compare evidence", "Check original sources"],
    note: "Example research workflow",
  },
  create: {
    title: "Creative direction",
    rows: ["Describe a visual", "Refine color and composition", "Review the result"],
    note: "Illustrative design study, not a generated image",
  },
  work: {
    title: "Project brief",
    rows: ["Gather approved context", "Prepare a draft", "Review before an external action"],
    note: "Example task plan · No actions executed",
  },
  voice: {
    title: "Talk it through",
    rows: ["Can we organize my ideas?", "Let's start with your main goal."],
    note: "Example transcript · No audio playing",
  },
  workspace: {
    title: "Design project",
    rows: ["Project instructions", "Research notes.pdf", "Draft ideas"],
    note: "Example project contents",
  },
  connections: {
    title: "Connect with permission",
    rows: ["Google Drive · Files", "Gmail · Messages", "GitHub · Repositories"],
    note: "Availability and granted permissions apply.",
  },
  api: {
    title: "A documented request flow",
    rows: ["1. Scoped developer key", "2. Signed quote", "3. Authorized request", "4. Usage settlement"],
    note: "Contract illustration · Not a live request",
  },
};

export function ProductOverview() {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];
  const [announceExample, setAnnounceExample] = useState(true);
  const journey = useRef<HTMLDivElement>(null);
  const scrollChapter = useRef(-1);

  useEffect(() => {
    const tour = journey.current;
    const stage = tour?.querySelector<HTMLElement>(".public-tour-stage");
    if (!tour || !stage || typeof window === "undefined") return;
    const media = window.matchMedia(
      "(min-width: 1024px) and (min-height: 740px) and (prefers-reduced-motion: no-preference)",
    );
    let frame = 0;
    const update = () => {
      frame = 0;
      const header = tour.closest("[data-public-shell]")?.querySelector("header");
      const inset = (header?.getBoundingClientRect().height ?? 64) + 16;
      if (!media.matches || stage.offsetHeight + inset + 24 > window.innerHeight) {
        delete tour.dataset.scrollTour;
        scrollChapter.current = -1;
        return;
      }
      tour.dataset.scrollTour = "true";
      const bounds = tour.getBoundingClientRect();
      const travel = Math.max(1, tour.offsetHeight - stage.offsetHeight);
      if (bounds.top > inset || bounds.bottom < inset + stage.offsetHeight) return;
      const progress = Math.max(0, Math.min(1, (inset - bounds.top) / travel));
      const next = Math.min(examples.length - 1, Math.floor(progress * examples.length));
      if (scrollChapter.current === next) return;
      scrollChapter.current = next;
      if (stage.contains(document.activeElement) && document.activeElement?.matches(":focus-visible")) {
        return;
      }
      setAnnounceExample(false);
      setSelected(next);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(stage);
    media.addEventListener("change", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    schedule();
    return () => {
      observer?.disconnect();
      media.removeEventListener("change", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      delete tour.dataset.scrollTour;
    };
  }, []);

  const gallery = useRef<HTMLDivElement>(null);
  const [chapter, setChapter] = useState(0);
  const galleryProducts = products.slice(4);

  function syncChapter() {
    const rail = gallery.current;
    if (!rail) return;
    const cards = Array.from(rail.querySelectorAll<HTMLElement>(".public-product-card"));
    const left = rail.getBoundingClientRect().left;
    const end = rail.scrollWidth - rail.clientWidth;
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
    const left = rail.scrollLeft + target.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    rail.scrollTo({
      left,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  function renderProduct(product: (typeof products)[number]) {
    const preview = productPreviews[product.visual];
    return (
      <article className="public-product-card" data-product={product.visual} key={product.name}>
        <div className="public-product-preview">
          <div className="public-product-window">
            <span className="public-product-window-label">Illustrative preview</span>
            <strong>{preview.title}</strong>
            {product.visual === "create" && (
              <div className="public-creative-study" aria-hidden="true"><span /><span /><span /></div>
            )}
            {product.visual === "voice" && (
              <div className="public-voice-wave" aria-hidden="true">
                {[18, 34, 58, 28, 72, 42, 62, 22, 48, 72, 40, 24, 52, 30, 16].map((height, index) => (
                  <span key={index} style={{ height }} />
                ))}
              </div>
            )}
            <ul className="public-product-preview-rows">
              {preview.rows.map((row) => <li key={row}>{row}</li>)}
            </ul>
            <p>{preview.note}</p>
          </div>
        </div>
        <div className="public-product-copy">
          <p className="public-product-name">{product.name}</p>
          <h3>{product.title}</h3>
          <p>{product.description}</p>
          <div className="public-product-links">
            {product.links.map(([label, to]) => (
              <PublicAction key={to} to={to} secondary>{label}</PublicAction>
            ))}
          </div>
        </div>
      </article>
    );
  }

  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        className="public-overview"
        data-ui-reference="grok-product-overview"
      >
        <div className="public-flagship-hero">
          <PublicHero
            eyebrow="The KovaGPT platform"
            title="One AI workspace. Endless possibilities."
            description="Think, create, learn and get work done. Explore the intelligence and tools that bring your ideas to life."
          >
            <PublicAction to="/">Open KovaGPT</PublicAction>
            <PublicAction to="/features" secondary>
              Explore features
            </PublicAction>
          </PublicHero>
          <div className="public-hero-art" aria-hidden="true">
            <div className="public-hero-orbit public-hero-orbit-outer" />
            <div className="public-hero-orbit public-hero-orbit-inner" />
            <div className="public-hero-core">
              <NovaLogo decorative className="public-hero-mark" />
            </div>
            <div className="public-hero-float public-hero-float-top">
              <span>Think</span>
              <strong>What if we looked at it another way?</strong>
              <div className="public-hero-art-line" />
              <div className="public-hero-art-line is-short" />
            </div>
            <div className="public-hero-float public-hero-float-bottom">
              <span>Create</span>
              <div className="public-hero-art-landscape">
                <span />
                <span />
                <span />
              </div>
            </div>
            <div className="public-hero-float public-hero-float-side">
              <span>Work</span>
              <strong>From idea to action.</strong>
              <div className="public-hero-art-line" />
            </div>
          </div>
          <p className="public-hero-art-caption">Illustrative product composition</p>
        </div>

        <div className="public-tour-intro">
          <div>
            <p className="public-product-name">Experience KovaGPT</p>
            <h2>See what one conversation can do.</h2>
          </div>
          <p>Write something new. Understand something difficult. Give a big idea a clear plan.</p>
        </div>
        <div className="public-cinematic-journey" ref={journey}>
          <div className="public-tour-stage" data-tour-chapter={selected}>
            <div className="public-tour-heading">
              <span className="public-tour-index">0{selected + 1} / 0{examples.length}</span>
              <div className="public-tour-progress" aria-hidden="true">
                {examples.map((item, index) => (
                  <span key={item.label} data-current={selected === index ? "true" : undefined} />
                ))}
              </div>
              <span className="public-tour-scroll-hint">Scroll to change chapters</span>
            </div>

            <section
              className="public-workflow-example"
              data-ui-reference="chatgpt-conversation-example"
              aria-labelledby="workflow-example-title"
            >
              <aside className="public-example-sidebar">
                <span className="public-example-sidebar-brand">
                  <NovaLogo decorative className="h-6 w-6" /> KovaGPT
                </span>
                <small>Example conversations</small>
                <div className="public-example-options" role="group" aria-label="Choose an example">
                  {examples.map((item, index) => (
                    <Button
                      key={item.label}
                      type="button"
                      variant={selected === index ? "secondary" : "ghost"}
                      aria-pressed={selected === index}
                      aria-controls="workflow-example-content"
                      onClick={() => {
                        setAnnounceExample(true);
                        setSelected(index);
                      }}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
              </aside>
              <div className="public-example-main">
                <div className="public-example-toolbar">
                  <h2 id="workflow-example-title">One conversation. Many possibilities.</h2>
                </div>
                <div
                  id="workflow-example-content"
                  className="public-example-conversation"
                  aria-live={announceExample ? "polite" : "off"}
                >
                  <p className="public-example-prompt">{example.prompt}</p>
                  <div className="public-example-answer" key={example.label}>
                    <p className="public-eyebrow">KovaGPT · Example response</p>
                    <h3>{example.title}</h3>
                    <p>{example.body}</p>
                    <ol>
                      {example.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  </div>
                </div>
                <div className="public-example-start">
                  <p className="public-example-caption">
                    Illustrative conversation. Select an example to change the sample response.
                  </p>
                  <PublicAction to="/">Start your own conversation</PublicAction>
                </div>
              </div>
            </section>
          </div>
        </div>

        <section className="public-use-cases public-product-suite" aria-labelledby="use-cases-title">
          <div className="public-section-heading">
            <h2 id="use-cases-title">The KovaGPT platform.</h2>
            <p>Explore the products and capabilities behind your everyday conversations.</p>
          </div>
          <div className="public-product-grid public-product-story">
            {products.slice(0, 4).map(renderProduct)}
          </div>
          <div className="public-gallery-heading">
            <div>
              <h2>Explore even more.</h2>
              <p>Swipe, scroll horizontally or choose a chapter.</p>
            </div>
            <div className="public-gallery-controls" aria-label="Product gallery controls">
              <span className="public-gallery-counter" aria-live="polite">
                {chapter + 1} / {galleryProducts.length}
              </span>
              <button type="button" onClick={() => moveChapter(chapter - 1)} disabled={chapter === 0} aria-controls="overview-product-gallery">
                Previous
              </button>
              <button type="button" onClick={() => moveChapter(chapter + 1)} disabled={chapter === galleryProducts.length - 1} aria-controls="overview-product-gallery">
                Next
              </button>
            </div>
          </div>
          <div className="public-gallery-chapters" aria-label="Choose a product chapter">
            {galleryProducts.map((product, index) => (
              <button key={product.visual} type="button" aria-controls="overview-product-gallery" aria-pressed={chapter === index} onClick={() => moveChapter(index)}>
                {product.name}
              </button>
            ))}
          </div>
          <div id="overview-product-gallery" ref={gallery} role="region" aria-label="More KovaGPT products" tabIndex={0} className="public-product-gallery" onScroll={syncChapter}>
            {galleryProducts.map(renderProduct)}
          </div>
        </section>

        <section className="public-overview-features public-organization-suite" aria-labelledby="overview-features-title">
          <div className="public-section-heading">
            <h2 id="overview-features-title">Built for the way organizations work.</h2>
            <p>Explore individual subscriptions, collaborative workplaces and contract-specific enterprise options.</p>
          </div>
          <div className="public-organization-grid">
            <article>
              <p className="public-product-name">Business</p>
              <h3>A workspace for your team.</h3>
              <p>Review seat billing, member invitations and planned shared workspace controls.</p>
              <PublicAction to="/business" secondary>Explore Business</PublicAction>
              <PublicAction to="/team">Review seats</PublicAction>
            </article>
            <article>
              <p className="public-product-name">Enterprise</p>
              <h3>Designed around your requirements.</h3>
              <p>Evaluate security, identity, administration, contractual capacity and planned API-credit options with KovaGPT.</p>
              <PublicAction to="/business/enterprise" secondary>Explore Enterprise</PublicAction>
            </article>
          </div>
        </section>

        <section className="public-plan-band" aria-labelledby="overview-plans-title">
          <div>
            <h2 id="overview-plans-title">A plan for the way you work.</h2>
            <p>
              Compare Free, Plus, Pro, Business and Enterprise, including published allowances and
              workspace options.
            </p>
          </div>
          <PublicAction to="/pricing">Explore plans</PublicAction>
        </section>

        <section className="public-control-section" aria-labelledby="overview-control-title">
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
              <PublicAction to="/consumer-privacy" secondary>
                Explore privacy controls
              </PublicAction>
              <PublicAction to="/features/security" secondary>Security controls</PublicAction>
              <PublicAction to="/data-controls" secondary>Data controls</PublicAction>
            </article>
            <article>
              <h3>Keep your judgment in the loop.</h3>
              <p>
                AI can make mistakes. Check sources, review important details, and decide what works
                for you.
              </p>
              <PublicAction to="/" secondary>
                Start a conversation
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="public-closing" aria-labelledby="overview-closing-title">
          <h2 id="overview-closing-title">Start with KovaGPT.</h2>
          <PublicAction to="/">Open KovaGPT</PublicAction>
        </section>
      </main>
    </PublicShell>
  );
}
