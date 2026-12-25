import notionLogo from "@/assets/plugins/notion.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./notion-showcase.css";

const styles = ["Pages", "Tasks", "Notes"] as const;
const stories = [
  {
    topic: "Editorial",
    name: "The spring issue",
    title: "Cover story",
    body: "Photograph the ferry at sunrise. Pair the image with a first-person account from the captain.",
    tasks: ["Interview the captain", "Choose the cover photo", "Send the proof to print"],
    author: "Mira",
    decision: "Use the wide shot of the ferry. Keep the masthead above the horizon.",
    date: "April 8",
    questions: [
      "What’s on the cover?",
      "What’s left before printing?",
      "Which photo did we choose?",
    ],
    answers: [
      "The cover pairs a sunrise photograph of the ferry with the captain’s account of the crossing.",
      "The interview is done. Choose the photo, then send the proof to the printer.",
      "Mira’s notes say to use the wide shot and place the masthead above the horizon.",
    ],
  },
  {
    topic: "Product design",
    name: "Studio handbook",
    title: "Design critiques",
    body: "Share a prototype one day ahead. Open each review with a question about the flow you want to test.",
    tasks: ["Book the studio", "Share the prototype", "Write a review question"],
    author: "Leo",
    decision: "Start with the checkout flow. Test whether people can change the delivery date.",
    date: "April 10",
    questions: [
      "How should I prepare for a critique?",
      "What should I do after booking?",
      "What did we decide to test?",
    ],
    answers: [
      "Share your prototype a day in advance. Bring one question about the flow you want people to try.",
      "Send out the prototype and write a question for reviewers. The studio is already booked.",
      "Leo recorded a specific checkout task. Ask reviewers to change the delivery date and watch where they hesitate.",
    ],
  },
  {
    topic: "Community",
    name: "Neighborhood market",
    title: "Vendor guide",
    body: "Unload at the east gate from 7 to 8 am. Move vehicles to the school lot before the market opens at 9.",
    tasks: ["Confirm the stall map", "Print parking passes", "Post signs at the gate"],
    author: "Nia",
    decision: "Move the welcome desk to the oak tree so the east gate stays clear for deliveries.",
    date: "April 12",
    questions: [
      "Where do vendors unload?",
      "Are we ready for arrivals?",
      "Why did the welcome desk move?",
    ],
    answers: [
      "Vendors can unload at the east gate between 7 and 8 am. They should park in the school lot before 9.",
      "The stall map is confirmed. Parking passes still need printing, and the gate needs signs.",
      "Nia’s notes place the desk under the oak tree to keep the gate clear for deliveries.",
    ],
  },
] as const;
const questions = [
  {
    q: "Does signing in connect my Notion workspace?",
    a: "No. Connecting Notion requires separate authorization. Review the workspace and pages you share.",
  },
  {
    q: "Why is a page missing?",
    a: "Check that you selected the right workspace and shared the page with the connection. Confirm you can still open it in Notion.",
  },
  {
    q: "Do these examples change my tasks?",
    a: "No. The pages, checklists and notes here are fictional. Switching views doesn’t read or update your workspace.",
  },
  {
    q: "How do I remove access?",
    a: "Disconnect Notion in Connections and review the integration permissions in your Notion workspace.",
  },
] as const;
function NotionPreview({ story, index }: { story: (typeof stories)[number]; index: number }) {
  return (
    <div className="notion-art" data-kind={index}>
      <div className="notion-file">
        <div className="notion-bar">
          <img src={notionLogo} width={22} height={22} alt="" />
          {story.name}
          <span>{styles[index]}</span>
        </div>
        <div className="notion-body">
          {index === 0 ? (
            <div className="notion-page">
              <small>{story.topic}</small>
              <strong>{story.title}</strong>
              {story.body}
            </div>
          ) : index === 1 ? (
            <div className="notion-list">
              <small>1 of 3 complete</small>
              <div className="notion-progress" />
              {story.tasks.map((task, i) => (
                <div className="notion-task" key={task}>
                  <span aria-hidden="true">{i === 0 ? "✓" : ""}</span>
                  {i === 0 ? <s>{task}</s> : task}
                </div>
              ))}
            </div>
          ) : (
            <div className="notion-notes">
              <small>
                {story.date} · {story.author}
              </small>
              <strong>Meeting notes</strong>
              <blockquote>{story.decision}</blockquote>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export function NotionShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Pages");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about notion-connection-showcase">
        <section className="about-intro" aria-labelledby="notion-connection-title">
          <p className="about-kicker">
            <img src={notionLogo} alt="Notion" width={36} height={36} />
          </p>
          <h1 id="notion-connection-title">Notion connection</h1>
          <p className="about-lead">
            Find a page, check what’s left to do and revisit a team decision.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="notion-connection-example" role="group" aria-label="Notion scenarios">
            <div className="notion-connection-options" role="group" aria-label="Notion examples">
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
                  <article key={story.name} className="notion-connection-preview">
                    <NotionPreview story={story} index={index} />
                    <section
                      className={"notion-connection-panel" + (i === 1 ? " notion-reverse" : "")}
                    >
                      <p className={i === 0 ? "notion-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.topic}
                      </p>
                      <h2>{story.questions[index]}</h2>
                      <p className={i === 0 ? "notion-connection-answer" : "text-muted-foreground"}>
                        {story.answers[index]}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="notion-connection-caption">
              These examples are fictional. This page doesn’t access your Notion workspace.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your workspace.</h2>
            <p>
              Open Connections and check whether Notion is available. Select your workspace and
              review which pages you want to share.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Mention the page title or project name in your question. Open the original page in
              Notion to check the details.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your Notion workspace.</p>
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
        <section className="notion-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Describe the connection problem without including private notes or credentials.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
