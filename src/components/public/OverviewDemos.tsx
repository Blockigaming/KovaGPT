import { attachOverviewAudio } from "./overview-audio";
import { useEffect, useRef, useState } from "react";
import { NovaLogo } from "@/components/NovaLogo";
import { ResponseContentBox } from "@/components/ResponseMarkdown";
import { ConversationSourcesView } from "@/components/ConversationSourcesView";
import { ChatLoadingIndicator } from "@/components/StreamingStatus";
import { GenerativeCanvas } from "@/components/generative-ui/GenerativeCanvas";
import { ResponseSimulation } from "@/components/interactive-ui/ResponseSimulation";
import { StudyCards } from "@/components/interactive-ui/StudyCards";
import { Button } from "@/components/ui/button";
import type { ConversationSourceInventory } from "@/lib/conversation-sources";
import { validateGenerativeWidget } from "@/lib/generative-ui.mjs";
import { validateInteractiveBlock } from "@/lib/interactive-ui.mjs";
import origami from "@/assets/image-presets/origami.jpg";
import watercolor from "@/assets/image-presets/watercolor.jpg";
import interior from "@/assets/image-presets/interior-design.jpg";
import "@/components/conversation-header.css";

// Authored public examples, not claims about recorded provider output. The
// product components below execute their ordinary local interaction logic.
// No authenticated session, model request, microphone, connector or account
// write is available from these examples.
const draft = validateGenerativeWidget({
  version: 1,
  type: "document",
  title: "A better neighborhood, together",
  content:
    "Community garden\n\nA welcoming place to grow, learn and share.\n\nSaturday, 10 am — meet at the garden entrance. Bring an idea, a question, or a friend.\n\nEveryone is welcome.",
});
const schedule = validateGenerativeWidget({
  version: 1,
  type: "timeline",
  title: "Community garden launch",
  items: [
    { id: "ideas", title: "Gather ideas", start: "2027-04-05", end: "2027-04-07", status: "done" },
    {
      id: "design",
      title: "Prepare the plan",
      start: "2027-04-08",
      end: "2027-04-11",
      status: "doing",
    },
    {
      id: "review",
      title: "Review with the team",
      start: "2027-04-12",
      end: "2027-04-14",
      status: "planned",
    },
  ],
});
const simulation = validateInteractiveBlock({
  version: 1,
  id: "garden-plot",
  type: "simulation",
  title: "Explore a linear relationship",
  description: "Move the controls to change the line and its selected point.",
  model: "linear",
  inputs: {
    slope: { min: -4, max: 4, step: 0.5, value: 2 },
    intercept: { min: -5, max: 5, step: 1, value: 1 },
    x: { min: -5, max: 5, step: 0.5, value: 3 },
  },
});
const study = validateInteractiveBlock({
  version: 1,
  id: "garden-study",
  type: "quiz",
  title: "Quick practice",
  cards: [
    {
      kind: "choice",
      front: "What does a plant use light for?",
      back: "Photosynthesis uses light energy to build sugars.",
      options: [
        { value: "photo", label: "Photosynthesis" },
        { value: "wind", label: "Wind dispersal" },
        { value: "soil", label: "Soil formation" },
      ],
      answer: "photo",
    },
    {
      kind: "choice",
      front: "What is one reason to check the original source?",
      back: "The original context helps you evaluate whether a claim is supported.",
      options: [
        { value: "verify", label: "Verify the evidence" },
        { value: "short", label: "Make the source shorter" },
      ],
      answer: "verify",
    },
  ],
});

const sources: ConversationSourceInventory = {
  web: [
    {
      id: "demo-docs",
      kind: "web",
      messageIds: ["demo"],
      usage: "provided",
      source: {
        id: "demo-docs",
        title: "KovaGPT documentation",
        url: "https://kovagpt.com/developers/docs",
        domain: "kovagpt.com",
      },
    },
    {
      id: "demo-safety",
      kind: "web",
      messageIds: ["demo"],
      usage: "provided",
      source: {
        id: "demo-safety",
        title: "KovaGPT privacy policy",
        url: "https://kovagpt.com/privacy",
        domain: "kovagpt.com",
      },
    },
  ],
  memory: [],
  attachments: [],
  browser: [],
};

const sampleImages = [
  {
    label: "Origami",
    src: origami,
    alt: "An origami image from the existing KovaGPT image preset library",
  },
  {
    label: "Watercolor",
    src: watercolor,
    alt: "A watercolor image from the existing KovaGPT image preset library",
  },
  {
    label: "Interior design",
    src: interior,
    alt: "An interior design image from the existing KovaGPT image preset library",
  },
] as const;

export const overviewExamples = [
  {
    label: "Write",
    prompt: "Help me invite the neighborhood to our garden opening.",
    title: "Give your idea a voice.",
    body: "Community garden\n\nA welcoming place to grow, learn and share.\n\nBring an idea, a question, or a friend. Everyone is welcome.",
  },
  {
    label: "Learn",
    prompt: "What does the slope of a line tell us?",
    title: "Make an idea click.",
    body: "The slope tells you how much y changes when x increases by one.\n\nFor y = 2x + 1, each step of one in x increases y by two. Try changing the slope in the interactive plot below.",
  },
  {
    label: "Plan",
    prompt: "Help me organize a small community garden launch.",
    title: "Make a plan you can use.",
    body: "1. Gather ideas from the neighborhood.\n2. Prepare a shared plan.\n3. Review the details together.\n\nUse the editable timeline later on this page to explore the plan.",
  },
] as const;

export function OverviewReplay({ selected, motion }: { selected: number; motion: boolean }) {
  const example = overviewExamples[selected];
  const [playing, setPlaying] = useState(false);
  const [replayVersion, setReplayVersion] = useState(0);
  const [instantReplays, setInstantReplays] = useState(0);
  const [responseHeight, setResponseHeight] = useState(0);
  const [count, setCount] = useState(example.body.length);
  const text = example.body;
  const replayRoot = useRef<HTMLDivElement>(null);
  const response = useRef<HTMLDivElement>(null);
  const replayButton = useRef<HTMLButtonElement>(null);
  const didPlay = useRef(false);
  // Each selected example unfolds once when it becomes visible. Replay is
  // local authored content, never a simulated live provider request.
  useEffect(() => {
    const element = replayRoot.current;
    if (!element || didPlay.current || !motion || typeof IntersectionObserver === "undefined")
      return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || didPlay.current) return;
        didPlay.current = true;
        observer.disconnect();
        if (element.contains(document.activeElement)) return;
        setResponseHeight(response.current?.getBoundingClientRect().height ?? 0);
        setCount(0);
        setPlaying(true);
      },
      { threshold: 0.2 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [motion]);
  useEffect(() => {
    if (!playing) return;
    if (!motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCount(text.length);
      setPlaying(false);
      return;
    }
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stopForPreference = () => {
      if (preference.matches) {
        setCount(text.length);
        setPlaying(false);
      }
    };
    preference.addEventListener("change", stopForPreference);
    const start = performance.now();
    let frame = 0;
    function advance(now: number) {
      // A frame timestamp can predate this effect. A negative slice end
      // flashes almost the entire answer before the first real character.
      const progress = Math.max(0, Math.min(1, (now - start) / 1650));
      setCount(Math.floor(text.length * progress));
      if (progress === 1) setPlaying(false);
      else frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => {
      cancelAnimationFrame(frame);
      preference.removeEventListener("change", stopForPreference);
    };
  }, [playing, text, motion, replayVersion]);
  return (
    <div className="overview-replay" ref={replayRoot}>
      <p className="public-example-prompt">{example.prompt}</p>
      <div className="overview-replay-answer">
        <div className="overview-response-brand">
          <NovaLogo decorative className="h-6 w-6" />
          <span>KovaGPT</span>
        </div>
        <h3>{example.title}</h3>
        {/* Reserve the full response so Finish stays under the pointer throughout playback. */}
        <div
          ref={response}
          style={{ minWidth: 0, minHeight: playing ? responseHeight : undefined }}
        >
          {playing && count === 0 ? <ChatLoadingIndicator label="Replaying example" /> : null}
          {playing ? (
            <p className="overview-replay-text" aria-hidden="true">
              {text.slice(0, count)}
            </p>
          ) : (
            <ResponseContentBox
              text={text}
              label={example.label === "Write" ? "Draft" : "Example response"}
            >
              <p className="overview-replay-text">{text}</p>
            </ResponseContentBox>
          )}
        </div>
        <div className="overview-replay-footer">
          <small>
            Authored sample · no live AI request
            <span role="status" aria-atomic="true">
              {instantReplays > 0 && (
                <>
                  {instantReplays === 1
                    ? " Example replayed."
                    : ` Example replayed ${instantReplays} times.`}
                  <span className="sr-only"> {text}</span>
                </>
              )}
            </span>
          </small>
          <div className="overview-replay-actions">
            <Button
              ref={replayButton}
              type="button"
              variant="ghost"
              onClick={() => {
                didPlay.current = true;
                if (motion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                  setInstantReplays(0);
                  setResponseHeight(response.current?.getBoundingClientRect().height ?? 0);
                  setCount(0);
                  setReplayVersion((version) => version + 1);
                  setPlaying(true);
                } else {
                  setInstantReplays((times) => times + 1);
                  setCount(text.length);
                  setPlaying(false);
                }
              }}
            >
              Replay example
            </Button>
            {playing && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  replayButton.current?.focus({ preventScroll: true });
                  setPlaying(false);
                  setCount(text.length);
                }}
              >
                Finish example
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ResearchDemo() {
  const [view, setView] = useState<"sources" | "practice">("sources");
  return (
    <div className="overview-native-demo" data-overview-demo="research">
      <div className="overview-demo-tabs" role="group" aria-label="Research demonstration">
        {(["sources", "practice"] as const).map((item) => (
          <Button
            key={item}
            type="button"
            variant={view === item ? "secondary" : "ghost"}
            aria-pressed={view === item}
            onClick={() => setView(item)}
          >
            {item === "sources" ? "Inspect sources" : "Try a quiz"}
          </Button>
        ))}
      </div>
      {view === "sources" ? (
        <div className="overview-source-sample">
          <p>Explore the source drawer.</p>
          <small>These are sample links, not live search results.</small>
          <ConversationSourcesView
            inventory={sources}
            onOpenAttachment={() => {}}
            onOpenMemory={() => {}}
          />
        </div>
      ) : study?.type === "quiz" ? (
        <StudyCards block={study} />
      ) : null}
    </div>
  );
}

function ImageDemo() {
  const [selected, setSelected] = useState(0);
  const image = sampleImages[selected];
  return (
    <div className="overview-image-demo" data-overview-demo="images">
      <div className="overview-image-stage">
        <img
          key={image.src}
          src={image.src}
          alt={image.alt}
          loading="lazy"
          decoding="async"
          width={512}
          height={704}
        />
      </div>
      <div className="overview-image-options" role="group" aria-label="Image preset examples">
        {sampleImages.map((item, index) => (
          <button
            key={item.label}
            type="button"
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            <img src={item.src} alt="" loading="lazy" width={512} height={704} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      <p className="overview-demo-note">
        Existing Kova image presets. Select a style to inspect its sample; no new image is
        generated.
      </p>
      <a
        className="overview-image-download"
        href={image.src}
        download={`kova-${image.label.toLowerCase().replaceAll(" ", "-")}.jpg`}
      >
        Download sample image
      </a>
    </div>
  );
}

const requestExample = `POST /api/v1/responses
Authorization: Bearer <scoped-key>
X-Kova-Quote: <matching-quote>
Idempotency-Key: <stable-key>

{
  "model": "<public-model-id>",
  "input": "Summarize this plan."
}`;

export function OverviewProductDemo({ product }: { product: string }) {
  switch (product) {
    case "models":
      return simulation?.type === "simulation" ? (
        <div data-overview-demo="simulation">
          <ResponseSimulation block={simulation} />
          <p className="overview-demo-note">
            Interactive plot · calculated locally, with Kova's actual response renderer.
          </p>
        </div>
      ) : null;
    case "research":
      return <ResearchDemo />;
    case "create":
      return <ImageDemo />;
    case "work":
      return draft?.type === "document" ? (
        <div data-overview-demo="document">
          <GenerativeCanvas widget={draft} allowDocumentExport={false} />
          <p className="overview-demo-note">
            Edit, compare and apply a sample draft. Changes remain in this demo.
          </p>
        </div>
      ) : null;
    case "voice":
      return (
        <div className="overview-audio-demo" data-overview-demo="voice">
          <p className="overview-chapter-label">Listen to a voice sample</p>
          <div className="overview-audio-caption">
            <NovaLogo decorative className="h-10 w-10" />
            <div>
              <h4>Jessica</h4>
              <small>Bundled acknowledgment audio</small>
            </div>
          </div>
          <audio
            ref={attachOverviewAudio}
            controls
            preload="none"
            src="/voice-acks/jessica/think.mp3"
            aria-label="Jessica voice sample"
          />
          <p className="overview-demo-note">
            Recorded sample audio. Live voice and microphone access require an eligible signed-in
            session.
          </p>
        </div>
      );
    case "workspace":
      return schedule?.type === "timeline" ? (
        <div data-overview-demo="timeline">
          <GenerativeCanvas widget={schedule} />
          <p className="overview-demo-note">
            An editable example timeline. Changing a milestone does not execute a task.
          </p>
        </div>
      ) : null;
    case "connections":
      return (
        <div
          className="overview-native-demo overview-connection-demo"
          data-overview-demo="connections"
        >
          <p className="overview-chapter-label">Context you control</p>
          <p>
            Inspect sample documentation references in the same source view used inside a Kova
            conversation.
          </p>
          <ConversationSourcesView
            inventory={sources}
            onOpenAttachment={() => {}}
            onOpenMemory={() => {}}
          />
          <p className="overview-demo-note">
            No service is connected in this public demo. Connect services from your own workspace.
          </p>
        </div>
      );
    case "api":
      return (
        <div className="overview-native-demo" data-overview-demo="api">
          <ResponseContentBox text={requestExample} kind="code" label="HTTP request">
            <pre className="overview-request">
              <code>{requestExample}</code>
            </pre>
          </ResponseContentBox>
          <p className="overview-demo-note">
            Documented request structure. Obtain a matching quote first; this example makes no
            request.
          </p>
        </div>
      );
    default:
      return null;
  }
}

// Section colors are interpolated without React rerenders or wheel interception.
const palettes = {
  amber: ["#ec516d", "#ffc46a", "#7563d9"],
  cobalt: ["#304bc8", "#82d9f5", "#5477f1"],
  coral: ["#ff695c", "#ffcb89", "#dd469b"],
  sage: ["#087c77", "#b0e7a5", "#45b7bd"],
  violet: ["#6942c5", "#b1a0f3", "#df78bd"],
  midnight: ["#263344", "#536980", "#3e5766"],
} as const;
type Palette = keyof typeof palettes;
function blend(a: string, b: string, amount: number) {
  const channel = (value: string, offset: number) => parseInt(value.slice(offset, offset + 2), 16);
  return (
    "#" +
    [1, 3, 5]
      .map((offset) =>
        Math.round(channel(a, offset) * (1 - amount) + channel(b, offset) * amount)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function useOverviewAtmosphere(motion: boolean) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element || typeof window === "undefined") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const update = () => {
      frame = 0;
      const anchors = Array.from(
        element.querySelectorAll<HTMLElement>("[data-overview-atmosphere]"),
      );
      const line = window.innerHeight * 0.47;
      let index = 0;
      while (index + 1 < anchors.length && anchors[index + 1].getBoundingClientRect().top <= line)
        index++;
      const current = anchors[index];
      const next = anchors[index + 1];
      const a =
        palettes[(current?.dataset.overviewAtmosphere ?? "amber") as Palette] ?? palettes.amber;
      const b = palettes[(next?.dataset.overviewAtmosphere ?? "amber") as Palette] ?? a;
      const distance = next ? next.getBoundingClientRect().top - line : window.innerHeight;
      const t =
        motion && !media.matches
          ? Math.max(0, Math.min(1, 1 - distance / Math.max(1, window.innerHeight * 0.6)))
          : 0;
      a.forEach((color, i) =>
        element.style.setProperty(`--overview-color-${i + 1}`, blend(color, b[i], t)),
      );
      element.dataset.overviewActive = current?.dataset.overviewAtmosphere ?? "amber";
    };
    const scheduleUpdate = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    media.addEventListener("change", scheduleUpdate);
    const resize =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleUpdate) : null;
    resize?.observe(element);
    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      media.removeEventListener("change", scheduleUpdate);
      resize?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [motion]);
  return root;
}
