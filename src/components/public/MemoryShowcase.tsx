import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./memory-showcase.css";

const modes = ["Memory on", "Memory off", "Temporary chat"] as const;
type Mode = (typeof modes)[number];

const questions = [
  {
    q: "What does Memory do?",
    a: "When enabled, Memory can retain useful notes across conversations, such as stable preferences.",
  },
  {
    q: "Can I change what is remembered?",
    a: "Review, edit, or delete saved notes using the available Memory controls in Settings.",
  },
  {
    q: "Does turning Memory off delete saved notes?",
    a: "Turning Memory off and deleting saved notes are separate actions. Review both controls in Settings.",
  },
  {
    q: "What about Temporary Chat?",
    a: "Temporary chats do not use or update memory. Consult the Privacy Policy for retention information.",
  },
] as const;

export function MemoryShowcase() {
  const [mode, setMode] = useState<Mode>("Memory on");
  const usesMemory = mode === "Memory on";
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about memory-showcase">
        <section className="about-intro" aria-labelledby="memory-title">
          <p className="about-kicker">KovaGPT / Memory</p>
          <h1 id="memory-title">Less repeating. More continuity.</h1>
          <p className="about-lead">
            Keep useful preferences across conversations, with control over what is remembered.
          </p>
          <div className="about-actions">
            <PublicAction to="/memory">Manage Memory</PublicAction>
            <PublicAction to="/help" secondary>
              Get help
            </PublicAction>
          </div>
          <div className="memory-example" role="group" aria-label="Illustrative Memory example">
            <div className="memory-options" role="group" aria-label="Example memory mode">
              {modes.map((label) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={mode === label}
                  onClick={() => setMode(label)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="memory-preview" aria-live="polite">
              <section className="memory-panel">
                <h2>Saved preferences</h2>
                <p>Keep explanations concise.</p>
                <p>Use metric measurements.</p>
                <p>Prefer examples with clear steps.</p>
                <span className="memory-state">
                  {usesMemory ? "Available to this example" : "Not used in this example"}
                </span>
              </section>
              <section className="memory-panel memory-conversation">
                <h2>New conversation</h2>
                <p className="memory-prompt">Help me plan a small herb garden.</p>
                <p className="memory-answer">
                  {usesMemory
                    ? "1. Choose a sunny spot. 2. Use a 30 cm planter. 3. Plant basil and mint separately."
                    : "Start by choosing a sunny spot and deciding which herbs you want to grow. Then select suitable containers and soil."}
                </p>
              </section>
            </div>
            <p className="memory-caption">
              Illustrative examples. Changing this preview does not change your account settings.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Keep the details that help.</h2>
            <p>
              Stable preferences can help KovaGPT adapt its responses without requiring the same
              background in every conversation.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Make changes when you need to.</h2>
            <p>Review, edit, or remove saved notes as your needs change.</p>
            <div className="about-actions">
              <PublicAction to="/memory" secondary>
                Review Memory
              </PublicAction>
            </div>
          </div>
        </section>
        <section className="about-principles">
          <h2>You choose what carries forward.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Turn Memory off</h3>
              <p>Choose whether to use Memory. Disabling it is separate from deleting notes.</p>
            </article>
            <article>
              <h3>Use Temporary Chat</h3>
              <p>Temporary chats do not use or update memory.</p>
              <PublicAction to="/privacy" secondary>
                Read the Privacy Policy
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="memory-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Make KovaGPT work your way.</h2>
          <p>Sign in to review your Memory settings.</p>
          <div className="about-actions">
            <PublicAction to="/memory">Manage Memory</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
