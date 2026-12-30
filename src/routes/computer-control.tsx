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

function LightField() {
  return (
    <>
      {[0, 1, 2].map((layer) => (
        <svg
          key={layer}
          className="cc-field"
          viewBox="0 0 1440 800"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`cc-spectrum-${layer}`}>
              {["#3630ff", "#789bff", "#63eeff", "#fcfaff", "#a489ff", "#fa91f9", "#544bff"].map(
                (color, i) => (
                  <stop key={color} offset={i / 6} stopColor={color} />
                ),
              )}
            </linearGradient>
          </defs>
          <g fill="none" stroke={`url(#cc-spectrum-${layer})`}>
            {Array.from({ length: 36 }, (_, i) => {
              const t = i / 35;
              const y = layer * 65;
              return (
                <path
                  key={i}
                  opacity={0.1 + 0.65 * (1 - t) ** 3}
                  strokeWidth={i === 0 ? 2 : 1}
                  d={`M-50 ${185 + y + 230 * t} C 240 ${70 + y + 540 * t}, 390 ${485 - y - 260 * t}, 730 ${300 - y / 2 + 125 * t} S 1140 ${55 + y + 410 * t},1490 ${220 + y - 160 * t}`}
                />
              );
            })}
          </g>
        </svg>
      ))}
    </>
  );
}

function Prism({ id }: { id: string }) {
  return (
    <svg className="cc-prism" viewBox="0 0 220 260" aria-hidden="true">
      <defs>
        {[
          ["#ffffff", "#9be8ff", "#245bff", "#21147f"],
          ["#bbeaff", "#4259d3", "#170956", "#9c77ff"],
          ["#ffffff", "#b3cfff", "#e8c8ff", "#5955ff"],
          ["#926aff", "#2415ac", "#88dcff", "#f7fffd"],
          ["#dcf6ff", "#6850e3", "#ffdafa", "#7966df"],
        ].map((colors, i) => (
          <linearGradient key={i} id={`cc-${id}-f${i}`} x1="0" x2={i % 2 ? 1 : 0.4} y1="0" y2="1">
            {colors.map((color, j) => (
              <stop key={j} offset={j / 3} stopColor={color} />
            ))}
          </linearGradient>
        ))}
      </defs>
      <g strokeLinejoin="round">
        <path
          d="M33 16 193 151 191 167 133 163 163 222 158 237 118 251 83 180 36 223 27 211Z"
          fill={`url(#cc-${id}-f3)`}
          stroke="#aeabff"
          strokeWidth="2"
        />
        <path
          d="M33 16 193 151 121 148 163 222 119 238 82 165 27 211Z"
          fill={`url(#cc-${id}-f0)`}
          stroke="#eefaff"
          strokeWidth="3"
        />
        <path d="M33 16 91 140 27 211Z" fill={`url(#cc-${id}-f1)`} />
        <path d="M33 16 193 151 91 140Z" fill={`url(#cc-${id}-f2)`} />
        <path d="M91 140 121 148 163 222 139 230Z" fill={`url(#cc-${id}-f4)`} />
        <path d="M91 140 82 165 119 238 139 230Z" fill={`url(#cc-${id}-f1)`} />
        <path
          d="M33 16 91 140 193 151M91 140 139 230M91 140 27 211"
          stroke="white"
          fill="none"
          opacity=".8"
        />
      </g>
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
              Open Calculator?<span>Allow once</span>
            </div>
            <div className="cc-result">
              <div className="cc-calc">
                <b>0</b>
                {"AC ± % ÷ 7 8 9 × 4 5 6 − 1 2 3 + 0 . =".split(" ").map((key) => (
                  <i key={key}>{key}</i>
                ))}
              </div>
              <span>✓　Opened Calculator.</span>
            </div>
            <Prism id="demo" />
          </div>
        </div>
        <div className="cc-copy">
          {chapters.map(([title, description], i) => (
            <div key={title} data-current={scene === i}>
              <small>0{i + 1}　/　03</small>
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
          <div className="cc-sky">
            <LightField />
            <Prism id="hero" />
          </div>
          <div className="cc-heading">
            <h1>Computer Control</h1>
            <p>
              Open apps, draft text and navigate windows.
              <br />
              All from a conversation with Kova.
            </p>
            <div className="cc-links">
              <a href="#cc-start">Get started</a>
              <a href="#cc-story">
                See how it works <span aria-hidden="true">↓</span>
              </a>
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
          <h2>Try it on your computer.</h2>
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
            <strong>Settings → Security → Computer Use</strong> on that computer.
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
