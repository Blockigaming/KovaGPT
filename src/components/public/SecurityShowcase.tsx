import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./security-controls-showcase.css";

const styles = ["Sign-in", "Sessions", "Apps"] as const;
const examples = [
  [
    "A new device asks you to sign in.",
    "Open KovaGPT directly and use your passkey or verification method. Never share a sign-in code.",
  ],
  [
    "A laptop you no longer use is still signed in.",
    "Review active sessions and sign out the old laptop. If you don’t recognize it, secure your account and contact support.",
  ],
  [
    "A calendar app asks to edit events.",
    "If you only need to read your schedule, look for read-only access. Decline the request if the permissions are too broad.",
  ],
] as const;
const questions = [
  {
    q: "What if I receive a code I didn’t request?",
    a: "Keep the code private. Open KovaGPT directly to review your account and report any unfamiliar activity.",
  },
  {
    q: "Does signing out disconnect my apps?",
    a: "Signing out ends a session. Review connected apps separately to remove any access you no longer want.",
  },
  {
    q: "Can a connected app see all my projects?",
    a: "Connecting a service does not automatically grant membership in your projects. Review each project’s members and the permissions you grant each app.",
  },
  {
    q: "What should I include in a support request?",
    a: "Describe what happened and when you noticed it. Leave out passwords, verification codes and recovery keys.",
  },
] as const;
export function SecurityShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Sign-in");
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about security-controls-showcase">
        <section className="about-intro" aria-labelledby="security-controls-title">
          <p className="about-kicker">KovaGPT / Security</p>
          <h1 id="security-controls-title">Security controls</h1>
          <p className="about-lead">
            Review how you sign in, which devices have access and what connected apps can do.
          </p>
          <div className="about-actions">
            <PublicAction to="/security">Explore security</PublicAction>
            <PublicAction to="/help" secondary>
              Get help
            </PublicAction>
          </div>
          <div className="security-controls-example" role="group" aria-label="Security scenarios">
            <div className="security-controls-options" role="group" aria-label="Security topic">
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
            <div className="security-controls-preview" aria-live="polite">
              <section className="security-controls-panel">
                <h2>What happened</h2>

                <p className="security-controls-state">{style}</p>
                <p>{examples[styles.indexOf(style)][0]}</p>
              </section>
              <section className="security-controls-panel">
                <h2>What to do</h2>

                <p className="security-controls-answer">{examples[styles.indexOf(style)][1]}</p>
              </section>
            </div>
            <p className="security-controls-caption">
              These examples use fictional activity. Your account stays unchanged.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Check the request.</h2>
            <p>
              If a sign-in prompt arrives unexpectedly, pause before approving it. Check the device
              and the account first.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Limit access.</h2>
            <p>
              Give each app only the permissions it needs. Remove connections you no longer use.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Get help with access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Account access</h3>
              <p>Find help signing in or recovering your account.</p>
              <PublicAction to="/help/login" secondary>
                Sign-in help
              </PublicAction>
            </article>
            <article>
              <h3>Connected apps</h3>
              <p>Review how to manage access to an outside service.</p>
              <PublicAction to="/help/connections" secondary>
                Connection help
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="security-controls-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Something look unfamiliar?</h2>
          <p>Report unexpected activity to KovaGPT support.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
