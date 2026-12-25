import gmailLogo from "@/assets/plugins/gmail.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./gmail-showcase.css";

const styles = ["Search", "Threads", "Drafts"] as const;
const stories = [
  {
    topic: "Travel",
    name: "Maya Chen",
    subject: "Friday train tickets",
    query: "from:maya tickets",
    when: "9:14 am",
    message: "The 8:10 train is sold out. I booked the 9:40 from South Station instead.",
    update: "Let’s meet by the ticket office at 9:15.",
    draft: "Hi Maya, thanks for booking. I’ll meet you by the ticket office at 9:15 on Friday.",
    questions: ["Which train did Maya book?", "Where are we meeting?", "Confirm the new plan."],
    answers: [
      "You’re on the 9:40 train from South Station. The earlier train sold out.",
      "Maya suggested the ticket office at 9:15. That leaves 25 minutes before departure.",
      "The draft confirms the time and place so Maya knows you saw the change.",
    ],
  },
  {
    topic: "Design review",
    name: "Jon Park",
    subject: "Poster proofs",
    query: "subject:poster proofs",
    when: "11:32 am",
    message: "I attached the blue and yellow versions. Could you pick one by Thursday?",
    update: "The printer needs the final PDF by noon on Wednesday now.",
    draft:
      "Hi Jon, let’s use the blue poster. Could you send the final PDF to the printer by noon on Wednesday?",
    questions: [
      "Find the two poster options.",
      "Did the deadline change?",
      "Pick blue and ask Jon to send it.",
    ],
    answers: [
      "Jon’s email titled “Poster proofs” mentions both the blue and yellow versions.",
      "Yes. The printer now needs the PDF by noon on Wednesday, a day earlier than planned.",
      "The reply names the chosen design, who should send it and the revised deadline.",
    ],
  },
  {
    topic: "Weekend plans",
    name: "Ari Bell",
    subject: "Saturday book swap",
    query: "from:ari book swap",
    when: "2:05 pm",
    message: "We need two volunteers to set up tables in the library courtyard at 10 am.",
    update: "Rain is likely, so we’re moving inside to the reading room. Same start time.",
    draft:
      "Hi Ari, I can help set up in the reading room at 10 on Saturday. Do you still need a second volunteer?",
    questions: [
      "Who asked for volunteers?",
      "Is the swap still outside?",
      "Offer to help with setup.",
    ],
    answers: [
      "Ari asked for two volunteers to set up tables for Saturday’s book swap.",
      "The swap moved to the reading room because of the forecast. Setup still starts at 10 am.",
      "This reply offers your help and checks whether Ari still needs another person.",
    ],
  },
] as const;
const questions = [
  {
    q: "Does signing in with Google connect Gmail?",
    a: "No. Connecting your mailbox is a separate step. Review the permissions before you grant access.",
  },
  {
    q: "Why can’t I find an email?",
    a: "Check the account in Connections. Try a sender’s name or a few words from the subject, then check the original in Gmail.",
  },
  {
    q: "Does this page read or send email?",
    a: "No. Every message here is fictional. Selecting Drafts shows example replies without creating or sending anything.",
  },
  {
    q: "How do I disconnect Gmail?",
    a: "Open Connections and disconnect Gmail. You can also review third-party access in your Google Account.",
  },
] as const;
function GmailPreview({ story, index }: { story: (typeof stories)[number]; index: number }) {
  return (
    <div className="gmail-art" data-kind={index}>
      <div className="gmail-file">
        <div className="gmail-bar">
          <img src={gmailLogo} width={22} height={18} alt="" />
          Gmail<span>{["Search results", "2 messages", "Unsent draft"][index]}</span>
        </div>
        <div className="gmail-body">
          {index === 0 && (
            <div className="gmail-query">
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6" />
              </svg>
              {story.query}
            </div>
          )}
          {index === 2 && <div className="gmail-recipient">To&#x3000;{story.name}</div>}
          <strong>
            {index === 2 ? "Re: " : ""}
            {story.subject}
          </strong>
          {index !== 2 && (
            <div className="gmail-sender">
              <span aria-hidden="true">{story.name[0]}</span>
              {story.name}
              <small>{story.when}</small>
            </div>
          )}
          <div>{index === 2 ? story.draft : story.message}</div>
          {index === 1 && (
            <div className="gmail-update">
              <small>Latest reply</small>
              {story.update}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export function GmailShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Search");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about gmail-connection-showcase">
        <section className="about-intro" aria-labelledby="gmail-connection-title">
          <p className="about-kicker">
            <img src={gmailLogo} alt="Gmail" width={36} height={36} />
          </p>
          <h1 id="gmail-connection-title">Gmail connection</h1>
          <p className="about-lead">Find an email, catch up on a thread and draft a reply.</p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="gmail-connection-example" role="group" aria-label="Gmail scenarios">
            <div className="gmail-connection-options" role="group" aria-label="Gmail examples">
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
                  <article key={story.name} className="gmail-connection-preview">
                    <GmailPreview story={story} index={index} />
                    <section
                      className={"gmail-connection-panel" + (i === 1 ? " gmail-reverse" : "")}
                    >
                      <p className={i === 0 ? "gmail-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.topic}
                      </p>
                      <h2>{story.questions[index]}</h2>
                      <p className={i === 0 ? "gmail-connection-answer" : "text-muted-foreground"}>
                        {story.answers[index]}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="gmail-connection-caption">
              These messages are fictional. This page doesn’t access your inbox.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your account.</h2>
            <p>
              Open Connections and check whether Gmail is available. Select the account that holds
              your email and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Include the sender or subject in your question. Check the latest message in Gmail
              before you rely on a date or send a reply.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in with Google does not give KovaGPT access to Gmail.</p>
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
        <section className="gmail-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Describe the connection problem without including private messages or credentials.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
