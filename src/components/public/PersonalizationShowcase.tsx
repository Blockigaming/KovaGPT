import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./personalization-showcase.css";

const styles = ["Concise", "Detailed", "Step by step"] as const;
const answers = [
  "Choose a sunny spot, use a container with drainage, and water when the soil feels dry.",
  "Most herbs grow well in a sunny spot. Choose a container with drainage holes and suitable potting soil. Check the soil regularly and water when it feels dry.",
  "1. Choose a sunny spot. 2. Fill a draining container with potting soil. 3. Plant your herbs. 4. Check the soil before watering.",
] as const;

const questions = [
  {
    q: "Where can I change my preferences?",
    a: "Open Settings to review the available appearance and response preferences.",
  },
  {
    q: "Do preferences guarantee a particular answer?",
    a: "No. Instructions can influence responses, but they do not guarantee accuracy.",
  },
  {
    q: "Are project instructions separate?",
    a: "Keep project-specific guidance in the relevant project rather than in global preferences.",
  },
  {
    q: "Can I manage Memory separately?",
    a: "Yes. Review the available Memory controls separately from appearance and response preferences.",
  },
] as const;

export function PersonalizationShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Concise");
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about personalization-showcase">
        <section className="about-intro" aria-labelledby="personalization-title">
          <p className="about-kicker">KovaGPT / Personalization</p>
          <h1 id="personalization-title">Make KovaGPT yours.</h1>
          <p className="about-lead">
            Adjust your workspace and response preferences to suit the way you work.
          </p>
          <div className="about-actions">
            <PublicAction to="/settings/general">Open Settings</PublicAction>
            <PublicAction to="/help" secondary>
              Get help
            </PublicAction>
          </div>
          <div
            className="personalization-example"
            role="group"
            aria-label="Illustrative response preferences"
          >
            <div
              className="personalization-options"
              role="group"
              aria-label="Example response style"
            >
              {styles.map((label) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={style === label}
                  onClick={() => setStyle(label)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="personalization-preview" aria-live="polite">
              <section className="personalization-panel">
                <h2>Your preferences</h2>
                <p>Response style</p>
                <p className="personalization-state">{style}</p>
                <p>Choose guidance that fits the task.</p>
              </section>
              <section className="personalization-panel">
                <h2>Example conversation</h2>
                <p className="personalization-prompt">How do I start an herb garden?</p>
                <p className="personalization-answer">{answers[styles.indexOf(style)]}</p>
              </section>
            </div>
            <p className="personalization-caption">
              Illustrative responses. This preview does not change your account settings.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>A workspace that fits.</h2>
            <p>Review appearance and available sidebar controls in Settings.</p>
          </div>
          <div className="about-editorial-copy">
            <h2>Guide the response.</h2>
            <p>
              Keep instructions concise and specific. Preferences influence responses without
              guaranteeing accuracy.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Keep preferences in the right place.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Memory</h3>
              <p>Review what is remembered using the available Memory controls.</p>
              <PublicAction to="/features/memory" secondary>
                Explore Memory
              </PublicAction>
            </article>
            <article>
              <h3>Projects</h3>
              <p>Keep project instructions focused on the work in that project.</p>
              <PublicAction to="/features/projects" secondary>
                Explore Projects
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="personalization-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Work your way.</h2>
          <p>Sign in to review your preferences.</p>
          <div className="about-actions">
            <PublicAction to="/settings/general">Open Settings</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
