import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./github-connection-showcase.css";

const styles = ["Repository", "Issues", "Pull requests"] as const;
const examples = [
  [
    "Where do I change the event dates in the garden club website?",
    "The calendar reads its dates from events.json. Edit the spring fair entry there, then check the calendar preview.",
  ],
  [
    "Which issue is blocking registration for the spring fair?",
    "Issue #18 reports that the registration form rejects valid email addresses. The team is waiting for a fix before opening registration.",
  ],
  [
    "Does pull request #24 fix the registration problem?",
    "It updates email validation and adds a test for addresses with a plus sign. The mobile form still needs a manual check.",
  ],
] as const;
const questions = [
  {
    q: "Does signing in with GitHub connect my repositories?",
    a: "No. Signing in identifies your account. Repository access requires separate authorization in Connections.",
  },
  {
    q: "Why is a repository missing?",
    a: "Check which GitHub account you authorized and which repositories you selected. Your organization may also require approval.",
  },
  {
    q: "Can I review a pull request without merging it?",
    a: "Yes. Ask about the changes and check the diff and test results in GitHub before deciding whether to merge.",
  },
  {
    q: "How do I remove access?",
    a: "Disconnect GitHub in Connections and review the authorization in your GitHub account settings.",
  },
] as const;
export function GitHubShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Repository");
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about github-connection-showcase">
        <section className="about-intro" aria-labelledby="github-connection-title">
          <p className="about-kicker">KovaGPT / GitHub</p>
          <h1 id="github-connection-title">GitHub connection</h1>
          <p className="about-lead">
            Ask about code, follow an issue or review a pull request in a repository you choose.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="github-connection-example" aria-label="GitHub scenarios">
            <div className="github-connection-options" role="group" aria-label="GitHub activity">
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
            <div className="github-connection-preview" aria-live="polite">
              <section className="github-connection-panel">
                <h2>Your question</h2>

                <p className="github-connection-state">{style}</p>
                <p>{examples[styles.indexOf(style)][0]}</p>
              </section>
              <section className="github-connection-panel">
                <h2>Example answer</h2>

                <p className="github-connection-answer">{examples[styles.indexOf(style)][1]}</p>
              </section>
            </div>
            <p className="github-connection-caption">
              These examples use a fictional garden club website. No repository is connected here.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose a repository.</h2>
            <p>
              Open Connections and check whether GitHub is available. Authorize the account and
              repositories you want to use.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Include the repository name and issue or pull request number. Compare the answer with
              the original discussion and code.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Using GitHub to sign in is separate from granting access to your code.</p>
              <PublicAction to="/help/login" secondary>
                Sign-in help
              </PublicAction>
            </article>
            <article>
              <h3>Permissions</h3>
              <p>
                Review which services can access your work and remove permissions you no longer
                need.
              </p>
              <PublicAction to="/features/security" secondary>
                Security controls
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="github-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Describe the connection problem without including tokens or private code.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
