import linearLogo from "@/assets/plugins/linear.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./linear-showcase.css";

const styles = ["Issues", "Projects", "Cycles"] as const;
const examples = [
  [
    {
      title: "My issues",
      question: "What should I pick up before lunch?",
      answer:
        "Start with WEB-81. It’s the only urgent issue assigned to you, and fixing it will unblock two teammates. The receipt copy can wait until tomorrow.",
      visual: (
        <div className="ln-inbox">
          <b>Assigned to me</b>
          {[
            ["WEB-81", "Checkout freezes", "Urgent · Blocks 2"],
            ["WEB-93", "Receipt copy", "Tomorrow"],
            ["WEB-96", "Align icons", "Low priority"],
          ].map(([id, label, meta]) => (
            <div key={id}>
              <small>{id}</small>
              <b>{label}</b>
              <span>{meta}</span>
            </div>
          ))}
        </div>
      ),
    },
    {
      title: "Issue relations",
      question: "Who can unblock my iOS release?",
      answer:
        "Ask Priya for the status of API-92. Your upload fix depends on her token refresh change. Once it lands, retest uploads before signing off on the release.",
      visual: (
        <div className="ln-tree">
          <div>
            API-92 · Refresh tokens<small>Priya Shah · In progress</small>
          </div>
          <small>↓&#x3000;Blocks</small>
          <div>
            IOS-47 · Resume uploads<small>Assigned to you</small>
          </div>
          <small>↓&#x3000;Blocks</small>
          <div>IOS-51 · Release build</div>
        </div>
      ),
    },
    {
      title: "Activity",
      question: "Turn this bug thread into steps I can test.",
      answer:
        "On an iPhone, select a large photo, switch to another app, then return. Check whether the preview goes blank. Repeat on desktop to compare.",
      visual: (
        <div className="ln-thread">
          <b>IMG-16 · Blank preview</b>
          {[
            ["J", "Jo", "Only on my iPhone. Desktop looks fine."],
            ["R", "Rae", "I can reproduce it with a large photo after switching apps."],
          ].map(([initial, user, note]) => (
            <div key={user}>
              <i>{initial}</i>
              <section>
                <b>{user}</b>
                <div>{note}</div>
              </section>
            </div>
          ))}
        </div>
      ),
    },
  ],
  [
    {
      title: "Roadmap",
      question: "Can we still launch on Friday?",
      answer:
        "Friday is at risk. QA and launch now share the same day. Ask whether testing can start Thursday or move the release to Monday.",
      visual: (
        <div className="ln-road">
          <b>Mobile launch</b>
          <div>
            {["Mon", "Tue", "Wed", "Thu", "Fri"].map((x) => (
              <span key={x}>{x}</span>
            ))}
            <em>Build</em>
            <em>Review</em>
            <em>QA</em>
            <em>Ship</em>
          </div>
        </div>
      ),
    },
    {
      title: "Project updates",
      question: "Write a two-line update for my client.",
      answer:
        "“The new dashboard is ready for review. We’re waiting for the final sales data and will check in again on Thursday.”",
      visual: (
        <div className="ln-update">
          <b>Sales dashboard</b>
          <small>●&#x3000;At risk&#x3000; ·&#x3000; Tuesday</small>
          <div>Dashboard ready for review. Finance hasn’t sent the final dataset.</div>
          <hr />
          <small>Next check-in</small>
          <b>Thursday · Finance team</b>
        </div>
      ),
    },
    {
      title: "Milestones",
      question: "What can I show in tomorrow’s demo?",
      answer:
        "Show how to invite a teammate and choose a role. Skip the welcome email for now. Its delivery check is still open.",
      visual: (
        <div className="ln-check">
          <small>Onboarding / First team</small>
          <b>Demo readiness</b>
          <div>✓&#x3000;Invite a teammate</div>
          <div>✓&#x3000;Choose a role</div>
          <div>○&#x3000;Verify welcome email</div>
        </div>
      ),
    },
  ],
  [
    {
      title: "Cycle 18",
      question: "What changed after we started?",
      answer:
        "The team added five issues on Wednesday. You’ve finished eight of seventeen. Call out the extra work when you explain why nine issues remain.",
      visual: (
        <div className="ln-chart">
          <b>Scope and completed work</b>
          <small>12 → 17 in scope&#x3000; ·&#x3000; 8 done</small>
          <svg
            viewBox="0 0 300 125"
            role="img"
            aria-label="Scope increased from 12 to 17 on Wednesday. Completed issues rose from zero to eight."
          >
            <path d="M5 10H295M5 42H295M5 75H295M5 120H295" stroke="currentColor" opacity=".16" />
            <path d="M5 42H150V10H295" fill="none" stroke="#5795fa" strokeWidth="4" />
            <path d="M5 120L76 107L150 94L222 81L295 68V120Z" fill="#1ab891" opacity=".16" />
            <path
              d="M5 120L76 107L150 94L222 81L295 68"
              stroke="#1ab891"
              strokeWidth="4"
              fill="none"
            />
          </svg>
          <div>
            <span>Mon</span>
            <span>Wed · +5</span>
            <span>Fri</span>
          </div>
        </div>
      ),
    },
    {
      title: "My activity",
      question: "Draft my stand-up from yesterday’s changes.",
      answer:
        "“Yesterday I fixed the login loop. Today I’m testing passkeys. I need a test device before I can finish the Safari checks.”",
      visual: (
        <div className="ln-log">
          <b>My cycle · Sign-in</b>
          <div>
            <small>Yesterday · Done</small>AUTH-12&#x3000;Login loop
          </div>
          <div>
            <small>Today · In progress</small>AUTH-19&#x3000;Test passkeys
          </div>
          <div>
            <small>Blocked · Needs a device</small>WEB-44&#x3000;Safari checks
          </div>
        </div>
      ),
    },
    {
      title: "Cycle planning",
      question: "We’re three points over. What can move?",
      answer:
        "Move the three-point icon refresh to the next cycle. That keeps the two launch blockers in scope and brings the plan down to eight points.",
      visual: (
        <div className="ln-plan">
          <b>11 points planned · 8 available</b>
          <div className="ln-cap">
            <span />
            <span />
          </div>
          {[
            ["Fix payment retries", "5"],
            ["Repair sign-in", "3"],
            ["Refresh icons", "3"],
          ].map(([label, n], i) => (
            <div key={label}>
              <span>
                <small>{i < 2 ? "Launch blocker" : "Optional"}</small>
                {label}
              </span>
              <b>{n} pt</b>
            </div>
          ))}
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Does signing in connect my Linear workspace?",
    a: "No. Connecting Linear requires separate authorization. Check which workspace you select and review the permissions.",
  },
  {
    q: "Why can’t I find an issue?",
    a: "Check the workspace and team in Linear. Confirm you can open the issue there, then try the full issue ID.",
  },
  {
    q: "Will these examples change my projects?",
    a: "No. The issues, projects and cycles here are fictional. Switching views doesn’t read or update a workspace.",
  },
  {
    q: "How do I remove access?",
    a: "Disconnect Linear in Connections and review access in your Linear workspace settings.",
  },
] as const;
export function LinearShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Issues");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about linear-connection-showcase">
        <section className="about-intro" aria-labelledby="linear-connection-title">
          <p className="about-kicker">
            <img className="dark:invert" src={linearLogo} alt="Linear" width={36} height={36} />
          </p>
          <h1 id="linear-connection-title">Linear connection</h1>
          <p className="about-lead">
            Ask KovaGPT what to work on next, who can unblock you or what to say at stand-up.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="linear-connection-example" role="group" aria-label="Linear scenarios">
            <div className="linear-connection-options" role="group" aria-label="Linear examples">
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
              {examples[index].map((story, i) => {
                return (
                  <article key={story.title} className="linear-connection-preview">
                    <div className="linear-art" data-kind={(index + i) % 3}>
                      <div className="linear-file">
                        <div className="linear-bar">
                          <img
                            className="dark:invert"
                            src={linearLogo}
                            width={20}
                            height={20}
                            alt=""
                          />
                          {story.title}
                          <span>Linear</span>
                        </div>
                        <div className="linear-body">
                          <div
                            className={["linear-issue", "linear-project", "linear-cycle"][index]}
                          >
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={"linear-connection-panel" + (i === 1 ? " linear-reverse" : "")}
                    >
                      <p className={i === 0 ? "linear-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="ln-label">KovaGPT</b>
                      <p className={i === 0 ? "linear-connection-answer" : "text-muted-foreground"}>
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="linear-connection-caption">
              These examples are fictional. This page doesn’t access your Linear workspace.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your workspace.</h2>
            <p>
              Open Connections and check whether Linear is available. Select your workspace and
              review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Include the issue ID or project name in your question. Open the original issue in
              Linear to check the details.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your Linear workspace.</p>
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
        <section className="linear-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>
            Describe the connection problem without including private issue details or credentials.
          </p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
