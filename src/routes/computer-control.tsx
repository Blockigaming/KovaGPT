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

const catalog = [
  "Google Chrome",
  "Slack",
  "Spotify",
  "Visual Studio Code",
  "Figma",
  "Zoom",
  "Notion",
  "Microsoft Excel",
  "Mail",
];
function AppMark({ name }: { name: string }) {
  const index = catalog.indexOf(name);
  return (
    <svg aria-hidden="true" className="cc-icon" viewBox="0 0 100 100" fill="none">
      <rect
        width="100"
        height="100"
        rx="23"
        fill={
          ["#fff", "#fff", "#181818", "#fff", "#171719", "#3589ff", "#fff", "#108354", "#2c9eff"][
            index
          ] ?? "#eeeef1"
        }
      />
      {index === 0 ? (
        <g>
          <circle cx="50" cy="50" r="40" fill="#f9bb02" />
          <path d="M15.4 30A40 40 0 0 1 84.6 30H50L32.6 60Z" fill="#eb4335" />
          <path d="M15.4 30A40 40 0 0 0 50 90L67.4 60H32.6Z" fill="#35a853" />
          <circle cx="50" cy="50" r="20.7" fill="#fff" />
          <circle cx="50" cy="50" r="16.4" fill="#4285f4" />
        </g>
      ) : index === 1 ? (
        <g>
          {["#36c5f0", "#2eb67d", "#ecb22e", "#e01e5a"].map((color, i) => (
            <g key={color} transform={"rotate(" + 90 * i + " 50 50)"} fill={color}>
              <rect x="13" y="31" width="35" height="16" rx="8" />
              <path d="M48 28h-8a8 8 0 1 1 8-8Z" />
            </g>
          ))}
        </g>
      ) : index === 2 ? (
        <g stroke="#181818" strokeLinecap="round">
          <circle cx="50" cy="50" r="41" fill="#1ed760" />
          <path d="M25 39Q50 30 76 42" strokeWidth="7" />
          <path d="M28 52Q51 44 72 55" strokeWidth="6" />
          <path d="M31 64Q49 57 68 66" strokeWidth="5" />
        </g>
      ) : index === 3 ? (
        <g>
          <path fill="#0066b8" d="M12 33L23 23L68 58V14L88 24V76L68 86Z" />
          <path fill="#007acc" d="M12 67L68 14L88 24L23 77Z" />
          <path fill="#1f9cf0" d="M68 14L88 24V76L68 86Z" />
        </g>
      ) : index === 4 ? (
        <g>
          <path d="M50 14H38a12 12 0 0 0 0 24H50" fill="#f24e1e" />
          <path d="M50 14h12a12 12 0 0 1 0 24H50" fill="#ff7262" />
          <path d="M50 38H38a12 12 0 0 0 0 24H50" fill="#a259ff" />
          <circle cx="62" cy="50" r="12" fill="#1abcfe" />
          <path d="M50 62H38a12 12 0 1 0 12 12Z" fill="#0acf83" />
        </g>
      ) : index === 5 ? (
        <path fill="white" d="M17 32H50Q61 32 61 44V68H28Q17 68 17 56ZM65 45L82 32V68L65 56Z" />
      ) : index === 6 ? (
        <g fill="#121214">
          <path
            d="M14 19L68 15L86 27V80L31 86L14 71ZM21 22L32 31L79 27L67 20ZM33 36V80L81 75V32Z"
            fillRule="evenodd"
          />
          <path d="M38 42L50 41L66 61V41L61 40V38L75 37V40L71 42V71L65 72L46 48V70L51 71V73L38 74V71L42 69V45L38 44Z" />
        </g>
      ) : index === 7 ? (
        <g fill="#fff">
          <path opacity=".34" d="M46 17H85V83H46Z" />
          <path stroke="white" strokeWidth="2" d="M46 34H85M46 50H85M46 67H85M65 17V83" />
          <rect x="12" y="26" width="48" height="48" rx="4" fill="#065833" />
          <path d="M22 35H31L37 45L43 35H51L41 50L51 65H42L36 55L30 65H22L32 50Z" />
        </g>
      ) : index === 8 ? (
        <g fill="#fff">
          <rect x="12" y="24" width="76" height="52" rx="6" />
          <path
            d="M12 26L46 53Q50 56 54 53L88 26M13 74L41 49M87 74L59 49"
            stroke="#2c9eff"
            strokeWidth="3"
          />
        </g>
      ) : (
        <g stroke="#252527" strokeWidth="5">
          <rect x="19" y="19" width="62" height="62" rx="12" />
          <path d="M19 37H81" />
        </g>
      )}
    </svg>
  );
}
function SceneDecorations({ scene }: { scene: number }) {
  function drawing(path: string, width = 7, color = "currentColor") {
    return (
      <svg viewBox="0 0 100 100">
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <div className="cc-guide-decor" aria-hidden="true">
      {scene === 0 ? (
        <i className="cc-guide-date">
          <b>JUN</b>
          <strong>17</strong>
        </i>
      ) : scene === 1 ? (
        <i className="cc-guide-note">
          {drawing("M12 35 Q38 9 49 26 T86 26 M14 55 L75 55 M14 76 L57 76", 4)}
        </i>
      ) : (
        <i className="cc-guide-tick">{drawing("M20 52L43 74L83 28", 13, "white")}</i>
      )}
      {scene === 0 ? (
        <i className="cc-guide-time">
          {drawing("M50 6v3 M94 50h-3 M50 94v-3 M6 50h3 M50 79V50L26 36", 6, "#222")}
          <span
            style={{
              position: "absolute",
              height: "3.6em",
              width: ".15em",
              background: "#ff6200",
              bottom: "50%",
              transformOrigin: "bottom",
              transform: "rotate(62deg)",
            }}
          />
        </i>
      ) : (
        <i className={scene === 1 ? "cc-guide-pencil" : "cc-guide-switch"} />
      )}
      <i>{drawing("M50 8L49 92M11 56L91 41M21 18L79 83M15 82L82 14", 9)}</i>
      <i>{drawing("M50 8L49 92M11 56L91 41M21 18L79 83M15 82L82 14", 9)}</i>
      <i>{drawing("M-36 77Q1 6 8 46T48 54T69 60L138 1", 9)}</i>
      <i>{drawing("M50 10V90M10 50H90M21 21L79 79M21 79L79 21", 21)}</i>
    </div>
  );
}
function MotionButton({
  paused,
  pause,
  label,
}: {
  paused: boolean;
  pause: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="cc-motion"
      onClick={pause}
      aria-label={(paused ? "Play " : "Pause ") + label}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
        <path d={paused ? "M6 3L21 12 6 21Z" : "M5 4H10V20H5ZM14 4H19V20H14Z"} />
      </svg>
    </button>
  );
}

const scenes = [
  {
    name: "Schedule",
    prompt: "When is the design review?",
    action: "Read the shared calendar",
    answer: (
      <>
        Your design review starts at <strong>10:30 AM</strong> on Thursday. Maya Patel is
        presenting.
      </>
    ),
    file: "Calendar",
    task: 3,
    path: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 15h2",
  },
  {
    name: "Draft",
    prompt: "Write a packing list for a weekend in the mountains.",
    action: "Created a text draft",
    answer: (
      <>
        I opened your packing list in a new document. Choose <strong>Save As</strong> to keep a
        copy.
      </>
    ),
    file: "Draft.txt",
    task: 0,
    path: "M5 3h10l4 4v14H5z M14 3v5h5M9 12h6m-6 4h4",
  },
  {
    name: "Form",
    prompt: "Set the project name to Weekly update, turn on Wrap and preview it.",
    action: "Updated two fields and opened Preview",
    answer: (
      <>
        The preview is ready. The project is called <strong>Weekly update</strong> and Wrap is on.
        Nothing has been submitted.
      </>
    ),
    file: "Project settings",
    task: 1,
    path: "M3 5h18v14H3zM7 10l2 2 4-4M7 16h10",
  },
];

function SceneIcon({ index }: { index: number }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <path d={scenes[index].path} />
    </svg>
  );
}

function SampleWindow({ index }: { index: number }) {
  return (
    <div className="cc-document">
      <svg aria-hidden="true" className="cc-pointer" viewBox="0 0 20 24">
        <path d="M2 2L18 14L11 15L15 22L11 23L7 16L2 21Z" strokeLinejoin="round" />
      </svg>
      <div className="cc-file">
        <SceneIcon index={index} />
        {scenes[index].file}
      </div>
      {index === 0 ? (
        <>
          <div className="cc-date">Thursday, June 17</div>
          <div className="cc-schedule">
            <div>
              9 AM <span>Team check-in</span>
            </div>
            <div>
              10 AM{" "}
              <span>
                Design review<small>10:30 to 11:30 AM · Maya Patel</small>
              </span>
            </div>
            <div>11 AM</div>
            <div>
              12 PM <span>Lunch</span>
            </div>
          </div>
        </>
      ) : index === 1 ? (
        <div className="cc-draft">
          <div className="cc-date">Weekend packing list</div>
          <strong>Clothing</strong>Base layers, rain shell, wool socks
          <strong>Gear</strong>Daypack, headlamp, trail map
          <strong>Food</strong>Water, trail mix, lunch
        </div>
      ) : (
        <div className="cc-draft">
          <div className="cc-date">Preview</div>
          <strong>Project</strong>
          <span className="cc-field-sample">Weekly update</span>
          <span className="cc-checkmark">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <rect width="16" height="16" rx="4" fill="#2866e8" />
              <path d="m4 8 3 3 5-6" stroke="white" strokeWidth="1.65" />
            </svg>
            Wrap
          </span>
          <small>Ready for review</small>
        </div>
      )}
    </div>
  );
}

function Intro({ explore }: { explore: (index: number) => void }) {
  const [scene, select] = useState(0);
  const [paused, setPaused] = useState(false);
  const [quiet, reduce] = useState(true);
  const [visible, setVisible] = useState(false);
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
    const update = () => reduce(media.matches);
    update();
    media.addEventListener("change", update);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.25,
    });
    if (gallery.current) observer.observe(gallery.current);
    return () => {
      media.removeEventListener("change", update);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    if (quiet || paused || !visible) return;
    const timer = setTimeout(() => select((scene + 1) % scenes.length), 9000);
    return () => clearTimeout(timer);
  }, [scene, paused, quiet, visible]);

  function sceneButton(index: number, label: string) {
    return (
      <button
        type="button"
        aria-pressed={scene === index}
        onClick={() => {
          select(index);
          setPaused(true);
        }}
      >
        {label}
      </button>
    );
  }
  return (
    <div className="cc-hero" data-paused={paused}>
      <section className="cc-opening">
        <div className="cc-heading">
          <h1>
            <span className="cc-guide-line">Kova can {sceneButton(0, "check dates")}, </span>
            <span className="cc-guide-line">
              {sceneButton(1, "draft lists")} &amp; {sceneButton(2, "fill forms")}{" "}
            </span>
            <span className="cc-guide-line">on your computer.</span>
          </h1>
          <div className="cc-links">
            <a href="#cc-start">Get started</a>
            <a href="#cc-examples">Try an example</a>
          </div>
        </div>
      </section>
      <div className="cc-guide-stage">
        <SceneDecorations key={scene} scene={scene} />
        <div
          className="cc-cinema"
          data-film={scene}
          ref={gallery}
          role="region"
          aria-label="Computer Control examples"
        >
          <div className="cc-filmnav">
            <div className="cc-traffic" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <span>Examples</span>
            <div className="cc-switch" role="group" aria-label="Scene">
              {scenes.map(({ name }, i) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={scene === i}
                  onClick={() => {
                    select(i);
                    setPaused(true);
                  }}
                >
                  <SceneIcon index={i} />
                  {name}
                </button>
              ))}
            </div>
            <MotionButton pause={() => setPaused(!paused)} paused={paused} label="animation" />
          </div>
          <div className="cc-films">
            {scenes.map(({ name, prompt, action, answer, task }, index) => (
              <div key={name} className="cc-sequence" aria-hidden={scene !== index}>
                <div className="cc-dialog">
                  <div className="cc-title">
                    <NovaLogo decorative className="cc-brand" />
                    KovaGPT
                  </div>
                  <div className="cc-chat">
                    <div className="cc-chat-question">{prompt}</div>
                    <div className="cc-observation">
                      <SceneIcon index={index} />
                      {action}
                    </div>
                    <p>{answer}</p>
                  </div>
                  <a
                    href="#cc-examples"
                    tabIndex={scene === index ? 0 : -1}
                    onClick={() => explore(task)}
                  >
                    Try this task
                    <svg
                      viewBox="0 0 16 16"
                      width="15"
                      height="15"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2 8h12m-5-5 5 5-5 5" />
                    </svg>
                  </a>
                </div>
                <SampleWindow index={index} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Launcher() {
  const [choice, choose] = useState(4);
  const [custom, edit] = useState("");
  const [stage, move] = useState(0);
  const [copied, copy] = useState(false);
  const [fallback, show] = useState(false);
  const name = custom.trim() || catalog[choice];
  const valid =
    /^[\p{L}\p{N}][\p{L}\p{N}\p{M} .+&’'()_-]{0,79}$/u.test(name) &&
    !/(?:--|&&|\.exe$|\.app$)/i.test(name);
  const prompt = "Use my computer to open " + name;
  const select = (i: number) => {
    choose(i);
    edit("");
    show(false);
    move(0);
    copy(false);
  };
  return (
    <section id="cc-apps" className="cc-detail cc-launch">
      <div>
        <h2>Open the apps you use</h2>
        <p>
          Use the name you see in Applications on Mac or Start on Windows. Kova looks for a single
          verified match and asks before opening a new app.
        </p>
        <p>
          Already have it open? Choose <strong>Share a window</strong> in desktop chat. You can ask
          about a snapshot even if Kova can’t operate the controls.
        </p>
      </div>
      <div className="cc-trial">
        <div className="arc" role="group" aria-label="Choose an app">
          {catalog.map((app, i) => (
            <button
              type="button"
              aria-label={app}
              title={app}
              key={app}
              aria-pressed={name === app}
              onClick={() => select(i)}
            >
              <AppMark name={app} />
            </button>
          ))}
        </div>
        <div className="demo-wrap">
          <div className="cc-product">
            {stage === 0 ? (
              <form
                className="try"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (valid) {
                    move(1);
                  }
                }}
              >
                <AppMark name={name} />
                <label>
                  <span>Open</span>
                  <input
                    value={custom}
                    maxLength={80}
                    placeholder={catalog[choice]}
                    aria-label="App name"
                    autoComplete="off"
                    onChange={(e) => {
                      edit(e.target.value);
                      copy(false);
                    }}
                  />
                </label>
                <button type="submit" disabled={!valid} aria-label="Preview opening this app">
                  <svg
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    width="22"
                    height="22"
                    strokeWidth="2"
                    fill="none"
                  >
                    <path d="M12 21V4M5 11l7-7 7 7" />
                  </svg>
                </button>
              </form>
            ) : (
              <div className="decision" aria-live="polite">
                <AppMark name={name} />
                <strong>
                  {stage === 1
                    ? "Open " + name + "?"
                    : stage === 2
                      ? "Launch approved"
                      : "Launch declined"}
                </strong>
                <p>
                  {stage === 1
                    ? "Check the app name before you approve. This example stays in your browser."
                    : stage === 2
                      ? "On desktop, Kova checks for an exact match. You choose separately whether to share a window."
                      : "Kova stops here. You can try another app at any time."}
                </p>
                {stage === 1 ? (
                  <div>
                    <button onClick={() => move(3)}>Don’t allow</button>
                    <button onClick={() => move(2)}>Allow once</button>
                  </div>
                ) : (
                  <div>
                    <button
                      onClick={() => {
                        move(0);
                        show(false);
                        copy(false);
                        edit("");
                      }}
                    >
                      Try another
                    </button>
                    <button
                      onClick={async (e) => {
                        const button = e.currentTarget;
                        try {
                          await navigator.clipboard.writeText(prompt);
                          if (button.isConnected) copy(true);
                        } catch {
                          if (button.isConnected) show(true);
                        }
                      }}
                    >
                      {copied ? "Copied" : "Copy request"}
                    </button>
                  </div>
                )}
                {fallback && <code>{prompt}</code>}
              </div>
            )}
          </div>
          <small>
            {!valid
              ? "Enter a display name without a file path or command."
              : stage === 0
                ? "Try an app name here. Launches run only in the desktop app."
                : "Example only. Real requests run in the desktop app."}
          </small>
        </div>
      </div>
    </section>
  );
}

function Examples({ initial }: { initial: number }) {
  const [windows, setWindows] = useState(false);
  const [index, select] = useState(initial);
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
      <h2 id="examples-title">See what Kova can do</h2>
      <p>
        Choose a task to see what Kova asks, what you approve and what happens next. These examples
        use sample data.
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
          <strong>Opening apps on {windows ? "Windows" : "Mac"}</strong>
          <br />
          {windows
            ? "Try “Open Microsoft Excel”. Use the full name listed in Start."
            : "Try “Open Figma”. Use the full name listed in Applications."}
        </p>
      </div>
    </section>
  );
}

const questions = [
  [
    "Which apps can I use?",
    "Ask for a desktop app by its exact installed name. If Kova can’t confirm a single supported match, open it yourself and choose Share a window. Kova can read a snapshot even when the app doesn’t offer controls it can operate. Protected windows may prevent capture.",
  ],
  [
    "Can Kova use a website?",
    "Open the page in your browser on the same computer, then select the browser window in the desktop app. Check which tabs, messages and account details are visible before sharing a snapshot.",
  ],
  [
    "What can Kova see?",
    "You choose a window and check its snapshot before sharing. Kova uses that still image to plan the task. If it needs another look, you choose a fresh snapshot within two minutes. Check every image for private information.",
  ],
  [
    "Which actions need approval?",
    "Ask every time is the default. Custom permissions let you allow, block or review listed apps, drafts and navigation. Always allow can skip those prompts. Other installed apps always ask before opening. Replacing text, toggling checkboxes and pressing buttons such as Preview still require your approval. Window sharing is always your choice.",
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
      <h2 id="cc-faq-title">Frequently asked questions</h2>
      {questions.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </section>
  );
}

function Story() {
  const story = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = story.current;
    const pin = el?.querySelector<HTMLElement>(".cc-guide-pin");
    if (!el || !pin) return;
    const articles = Array.from(pin.querySelectorAll("article"));
    const meters = pin.querySelectorAll<HTMLElement>(".cc-guide-meter i");
    const main = el.closest("main");
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    const ease = (x: number) => x * x * (3 - 2 * x);
    const update = () => {
      const { top, height } = el.getBoundingClientRect();
      const travel = height - pin.getBoundingClientRect().height;
      main?.toggleAttribute("data-cc-scrolled", scrollY > 1);
      // Pause briefly on each panel. Scrolling backward follows the same path.
      const progress = clamp(-top / Math.max(1, travel));
      const position =
        ease(clamp((progress - 0.085) / 0.315)) + ease(clamp((progress - 0.6) / 0.315));
      pin.style.setProperty("--pos", String(position));
      el.dataset.scene = String(Math.round(position));
      articles.forEach((article, i) => {
        const distance = clamp(Math.abs(i - position));
        article.style.setProperty("--opa", String(1 - 0.76 * distance));
        article.style.setProperty("--sc", String(1 - 0.075 * distance));
        article.style.setProperty("--lift", distance * 38 + "px");
        article.dataset.active = String(i === Math.round(position));
        meters[i].style.setProperty("--fill", String(clamp(1 + position - i)));
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(pin);
    observer.observe(el);
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <section id="cc-story" ref={story} className="cc-walkthrough" aria-labelledby="flowTitle">
      <div className="cc-guide-pin">
        <h2 id="flowTitle">From a message to a meeting agenda</h2>
        <div className="cc-flow-grid">
          <article>
            <div className="cc-flow-pic" aria-hidden="true">
              <div className="cc-flow-item cc-flow-paper cc-flow-ask">
                Use my computer to draft a meeting agenda.<span className="cc-guide-caret"></span>
                <div className="cc-flow-row">
                  <span className="cc-flow-circle">+</span>
                  <span className="cc-flow-end cc-flow-circle send">
                    <svg
                      width="58%"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.3"
                    >
                      <path d="M12 20V4M5 11L12 4L19 11" />
                    </svg>
                  </span>
                </div>
              </div>
            </div>
            <div>
              <h3>Ask in chat</h3>
              <p>Tell Kova what to draft and which topics to cover in your meeting.</p>
            </div>
          </article>
          <article>
            <div className="cc-flow-pic" aria-hidden="true">
              <div className="cc-flow-item cc-flow-paper">
                <div className="cc-flow-bubble">
                  <svg
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  >
                    <path d="M12 2L21 6V11Q21 18 12 22Q3 18 3 11V6Z M8 12L11 15L16 9" />
                  </svg>
                </div>
                <strong>Create a text draft?</strong>
                <div className="cc-flow-small">
                  Review progress, discuss blockers and agree on next steps.
                </div>
                <div className="cc-flow-row">
                  <span className="cc-flow-end cc-flow-pill">Cancel</span>
                  <span className="cc-flow-pill cc-guide-ok">Allow once</span>
                </div>
              </div>
            </div>
            <div>
              <h3>Review the request</h3>
              <p>
                Check the proposed text. Choose “Allow once” to create this draft without sharing a
                window.
              </p>
            </div>
          </article>
          <article>
            <div className="cc-flow-pic" aria-hidden="true">
              <div className="cc-flow-item cc-flow-doc">
                <div className="cc-flow-paper">
                  <div className="cc-flow-row cc-flow-file">
                    <svg
                      viewBox="0 0 18 22"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      fill="none"
                      strokeLinejoin="round"
                    >
                      <path d="M2 1H10L16 7V21H2Z M10 1V7H16 M5 11H13 M5 15H11" />
                    </svg>
                    Draft.txt
                  </div>
                  <strong>Meeting agenda</strong>
                  <div className="cc-flow-line">Review progress</div>
                  <div className="cc-flow-line">Discuss blockers</div>
                  <div className="cc-flow-line">Agree on next steps</div>
                </div>
              </div>
            </div>
            <div>
              <h3>Save your draft</h3>
              <p>
                Your agenda opens in TextEdit on Mac or Notepad on Windows. Use Save As to keep a
                copy.
              </p>
            </div>
          </article>
        </div>
        <div className="cc-guide-meter" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </div>
    </section>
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
  const [example, setExample] = useState({ initial: 0, version: 0 });

  const native = device === "desktop";
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="computer-guide">
        <Intro
          explore={(initial) =>
            setExample((current) => ({ initial, version: current.version + 1 }))
          }
        />
        <Launcher />
        <Story />
        <Examples initial={example.initial} key={example.version} />
        <ControlGuide />
        <section id="cc-start">
          <h2>Get started with Computer Control</h2>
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
