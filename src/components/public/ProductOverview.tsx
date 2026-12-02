import { NovaLogo } from "@/components/NovaLogo";
import { useRef, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import { PublicAction, PublicHero } from "@/components/public/PublicSections";
import { Button } from "@/components/ui/button";

const examples = [
  {
    label: "Chat",
    title: "Draft a release checklist.",
    asset: "chat",
  },
  {
    label: "Thinking",
    title: "Choose a model and effort.",
    asset: "thinking",
  },
  {
    label: "Create",
    title: "Bring files and tools into a conversation.",
    asset: "create",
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

const captures: Record<
  string,
  { width: number; height: number; alt: string; caption: string }
> = {
  chat: {
    width: 853,
    height: 680,
    alt: "KovaGPT conversation with a release checklist and a follow-up draft.",
    caption: "Conversation and follow-up draft from a browser test.",
  },
  thinking: {
    width: 920,
    height: 433,
    alt: "KovaGPT composer with the selected model and effort displayed.",
    caption: "Model selection in the signed-in test interface.",
  },
  search: {
    width: 748,
    height: 680,
    alt: "KovaGPT source drawer showing synthetic test sources alongside a conversation.",
    caption: "Source inspection with synthetic references.",
  },
  create: {
    width: 920,
    height: 535,
    alt: "KovaGPT attachment menu with image creation, web search and project actions.",
    caption: "The actual attachment and tool menu.",
  },
  work: {
    width: 920,
    height: 558,
    alt: "KovaGPT Cloud Browser settings with website access rules and sign-in controls.",
    caption: "Browser permissions and sign-in settings; no browser task executed.",
  },
  voice: {
    width: 865,
    height: 400,
    alt: "KovaGPT composer displaying the voice entry control.",
    caption: "Voice entry control in a disconnected test state.",
  },
  workspace: {
    width: 920,
    height: 355,
    alt: "KovaGPT Library showing a search for release notes and the matching row.",
    caption: "Library search filtering test files.",
  },
  connections: {
    width: 920,
    height: 609,
    alt: "KovaGPT GitHub connection detail showing permissions and coming-soon status.",
    caption: "Connection details and supported permissions; availability varies.",
  },
};

const productAssets: Record<string, string> = {
  models: "thinking",
  research: "search",
  create: "create",
  work: "work",
  voice: "voice",
  workspace: "workspace",
  connections: "connections",
};

function InterfaceCapture({ asset, eager = false }: { asset: string; eager?: boolean }) {
  const capture = captures[asset];
  return (
    <figure className="public-interface-capture" data-evidence-kind="browser-test">
      <img
        src={`/images/overview/${asset}.webp`}
        alt={capture.alt}
        width={capture.width}
        height={capture.height}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
      />
      <figcaption>
        <span>KovaGPT interface</span>
        {capture.caption} Test capture, not live provider output.
      </figcaption>
    </figure>
  );
}

export function ProductOverview() {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];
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
    const asset = productAssets[product.visual];
    return (
      <article className="public-product-card" data-product={product.visual} key={product.name}>
        <div className="public-product-preview">
          <div className="public-product-window">
            {asset ? (
              <InterfaceCapture asset={asset} />
            ) : (
              <figure className="public-api-example" data-evidence-kind="documented-contract">
                <span>Responses API</span>
                <pre>{`POST /api/v1/responses
Authorization: Bearer <scoped-key>
X-Kova-Quote: <signed-quote>
Idempotency-Key: <unique-key>

{
  "model": "<public-model>",
  "input": "Summarize this release plan.",
  "max_output_tokens": 256
}`}</pre>
                <figcaption>
                  Documented request contract. Obtain a matching quote first. Not a live request.
                </figcaption>
              </figure>
            )}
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
        <PublicHero
          eyebrow=""
          title="One AI workspace. Endless possibilities."
          description="Think, create, learn and get work done with KovaGPT. Explore the models, tools and workspaces designed around the way you use AI."
        >
          <PublicAction to="/">Open KovaGPT</PublicAction>
          <PublicAction to="/features" secondary>
            Explore features
          </PublicAction>
        </PublicHero>

        <section
          className="public-workflow-example"
          data-ui-reference="chatgpt-conversation-example"
          aria-labelledby="workflow-example-title"
        >
          <aside className="public-example-sidebar">
            <span className="public-example-sidebar-brand">
              <NovaLogo decorative className="h-6 w-6" /> KovaGPT
            </span>
            <small>Explore the interface</small>
            <div className="public-example-options" role="group" aria-label="Choose an example">
              {examples.map((item, index) => (
                <Button
                  key={item.label}
                  type="button"
                  variant={selected === index ? "secondary" : "ghost"}
                  aria-pressed={selected === index}
                  aria-controls="workflow-example-content"
                  onClick={() => setSelected(index)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </aside>
          <div className="public-example-main">
            <div className="public-example-toolbar">
              <h2 id="workflow-example-title">See KovaGPT in action.</h2>
            </div>
            <div
              id="workflow-example-content"
              className="public-example-conversation"
              aria-live="polite"
            >
              <h3>{example.title}</h3>
              <InterfaceCapture asset={example.asset} eager />
            </div>
            <div className="public-example-start">
              <p className="public-example-caption">
                Actual application screenshots. Select an example to inspect a different interface.
              </p>
              <PublicAction to="/">Start your own conversation</PublicAction>
            </div>
          </div>
        </section>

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
