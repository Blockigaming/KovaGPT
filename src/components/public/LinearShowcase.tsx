import linearLogo from "@/assets/plugins/linear.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./linear-showcase.css";

const styles = ["Issues", "Projects", "Cycles"] as const;
const stories = [
  {
    topic: "Mobile",
    name: "Mobile checkout",
    id: "APP-124",
    title: "Keep the cart after sign-in",
    owner: "Ava Chen",
    status: "In progress",
    next: "Test guest checkout",
    done: 6,
    active: 2,
    todo: 2,
    cycle: 18,
    questions: [
      "Who’s fixing the empty cart?",
      "What’s next for checkout?",
      "How much work is left in Cycle 18?",
    ],
    answers: [
      "Ava Chen is working on APP-124. The fix should keep items in the cart when a shopper signs in.",
      "Six of ten issues are complete. The next milestone is to test guest checkout.",
      "Four issues remain. Two are in progress and two haven’t started.",
    ],
  },
  {
    topic: "Search",
    name: "Search redesign",
    id: "WEB-208",
    title: "Keep filters when going back",
    owner: "Eli Park",
    status: "In review",
    next: "Review keyboard navigation",
    done: 9,
    active: 3,
    todo: 0,
    cycle: 19,
    questions: [
      "Is the filter fix ready?",
      "What should we review next?",
      "Has every issue been started?",
    ],
    answers: [
      "WEB-208 is in review with Eli Park. It still needs approval before it can be marked complete.",
      "Keyboard navigation is the next milestone. Nine of the twelve issues are complete.",
      "Yes. Nine issues are done and the other three are underway. Nothing is waiting to start.",
    ],
  },
  {
    topic: "Platform",
    name: "Photo uploads",
    id: "API-317",
    title: "Resume interrupted uploads",
    owner: "Sam Rivera",
    status: "To do",
    next: "Test on a slow connection",
    done: 4,
    active: 1,
    todo: 3,
    cycle: 20,
    questions: [
      "Who owns upload recovery?",
      "How far along is the project?",
      "What’s waiting to start?",
    ],
    answers: [
      "Sam Rivera owns API-317. The issue is still on the to-do list.",
      "Four of eight issues are complete. Testing uploads over a slow connection is the next milestone.",
      "Three issues haven’t started, including upload recovery. One more is in progress.",
    ],
  },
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
function LinearPreview({ story, index }: { story: (typeof stories)[number]; index: number }) {
  const total = story.done + story.active + story.todo;
  const percent = Math.round((story.done / total) * 100);
  return (
    <div className="linear-art" data-kind={index}>
      <div className="linear-file">
        <div className="linear-bar">
          <img className="dark:invert" src={linearLogo} width={22} height={22} alt="" />
          {story.name}
          <span>{styles[index]}</span>
        </div>
        <div className="linear-body">
          {index === 0 ? (
            <div className="linear-issue">
              <small>{story.id}</small>
              <strong>{story.title}</strong>
              <div className="linear-meta">
                <span>{story.status}</span>
                {story.owner}
              </div>
            </div>
          ) : index === 1 ? (
            <div className="linear-project">
              <strong>{percent}% complete</strong>
              <div className="linear-meter">
                <span style={{ width: percent + "%" }} />
              </div>
              <small>
                {story.done} of {total} issues done
              </small>
              <div>Next · {story.next}</div>
            </div>
          ) : (
            <div className="linear-cycle">
              <strong>Cycle {story.cycle}</strong>
              <div className="linear-blocks" aria-hidden="true">
                {Array.from({ length: total }, (_, i) => (
                  <span
                    key={i}
                    data-state={
                      i < story.done ? "done" : i < story.done + story.active ? "active" : "todo"
                    }
                  />
                ))}
              </div>
              {["Done", "In progress", "To do"].map((label, i) => (
                <div className="linear-row" key={label}>
                  <i />
                  {label}
                  <b>{[story.done, story.active, story.todo][i]}</b>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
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
            Find an issue, check project progress and see what’s left in a cycle.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="linear-connection-example" aria-label="Linear scenarios">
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
              {stories.map((story, i) => {
                return (
                  <article key={story.name} className="linear-connection-preview">
                    <LinearPreview story={story} index={index} />
                    <section
                      className={"linear-connection-panel" + (i === 1 ? " linear-reverse" : "")}
                    >
                      <p className={i === 0 ? "linear-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.topic}
                      </p>
                      <h2>{story.questions[index]}</h2>
                      <p className={i === 0 ? "linear-connection-answer" : "text-muted-foreground"}>
                        {story.answers[index]}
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
