import "@/components/public/getting-started-review.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";

export const Route = createFileRoute("/getting-started")({
  head: () => ({
    meta: [
      { title: "KovaGPT Onboarding" },
      {
        name: "description",
        content:
          "Learn how to start chatting, choose modes, generate images, check usage, and get support with KovaGPT.",
      },
      { property: "og:title", content: "Getting Started with KovaGPT" },
      {
        property: "og:description",
        content:
          "Learn how to start chatting, choose modes, generate images, check usage, and get support with KovaGPT.",
      },
      { property: "og:url", content: "https://kovagpt.com/getting-started" },
    ],
    links: [{ rel: "canonical", href: "https://kovagpt.com/getting-started" }],
  }),
  component: GettingStartedPage,
});

const STEPS = [
  [
    "Start a chat",
    "Ask a question, request help, or choose a starter prompt from the chat screen.",
    "Open KovaGPT",
    "/",
    "Start with a question.",
    "Explain a topic I want to learn about.",
    "Ask a follow-up to explore the answer in more detail.",
  ],
  [
    "Choose a mode",
    "Free uses Argon Lite, or Argon Medium with Thinking enabled. Plus includes all seven models through Max; Pro includes all seven through Ultra.",
    "Explore modes",
    "/modes",
    "Pick the right level of reasoning.",
    "Choose a mode that suits your task.",
    "Model availability and reasoning levels depend on your plan.",
  ],
  [
    "Save your work",
    "Sign in to use account-backed features including projects, Library, uploads and image generation. Browser history alone is not a guaranteed cross-device archive.",
    "Log in",
    "/login",
    "Keep your work organized.",
    "Create a project for a recurring topic.",
    "Sign in to access account-backed features.",
  ],
  [
    "Create images",
    "Verified, signed-in accounts can generate images within their daily quota when the configured image provider is available.",
    "Explore images",
    "/ai-image-generator",
    "Turn an idea into an image.",
    "Describe an illustration with a subject, mood and colors.",
    "Refine your description to change the result.",
  ],
  [
    "Check your usage",
    "Signed-in users can view daily usage in Settings → Usage. Check your plan to understand available features and limits.",
    "View pricing",
    "/pricing",
    "Understand your plan.",
    "Review usage before starting a larger task.",
    "Allowances depend on the plan and feature.",
  ],
  [
    "Get help",
    "Find guidance in the Help Center or contact support@kovagpt.com if you need assistance.",
    "Visit Help Center",
    "/help",
    "Find the answers you need.",
    "Search the Help Center for a topic.",
    "Contact support if the guidance does not resolve your issue.",
  ],
] as const;

const PROMPTS = [
  [
    "Writing",
    "Make your ideas clearer",
    "Rewrite this paragraph to make it concise and easy to understand, while keeping my original meaning.",
    "/ai-writer",
  ],
  [
    "Learning",
    "Understand something new",
    "Explain a topic I want to learn about in simple terms, then quiz me with three practice questions.",
    "/study-assistant",
  ],
  [
    "Coding",
    "Work through a coding problem",
    "Help me debug this code. Explain the cause of the problem and suggest a fix.",
    "/code-helper",
  ],
  [
    "Research",
    "Explore a question",
    "Help me research a topic. Organize the key questions and identify reliable sources to check.",
    "/research-assistant",
  ],
  [
    "Images",
    "Describe a visual idea",
    "Create an illustration of a quiet city at sunrise, with soft colors and a clean editorial style.",
    "/images",
  ],
] as const;

type CopyStatus = "idle" | "copied" | "error";

function GettingStartedPage() {
  const [selectedStep, setSelectedStep] = useState(0);
  const [selectedPrompt, setSelectedPrompt] = useState(0);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const copySequence = useRef(0);
  const step = STEPS[selectedStep];
  const prompt = PROMPTS[selectedPrompt];

  function choosePrompt(index: number) {
    copySequence.current++;
    setSelectedPrompt(index);
    setCopyStatus("idle");
  }

  async function copyPrompt() {
    const sequence = ++copySequence.current;
    try {
      await navigator.clipboard.writeText(prompt[2]);
      if (sequence === copySequence.current) setCopyStatus("copied");
    } catch {
      if (sequence === copySequence.current) setCopyStatus("error");
    }
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="getting-started-review">
        <section className="gs-hero">
          <p className="gs-eyebrow">Getting started</p>
          <h1>Get started with KovaGPT</h1>
          <p className="gs-lead">
            From your first question to your next big idea, learn how to make KovaGPT part of your
            everyday work.
          </p>
          <div className="gs-actions">
            <Link to="/" className="gs-pill">
              Open KovaGPT <span aria-hidden="true">↗</span>
            </Link>
            <a href="#guide" className="gs-pill gs-secondary">
              Explore the guide <span aria-hidden="true">↓</span>
            </a>
          </div>
        </section>
        <section id="guide" aria-labelledby="gs-guide-title">
          <div className="gs-section-title">
            <h2 id="gs-guide-title">Your first steps</h2>
            <small aria-live="polite">
              Step {selectedStep + 1} of {STEPS.length}
            </small>
          </div>
          <div className="gs-guide">
            <div className="gs-steps" role="group" aria-label="Onboarding steps">
              {STEPS.map((item, index) => (
                <button
                  key={item[0]}
                  type="button"
                  className="gs-step"
                  aria-pressed={index === selectedStep}
                  onClick={() => setSelectedStep(index)}
                >
                  <span className="gs-num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>{item[0]}</span>
                  <span className="gs-step-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              ))}
            </div>
            <article className="gs-detail" aria-labelledby="gs-step-title">
              <div>
                <p className="gs-eyebrow">Step {String(selectedStep + 1).padStart(2, "0")}</p>
                <h2 id="gs-step-title">{step[0]}</h2>
                <p className="gs-desc">{step[1]}</p>
                <div className="gs-example">
                  <h3>{step[4]}</h3>
                  <p className="gs-extext">{step[5]}</p>
                  <p className="gs-exnote">{step[6]}</p>
                </div>
              </div>
              <div className="gs-detail-bottom">
                <Link to={step[3]} className="gs-pill">
                  {step[2]} <span aria-hidden="true">↗</span>
                </Link>
                <div className="gs-move">
                  <button
                    type="button"
                    aria-label="Previous step"
                    disabled={selectedStep === 0}
                    onClick={() => setSelectedStep((index) => Math.max(0, index - 1))}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    aria-label="Next step"
                    disabled={selectedStep === STEPS.length - 1}
                    onClick={() =>
                      setSelectedStep((index) => Math.min(STEPS.length - 1, index + 1))
                    }
                  >
                    →
                  </button>
                </div>
              </div>
            </article>
          </div>
        </section>
        <section className="gs-prompts" id="prompts" aria-labelledby="gs-prompts-title">
          <div className="gs-section-title">
            <h2 id="gs-prompts-title">Find your first prompt</h2>
          </div>
          <p className="gs-intro">Choose a starting point, copy a prompt, and make it your own.</p>
          <div className="gs-categories" role="group" aria-label="Starter prompt categories">
            {PROMPTS.map((item, index) => (
              <button
                key={item[0]}
                type="button"
                className="gs-category"
                aria-pressed={index === selectedPrompt}
                onClick={() => choosePrompt(index)}
              >
                {item[0]}
              </button>
            ))}
          </div>
          <article className="gs-prompt-card">
            <div>
              <h3>
                <Link to={prompt[3]}>{prompt[1]}</Link>
              </h3>
              <p>
                Try this prompt in a new conversation. Add your own context for a more useful
                answer.
              </p>
            </div>
            <div className="gs-prompt-copy">
              <blockquote>{prompt[2]}</blockquote>
              <div className="gs-copyrow">
                <button type="button" className="gs-copy" onClick={() => void copyPrompt()}>
                  <svg
                    fill="none"
                    height="17"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    viewBox="0 0 24 24"
                    width="17"
                    aria-hidden="true"
                  >
                    <rect height="12" rx="3" width="12" x="8" y="8" />
                    <path d="M16 5H7a3 3 0 0 0-3 3v9" />
                  </svg>
                  <span>
                    {copyStatus === "copied"
                      ? "Copied"
                      : copyStatus === "error"
                        ? "Try again"
                        : "Copy prompt"}
                  </span>
                </button>
                <span className="gs-status" role="status">
                  {copyStatus === "copied"
                    ? "Copied to clipboard"
                    : copyStatus === "error"
                      ? "Could not copy. Select the prompt manually."
                      : ""}
                </span>
              </div>
            </div>
          </article>
        </section>
        <section className="gs-support">
          <div>
            <h2>Need a little help?</h2>
            <p>Explore answers or reach out to our support team.</p>
          </div>
          <div className="gs-links">
            <Link to="/help" className="gs-pill">
              Help Center
            </Link>
            <Link to="/contact-support" className="gs-pill gs-secondary">
              Contact support
            </Link>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
