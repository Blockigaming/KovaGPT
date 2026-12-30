import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import "@/styles/computer-control.css";

export const Route = createFileRoute("/computer-control")({
  head: () => ({
    meta: [
      { title: "Computer Control | KovaGPT" },
      {
        name: "description",
        content:
          "Open KovaGPT on Mac or Windows to request actions and review permissions in chat.",
      },
    ],
  }),
  component: ComputerControlPage,
});

// Deterministic ridgelines keep the server render and hydration identical.
function ridge(layer: number) {
  const lines = Array.from({ length: 321 }, (_, i) => {
    const x = i / 320;
    const detail = [7, 17, 36, 85, 155].reduce(
      (total, f, j) => total + (Math.sin(x * f + layer * 7 + j) * 38) / (j + 1) ** 1.45,
      0,
    );
    const y = 547 + layer * 51 - Math.abs(x - 0.52) * 260 + detail;
    return [i * 5, Math.round(y)].join(",");
  });
  return "M0 900 L" + lines.join(" ") + " L1600 900Z";
}
const hills = Array.from({ length: 7 }, (_, i) => ridge(i));
function Horizon() {
  return (
    <div className="cc-sky" aria-hidden="true">
      <div className="cc-sun" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="none">
        {hills.map((path, i) => (
          <path key={i} d={path} fill={`var(--ridge-${i})`} />
        ))}
      </svg>
    </div>
  );
}

function CalcMark() {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
      <rect width="30" height="30" rx="8" fill="#33343a" />
      <rect x="5" y="4" width="20" height="6" rx="2" fill="#e3e3e6" />
      {Array.from({ length: 8 }, (_, i) => (
        <circle
          key={i}
          cx={6.6 + (i % 4) * 5.6}
          cy={15 + Math.floor(i / 4) * 6.5}
          r="2.15"
          fill={i % 4 === 3 ? "#ffa435" : "#b5b5bd"}
        />
      ))}
    </svg>
  );
}

const chapters = [
  [
    "Ask in chat.",
    "Start a new chat in the KovaGPT desktop app. Type “Open Calculator” and choose Continue.",
  ],
  [
    "You decide.",
    "Review the request and approve it once. For an app launch, you can leave window sharing off.",
  ],
  [
    "Watch it open.",
    "Calculator opens on your computer. Kova confirms the result in the same chat.",
  ],
];

function Story() {
  const story = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState(0);
  useEffect(() => {
    const node = story.current;
    if (!node) return;
    const hero = node.previousElementSibling;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const update = () => {
      frame = 0;
      const { top, height } = node.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, -top / Math.max(1, height - window.innerHeight)));
      setScene(Math.round(progress * 2));
      if (hero instanceof HTMLElement)
        hero.style.setProperty(
          "--cc-drift",
          reduced.matches
            ? "0px"
            : Math.max(0, Math.min(160, (window.innerHeight - top) * 0.2)) + "px",
        );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduced.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", schedule);
    };
  }, []);
  return (
    <div id="cc-story" ref={story} data-scene={scene}>
      <div className="cc-stage">
        <div className="cc-screen" aria-hidden="true">
          <div className="cc-demo">Desktop demo</div>
          <div className="cc-frame">
            <div className="cc-prompt">
              Open Calculator <span>↑</span>
            </div>
            <div className="cc-approval">
              <CalcMark />
              Open Calculator?<span>Allow once</span>
            </div>
            <div className="cc-result">
              <div className="cc-calc">
                <b>0</b>
                {"AC ± % ÷ 7 8 9 × 4 5 6 − 1 2 3 + 0 . =".split(" ").map((key) => (
                  <i key={key}>{key}</i>
                ))}
              </div>
              <span>
                <CalcMark /> Opened Calculator.
              </span>
            </div>
          </div>
        </div>
        <div className="cc-copy">
          {chapters.map(([title, description], i) => (
            <div key={title} data-current={scene === i}>
              <small>0{i + 1} / 03</small>
              <h2>{title}</h2>
              <p>{description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ComputerControlPage() {
  const [device, setDevice] = useState<"loading" | "desktop" | "browser" | "other">("loading");
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const ua = navigator.userAgent;
    const supported =
      /Windows NT|Macintosh/i.test(ua) &&
      !/Mobile|Android|iPhone|iPad/i.test(ua) &&
      !(/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    // The isolated desktop preload may finish after hydration.
    const update = () =>
      setDevice(
        root.dataset.kovaComputer === "desktop" ? "desktop" : supported ? "browser" : "other",
      );
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-kova-computer"] });
    update();
    return () => observer.disconnect();
  }, []);
  const [paused, setPaused] = useState(false);
  const native = device === "desktop";
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="computer-guide">
        <div className="cc-hero" data-paused={paused}>
          <Horizon />
          <div className="cc-heading">
            <h1>Computer Control</h1>
            <p>Ask Kova to open apps, draft text or navigate a window on your Mac or Windows PC.</p>
            <div className="cc-links">
              <a href="#cc-start">Get started</a>
              <a href="#cc-story">
                See how it works <span aria-hidden="true">↓</span>
              </a>
            </div>
          </div>
          <div className="cc-sample" aria-hidden="true">
            <div>Open Calculator</div>
            <div>
              <CalcMark />
              <span>Opening Calculator…</span>
              <span>Opened Calculator.</span>
            </div>
          </div>
          <button
            className="cc-motion"
            type="button"
            aria-label={paused ? "Play animation" : "Pause animation"}
            onClick={() => setPaused(!paused)}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
              <path d={paused ? "M6 3L21 12 6 21Z" : "M5 4H10V20H5ZM14 4H19V20H14Z"} />
            </svg>
          </button>
        </div>
        <Story />
        <section id="cc-start">
          <h2>Start with “Open Calculator.”</h2>
          <p>Sign in to the Mac or Windows app with Plus, Pro or an eligible workspace seat.</p>
          <div className="computer-actions">
            {native && <Link to="/">Open chat</Link>}
            {device === "browser" && (
              <a href="kovagpt://open" onClick={() => setAttempted(true)}>
                Open desktop app
              </a>
            )}
            {device === "other" && <strong>Continue on a Mac or Windows PC</strong>}
            {native && (
              <Link to="/" search={{ settings: "security" }}>
                Manage permissions
              </Link>
            )}
          </div>
          <div role="status">
            {device === "browser" &&
              (attempted
                ? "Nothing opened? Start KovaGPT from Applications on Mac or the Start menu on Windows. If you only have the browser shortcut, you’ll need the native desktop app."
                : "Opens the installed desktop app. No request is sent.")}
            {device === "other" &&
              "Open kovagpt.com/computer-control on that computer. This device can’t control it remotely."}
            {native && "You’re in the desktop app. Enter your request in chat."}
          </div>
          <p className="computer-note">
            Change when Kova asks for permission in{" "}
            <strong>Settings → Security and login → Computer Use</strong> on that computer.
          </p>
          {!native && (
            <p className="computer-note">
              The <Link to="/download">browser shortcut</Link> doesn’t support Computer Control. A
              public desktop installer isn’t available yet.
            </p>
          )}
        </section>
      </main>
    </PublicShell>
  );
}
