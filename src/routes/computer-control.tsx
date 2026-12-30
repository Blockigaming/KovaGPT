import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { NovaLogo } from "@/components/NovaLogo";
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

function Calculator() {
  return (
    <div className="cc-calc">
      <b>0</b>
      {"AC ± % ÷ 7 8 9 × 4 5 6 − 1 2 3 + 0 . =".split(" ").map((key) => (
        <i key={key}>{key}</i>
      ))}
    </div>
  );
}

function Product({ draft }: { draft: boolean }) {
  return (
    <div className="cc-product" aria-hidden="true">
      <div className="cc-lid">
        <div className="cc-desktop">
          <div className="cc-wallpaper" />
          <div className="cc-window">
            <div className="cc-bar">
              <NovaLogo decorative className="cc-brand" />
              KovaGPT<span>•••</span>
            </div>
            <div className="cc-request">
              {draft ? "Use my computer to draft a packing list" : "Open Calculator"}
            </div>
            <div className="cc-reply">
              {draft ? (
                <svg
                  width="30"
                  height="30"
                  viewBox="0 0 30 30"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <rect x="5" y="3" width="20" height="24" rx="4" />
                  <path d="M10 10h10M10 15h10M10 20h6" />
                </svg>
              ) : (
                <CalcMark />
              )}
              <span>{draft ? "Creating a draft…" : "Opening Calculator…"}</span>
              <span>{draft ? "Opened a draft." : "Opened Calculator."}</span>
            </div>
            <div className="cc-compose">
              <span>＋</span>Ask KovaGPT<span>↑</span>
            </div>
          </div>
          {draft ? (
            <div className="cc-doc">
              <small>Draft.txt</small>
              <b>Weekend packing list</b>
              <div>□ Rain shell</div>
              <div>□ Trail map</div>
              <div>□ Headlamp</div>
              <div>□ Water bottle</div>
              <div>□ Lunch</div>
            </div>
          ) : (
            <Calculator />
          )}
        </div>
      </div>
      <div className="cc-base" />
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

function Examples() {
  const [windows, setWindows] = useState(false);
  const [index, select] = useState(0);
  const [step, advance] = useState(0);
  const [stopped, stop] = useState(false);
  const [copy, setCopy] = useState("");
  const editor = windows ? "Notepad" : "TextEdit";
  const files = windows ? "File Explorer" : "Finder";
  const tasks = [
    {
      name: "Plan a trip",
      title: "Turn a chat into a packing list.",
      request:
        "Use my computer to draft a packing list for a weekend in the mountains. Group it by clothing, gear and food.",
      window: false,
      actions: [
        [
          "Create a text draft?",
          "Read the proposed list before approving. Kova will create a new temporary text file and open it in " +
            editor +
            ".",
        ],
      ],
      result:
        "The list opens in " +
        editor +
        ". Choose Save As and pick a folder if you want to keep it. Your existing documents stay untouched.",
    },
    {
      name: "Prepare a form",
      title: "Get a project ready for review.",
      request:
        "Use my computer to replace Project with Weekly update, toggle Wrap, then press Preview. Don’t submit anything.",
      window: true,
      actions: [
        [
          "Replace text in “Project”?",
          "The current value will be replaced with “Weekly update”. Check the field name and the new text.",
        ],
        [
          "Toggle “Wrap”?",
          "Check that Wrap is off before you approve. Toggling an option reverses its current state.",
        ],
        [
          "Press “Preview”?",
          "This is the last action. Confirm the button name before Kova presses it. The request does not include Submit.",
        ],
      ],
      result:
        "The preview opens with the new title and wrapping enabled. Review it yourself before deciding whether to submit.",
    },
    {
      name: "Read a report",
      title: "Bring the next page into view.",
      request: "Use my computer to scroll down one page in the shared report.",
      window: true,
      actions: [
        [
          "Scroll down one page?",
          "Kova looks for one scrollable area in the chosen window. If several areas match, it stops instead of guessing.",
        ],
      ],
      result:
        "The next section is visible to you. To let Kova read the new content, choose a fresh snapshot when prompted.",
    },
    {
      name: "Find a detail",
      title: "Ask about a single window.",
      request:
        "Use my computer to read the shared schedule. When does the design review start and who is presenting?",
      window: true,
      actions: [],
      result:
        "The design review starts at 10:30 AM. Maya is presenting. Kova can answer from the snapshot without changing the schedule.",
    },
    {
      name: "Open apps",
      title: "Set up a workspace.",
      request: "Open " + files + " and " + editor + " on my computer.",
      window: false,
      actions: [
        [
          "Open " + files + "?",
          "Launch the file manager. Opening it does not share a file or give Kova a view of your folders.",
        ],
        [
          "Open " + editor + "?",
          "Open the text editor. You can stop here and leave just the file manager open.",
        ],
      ],
      result:
        files +
        " and " +
        editor +
        " have launched. You choose which document to open and whether to share a window.",
    },
  ];
  const task = tasks[index];
  const done = step > task.actions.length;
  const reset = () => {
    advance(0);
    stop(false);
    setCopy("");
  };
  const detail = stopped
    ? "No further actions will run. Any steps you already approved may have taken effect."
    : done
      ? task.result
      : step
        ? task.actions[step - 1][1]
        : task.window
          ? "Choose Share a window in the desktop app. Check the snapshot for private details before you select Continue."
          : "Select Continue in chat. This task only needs your request, so you can leave window sharing off.";
  return (
    <section id="cc-examples" className="cc-detail" aria-labelledby="examples-title">
      <h2 id="examples-title">What would you like to do?</h2>
      <p>
        Explore a sample task step by step. These examples use fictional data and never access your
        device.
      </p>
      <div className="cc-picks" role="group" aria-label="Choose an example">
        {tasks.map((t, i) => (
          <button
            key={t.name}
            type="button"
            aria-pressed={index === i}
            onClick={() => {
              select(i);
              reset();
            }}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div className="cc-work">
        <div className="cc-task">
          <h3>{task.title}</h3>
          <blockquote>{task.request}</blockquote>
          <button
            className="cc-text"
            type="button"
            onClick={async (e) => {
              const button = e.currentTarget;
              try {
                await navigator.clipboard.writeText(task.request);
                if (button.isConnected) setCopy("Copied");
              } catch {
                const range = document.createRange();
                const target = button.previousElementSibling;
                if (target) {
                  range.selectNodeContents(target);
                  window.getSelection()?.removeAllRanges();
                  window.getSelection()?.addRange(range);
                  setCopy("Text selected. Use Copy.");
                }
              }
            }}
            key={task.request}
          >
            {copy || "Copy request"}
          </button>
          <div className="cc-decision" aria-live="polite">
            <strong>
              {stopped
                ? "Stopped"
                : done
                  ? "Result"
                  : step
                    ? task.actions[step - 1][0]
                    : task.window
                      ? "Share a window"
                      : "No snapshot needed"}
            </strong>
            <p>{detail}</p>
          </div>
          <div className="cc-choices">
            {done || stopped ? (
              <button type="button" onClick={reset}>
                Replay example
              </button>
            ) : (
              <>
                <button type="button" onClick={() => advance(step + 1)}>
                  {step ? "Allow once" : "Continue"}
                </button>
                <button type="button" onClick={() => stop(true)}>
                  {step ? "Don’t allow" : "Stop"}
                </button>
              </>
            )}
          </div>
        </div>
        <div className="cc-visual" aria-hidden="true">
          <div className="cc-sheet" key={index + "-" + step}>
            <small>
              {["Draft.txt", "Project settings", "Field report", "Team schedule", "Desktop"][index]}
            </small>
            {index === 0 && (
              <>
                <h4>Weekend in the mountains</h4>
                <b>Clothing</b>Base layers, rain shell, spare socks<b>Gear</b>Daypack, headlamp,
                trail map<b>Food</b>Water, trail mix, lunch
                <em>{done ? editor + " · Temporary file" : "Draft preview"}</em>
              </>
            )}
            {index === 1 && (
              <>
                <h4>{done ? "Preview" : "Project"}</h4>
                <div className="cc-field">{step >= 2 ? "Weekly update" : "Untitled"}</div>
                <b>{step >= 3 ? "☑" : "☐"} Wrap</b>
                <em>{done ? "Ready for review" : "Preview"}</em>
              </>
            )}
            {index === 2 && (
              <>
                <h4>{done ? "02 / Trail conditions" : "01 / Trip overview"}</h4>
                {done
                  ? "The north trail is icy above the tree line. Take the lower route."
                  : "Saturday’s route follows the river before climbing to the ridge."}
                <div className="cc-lines" />
                <em>Page {done ? 2 : 1} of 4</em>
              </>
            )}
            {index === 3 && (
              <>
                <h4>Thursday</h4>
                <b>9:00 AM</b>Team check-in
                <div className={done ? "cc-highlight" : ""}>
                  <b>10:30 AM</b>Design review · Maya
                </div>
                <b>1:00 PM</b>Planning session
              </>
            )}
            {index === 4 && (
              <>
                <h4>{windows ? "Windows" : "Mac"}</h4>
                <div className="cc-field">
                  {files} · {step >= 2 ? "Open" : "Closed"}
                </div>
                <div className="cc-field">
                  {editor} · {done ? "Open" : "Closed"}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="cc-platform">
        <div role="group" className="cc-picks" aria-label="Choose a platform">
          {["Mac", "Windows"].map((name, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={windows === !!i}
              onClick={() => {
                setWindows(!!i);
                reset();
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <p>
          <strong>Supported apps on {windows ? "Windows" : "Mac"}</strong>
          <br />
          {windows
            ? "Calculator, Notepad, File Explorer, Paint and Control Panel."
            : "Calculator, TextEdit, Finder, Calendar, Notes, Preview and System Settings."}
        </p>
      </div>
    </section>
  );
}

const questions = [
  [
    "What can Kova see?",
    "You choose a window and check its snapshot before sharing. Kova uses that still image to plan the task. If it needs another look, you choose a fresh snapshot within two minutes. Check every image for private information.",
  ],
  [
    "Which actions need approval?",
    "Ask every time is the default. Custom permissions let you allow, block or review individual app launches, drafts and navigation. Always allow can skip those prompts. Replacing text, toggling checkboxes and pressing buttons such as Preview still require your approval. Window sharing is always your choice.",
  ],
  [
    "Can I change my mind?",
    "Choose Don’t allow to decline a step, or Stop to cancel pending work. Kova can’t undo completed actions. If you stop after a field changes, check the window and restore the old value yourself if needed.",
  ],
  [
    "Who do my settings apply to?",
    "Computer Use rules apply to every Kova account using this desktop profile. On a shared computer, keep Ask every time enabled. In Settings, open Security and login, then Computer Use. Choose Reset to ask to restore the default.",
  ],
  [
    "What happens to my drafts and chat history?",
    "A draft opens as a temporary plain text file. Choose Save As to keep it. Your request and result follow your chat history settings. Reopening a chat won’t repeat an action.",
  ],
  [
    "How much can one request do?",
    "A plan can contain up to six steps, including at most one button press at the end. Kova can ask for another snapshot to plan the next part. The desktop preview limits a task to six rounds. Standard chat usage applies, and a shared snapshot counts as an image upload.",
  ],
  [
    "What if Kova can’t find a control?",
    "Keep the chosen window visible. Use the exact name of the field or button and make sure it’s enabled. If the window changes or several controls have the same name, start again with a fresh snapshot. Kova can’t type into password fields or run arbitrary terminal commands.",
  ],
  [
    "Can I use a phone or browser shortcut?",
    "Use the native Mac or Windows app to run commands. A browser shortcut or Home Screen icon opens the web app. On a phone you can explore examples and copy a request, then enter it in the desktop app.",
  ],
];
function ControlGuide() {
  return (
    <section className="cc-detail cc-faq" aria-labelledby="cc-faq-title">
      <h2 id="cc-faq-title">Before you give permission.</h2>
      {questions.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </section>
  );
}

const chapters = [
  [
    "Ask in chat.",
    "Start a desktop chat with “Use my computer to draft a meeting agenda.” Include the topics you want to cover.",
  ],
  [
    "You decide.",
    "Continue without sharing a window. Review the proposed text and choose Allow once to create the draft.",
  ],
  [
    "Watch it open.",
    "Kova opens Draft.txt in TextEdit on Mac or Notepad on Windows. Use Save As to keep a copy.",
  ],
];

function Story() {
  const story = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState(0);
  useEffect(() => {
    const node = story.current;
    if (!node) return;
    const product = node.previousElementSibling?.querySelector<HTMLElement>(".cc-product");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const update = () => {
      frame = 0;
      const { top, height } = node.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, -top / Math.max(1, height - window.innerHeight)));
      setScene(Math.round(progress * 2));
      const approach = Math.min(1, Math.max(0, window.scrollY / window.innerHeight));
      product?.style.setProperty("--cc-zoom", String(reduced.matches ? 1 : 1 + approach * 0.24));
      node.style.setProperty("--cc-progress", String(progress));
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
          <div className="cc-demo">
            <NovaLogo decorative className="cc-brand" />
            KovaGPT
          </div>
          <div className="cc-frame">
            <div className="cc-prompt">
              Use my computer to draft a meeting agenda <span>↑</span>
            </div>
            <div className="cc-approval">
              <strong>Create a text draft?</strong>
              <small>Review progress, discuss blockers and agree on next steps.</small>
              <span>Allow once</span>
            </div>
            <div className="cc-result">
              <div className="cc-agenda">
                <small>Draft.txt</small>
                <b>Meeting agenda</b>01 Review progress
                <br />
                02 Discuss blockers
                <br />
                03 Agree on next steps
              </div>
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
  const [draft, setDraft] = useState(true);
  const native = device === "desktop";
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="computer-guide">
        <div className="cc-hero" data-paused={paused}>
          <div className="cc-heading">
            <h1>Computer Control</h1>
            <p>
              Turn a chat into a draft, update a form or work through a document on your Mac or
              Windows PC.
            </p>
            <div className="cc-links">
              <a href="#cc-examples">Explore tasks</a>
              <a href="#cc-start">Get started</a>
              <a href="#cc-story">
                How it works{" "}
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
                  <path
                    d="M8 2v12m-5-5 5 5 5-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            </div>
          </div>
          <Product key={draft ? "draft" : "app"} draft={draft} />
          <div className="cc-picks" role="group" aria-label="Laptop demo">
            <button type="button" aria-pressed={draft} onClick={() => setDraft(true)}>
              Draft a list
            </button>
            <button type="button" aria-pressed={!draft} onClick={() => setDraft(false)}>
              Open Calculator
            </button>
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
        <Examples />
        <ControlGuide />
        <section id="cc-start">
          <h2>Try Computer Control.</h2>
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
