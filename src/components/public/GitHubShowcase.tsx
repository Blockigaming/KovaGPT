import githubLogo from "@/assets/plugins/github.svg";
import { GitBranch, Code2, GitCompare, CircleAlert, CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./github-connection-showcase.css";

const styles = ["Repository", "Issues", "Pull requests"] as const;
const calendar = [
  {
    file: "events.ts",
    label: "Calendar data",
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
    issue: 18,
    expected: "true",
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
    pr: 24,
    branch: "fix/seats",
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
const reminders = [
  {
    file: "reminders.ts",
    label: "Email schedule",
    title: "When do reminders go out?",
    answer:
      "The reminder runs at 9 a.m. New York time, one day before the event. Change daysBefore to give volunteers more notice.",
    lines: [
      "export const reminder = {",
      "  daysBefore: 1,",
      "  hour: 9,",
      "  zone: 'America/New_York',",
      "  channel: 'email',",
      "  enabled: true,",
      "} as const;",
    ],
  },
  {
    file: "mail.test.ts",
    issue: 21,
    expected: "1 email",
    title: "Why did I get two reminders?",
    answer:
      "Issue #21 shows what happens when the same address appears twice on the volunteer list. The mailer sends one message per entry.",
    lines: [
      "test('one email', () => {",
      "  const a = 'a@example.org';",
      "  const sent = send([a, a]);",
      "",
      "  expect(sent).toBe(1);",
      "});",
      "// Received 2",
    ],
  },
  {
    file: "mail.ts",
    pr: 27,
    branch: "fix/mail",
    title: "Will #27 stop duplicate emails?",
    answer:
      "The loop now visits each distinct address once. It handles exact duplicates, but an extra space still makes an address look different.",
    lines: [
      "export function send(",
      "  list: string[]",
      ") {",
      "+ const unique = new Set(list);",
      "- for (const to of list)",
      "+ for (const to of unique)",
      "    notify(to);",
      "  return sentCount();",
      "}",
    ],
  },
] as const;
const search = [
  {
    file: "plants.ts",
    label: "Plant catalog",
    title: "Where do the search results come from?",
    answer:
      "The catalog filters plant names in the browser. A match can occur anywhere in the name, so “mint” also finds “Peppermint”.",
    lines: [
      "const plants = [",
      "  'Peppermint', 'Basil',",
      "  'Rosemary', 'Thyme',",
      "];",
      "export const find =",
      "  (q: string) =>",
      "    plants.filter(name =>",
      "      name.includes(q));",
    ],
  },
  {
    file: "find.test.ts",
    issue: 23,
    expected: "1 match",
    title: "Why does “basil” return nothing?",
    answer:
      "Issue #23 reproduces the mismatch with one search. The catalog stores “Basil” with a capital B, and the filter compares letters exactly.",
    lines: [
      "test('lowercase', () => {",
      "  const hits = find('basil');",
      "",
      "  expect(hits.length)",
      "    .toBe(1);",
      "});",
      "// Received 0",
    ],
  },
  {
    file: "plants.ts",
    pr: 29,
    branch: "fix/search",
    title: "Does #29 keep the original spelling?",
    answer:
      "Yes. The filter lowercases both strings for the comparison and returns the original plant names. The results still display “Basil”.",
    lines: [
      "export const find =",
      "  (q: string) =>",
      "    plants.filter(name =>",
      "-     name.includes(q));",
      "+     name.toLowerCase()",
      "+       .includes(",
      "+         q.toLowerCase()",
      "+       ));",
    ],
  },
] as const;
const examples = [calendar, reminders, search] as const;
type Example = (typeof examples)[number][number];
function CodeScene({ index, item, tone }: { index: number; item: Example; tone: number }) {
  const Icon = [Code2, CircleAlert, GitCompare][index];
  const Status = index === 1 ? XCircle : CheckCircle2;
  return (
    <div className="gh-scene" data-scene={tone}>
      <div className="gh-window">
        <div className="gh-row">
          <img src={githubLogo} alt="" width={20} height={20} className="invert" />
          garden-club / web{" "}
          <span>
            <GitBranch size={14} />
            {"branch" in item ? item.branch : "main"}
          </span>
        </div>
        <div className="gh-row gh-file">
          <Icon size={17} />
          {item.file}
          <span>
            {"issue" in item
              ? `Issue #${item.issue}`
              : "pr" in item
                ? `PR #${item.pr}`
                : "TypeScript"}
          </span>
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
        <div className="gh-row gh-status" style={{ color: index === 1 ? "#ff9c96" : "#7af2be" }}>
          <Status size={16} />
          {"label" in item ? item.label : "issue" in item ? "1 test failed" : "1 test passed"}
          <span>
            {"issue" in item
              ? `Expected ${item.expected}`
              : "pr" in item
                ? `+${item.lines.filter((line) => line.startsWith("+")).length}  −1`
                : item.file}
          </span>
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
  const index = styles.indexOf(style);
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
          <div className="github-connection-example" role="group" aria-label="GitHub scenarios">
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
            <div aria-live="polite" className="grid gap-12 lg:gap-20">
              {examples.map((group, i) => {
                const item = group[index];
                return (
                  <article key={item.file} className="github-connection-preview">
                    <CodeScene index={index} item={item} tone={(index + i) % 3} />
                    <section
                      className={
                        "github-connection-panel" + (i === 1 ? " min-[961px]:order-first" : "")
                      }
                    >
                      <p className={i === 0 ? "github-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : i === 1 ? "Email reminders" : "Plant search"}
                      </p>
                      <h2>{item.title}</h2>
                      <p className={i === 0 ? "github-connection-answer" : "text-muted-foreground"}>
                        {item.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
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
