import githubLogo from "@/assets/plugins/github.svg";
import { GitBranch, Code2, GitCompare, CircleAlert, CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./github-connection-showcase.css";

const styles = ["Repository", "Issues", "Pull requests"] as const;
const examples = [
  {
    file: "events.ts",
    title: "Where does the calendar get its dates?",
    answer:
      "The calendar reads the events list in events.ts. Change the spring fair date there, then check the calendar preview.",
    lines: [
      "export const events = [",
      "  {",
      "    id: 18,",
      "    title: 'Spring fair',",
      "    date: '2027-05-08',",
      "    seats: 48,",
      "  },",
      "] as const;",
    ],
  },
  {
    file: "signup.test.ts",
    title: "Why can’t I register for the fair?",
    answer:
      "Issue #18 traces the rejection to the capacity check. With one seat left, the form still treats the event as full.",
    lines: [
      "test('last seat', () => {",
      "  const remaining = 1;",
      "",
      "  expect(",
      "    canJoin(remaining)",
      "  ).toBe(true);",
      "});",
      "// Received false",
    ],
  },
  {
    file: "signup.ts",
    title: "Does pull request #24 fix issue #18?",
    answer:
      "The new check lets someone book the last seat. The test passes with one seat left. Add a test for zero seats before merging.",
    lines: [
      "export function canJoin(",
      "  remaining: number",
      ") {",
      "- return remaining > 1;",
      "+ return remaining > 0;",
      "}",
      "",
      "// Last seat test passed",
    ],
  },
] as const;
function CodeScene({ index }: { index: number }) {
  const item = examples[index];
  const Icon = [Code2, CircleAlert, GitCompare][index];
  const Status = index === 1 ? XCircle : CheckCircle2;
  return (
    <div className="gh-scene" data-scene={index}>
      <div className="gh-window">
        <div className="gh-row">
          <img src={githubLogo} alt="" width={20} height={20} className="invert" />
          garden-club / web{" "}
          <span>
            <GitBranch size={14} />
            {index === 2 ? "fix/seats" : "main"}
          </span>
        </div>
        <div className="gh-row gh-file">
          <Icon size={17} />
          {item.file}
          <span>{["TypeScript", "Issue #18", "PR #24"][index]}</span>
        </div>
        <div className="gh-source">
          {item.lines.map((line, i) => (
            <div
              key={i}
              className={line.startsWith("+") ? "gh-add" : line.startsWith("-") ? "gh-del" : ""}
            >
              <span aria-hidden="true">{i + 1}</span>
              <code>
                {line
                  .split(
                    /(\/\/.*|'[^']*'|\b(?:export|const|function|return|as|number|true|test|expect|toBe|canJoin|[0-9]+)\b)/g,
                  )
                  .map((part, k) => (
                    <span
                      key={k}
                      className={
                        part.startsWith("//")
                          ? "gh-comment"
                          : part.startsWith("'")
                            ? "gh-string"
                            : /^(test|expect|toBe|canJoin)$/.test(part)
                              ? "gh-call"
                              : /^(true|[0-9]+)$/.test(part)
                                ? "gh-value"
                                : k % 2
                                  ? "gh-key"
                                  : ""
                      }
                    >
                      {part}
                    </span>
                  ))}
              </code>
            </div>
          ))}
        </div>
        <div className="gh-row gh-status">
          <Status size={16} />
          {["Calendar data", "1 test failed", "1 test passed"][index]}
          <span>{["events.ts", "Expected true", "+1   −1"][index]}</span>
        </div>
      </div>
    </div>
  );
}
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
          <p className="about-kicker">
            <img src={githubLogo} alt="GitHub" width={36} height={36} className="dark:invert" />
          </p>
          <h1 id="github-connection-title">GitHub connection</h1>
          <p className="about-lead">
            Trace a bug from the first report to the line of code that fixes it.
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
              <CodeScene index={styles.indexOf(style)} />
              <section className="github-connection-panel">
                <p className="github-connection-state">{style}</p>
                <h2>{examples[styles.indexOf(style)].title}</h2>
                <p className="github-connection-answer">{examples[styles.indexOf(style)].answer}</p>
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
