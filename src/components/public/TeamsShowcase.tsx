import teamsLogo from "@/assets/plugins/microsoft-teams.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./teams-showcase.css";

const styles = ["Chats", "Channels", "Meetings"] as const;
const examples = [
  [
    {
      title: "Group chat",
      question: "I was offline. Where do I need to be?",
      answer:
        "Meet in Studio B at 2 pm. The time stayed the same, but the room changed. Bring the USB-C adapter for the projector.",
      visual: (
        <div className="tm-chat">
          <small>Launch crew · 3 participants</small>
          <div>
            <b>Jo · 10:04</b>Room A at 2?
          </div>
          <div>
            <b>Sam · 10:18</b>Studio B instead. Same time.
          </div>
          <div>
            <b>Jo · 10:21</b>Can you bring the USB-C adapter for the projector?
          </div>
        </div>
      ),
    },
    {
      title: "Shared files",
      question: "Which deck should I send the client?",
      answer:
        "Use Launch v4.pptx from Bea’s 11:32 message. She marked it as client-ready. Keep v5 internal because it includes pricing notes.",
      visual: (
        <div className="tm-files">
          <b>Shared in chat</b>
          {[
            ["Launch v4.pptx", "Bea · 11:32", "Approved for the client"],
            ["Launch v5.pptx", "Bea · 11:48", "Internal pricing notes only"],
          ].map(([file, by, note]) => (
            <div key={file}>
              <i>P</i>
              <div>
                <b>{file}</b>
                <small>{by}</small>
                {note}
              </div>
            </div>
          ))}
        </div>
      ),
    },
    {
      title: "Quoted reply",
      question: "Help me say yes without promising Friday.",
      answer:
        "“I can review the captions on Friday. I’ll need until Monday to check the translated version. Does that work for you?”",
      visual: (
        <div className="tm-quote">
          <small>Chat with Devon</small>
          <blockquote>
            <b>You · Yesterday</b>I can review captions Friday. Translations will take until Monday.
          </blockquote>
          <div>Can you take both reviews?</div>
          <small>Devon · 9:12 am</small>
        </div>
      ),
    },
  ],
  [
    {
      title: "Activity feed",
      question: "Which @mention needs my attention first?",
      answer:
        "Reply to Maya in Production first. She needs your approval by noon to keep the print slot. The other request can wait until Thursday.",
      visual: (
        <div className="tm-mentions">
          <b>Mentions of you</b>
          <div>
            <i>@</i>
            <span>
              <small>Production · Maya</small>Approve the proof by noon or we lose our print slot.
            </span>
          </div>
          <div>
            <i>@</i>
            <span>
              <small>Social · Dan</small>Can you pick a photo by Thursday?
            </span>
          </div>
        </div>
      ),
    },
    {
      title: "Channel thread",
      question: "Did we actually decide to delay launch?",
      answer:
        "Only Android moved to Monday. The iOS launch is still Friday. Priya confirmed the split in the last reply, after the original proposal.",
      visual: (
        <div className="tm-thread">
          <small>Engineering / Releases</small>
          <b>Move both launches?</b>
          <div>Lee · Could we hold both until Monday?</div>
          <div>
            <small>2 replies</small>
            <span>Alex · iOS passed review.</span>
            <span>Priya · Final plan is iOS Friday, Android Monday.</span>
          </div>
        </div>
      ),
    },
    {
      title: "Announcement",
      question: "Turn this post into a checklist for my shift.",
      answer: (
        <span className="tm-steps">
          <span>Before 5 pm · Export and print the list.</span>
          <span>5–7 pm · Record arrivals on paper.</span>
          <span>After 7 pm · Enter arrivals in the app.</span>
        </span>
      ),
      visual: (
        <div className="tm-post">
          <div>
            <small>Operations / Front desk</small>
            <b>Check-in outage</b>Today · 5–7 pm
          </div>
          <span>
            Export and print the list before downtime. Track arrivals on paper and enter them when
            service returns.
          </span>
        </div>
      ),
    },
  ],
  [
    {
      title: "Transcript",
      question: "What did I agree to in the budget call?",
      answer:
        "You agreed to send Finance the revised estimate by 3 pm. Jules took the vendor call, so you can leave that off your list.",
      visual: (
        <div className="tm-transcript">
          <b>Budget review</b>
          {[
            ["08:12", "Jules", "I’ll call the vendor."],
            ["08:36", "You", "I’ll send Finance the revised estimate."],
            ["08:44", "You", "They’ll have it by 3 pm."],
          ].map(([t, name, line]) => (
            <div key={t}>
              <small>{t}</small>
              <span>
                <b>{name}</b>
                {line}
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      title: "Meeting recap",
      question: "I missed the demo. Which part should I watch?",
      answer:
        "Start at 12:40 for the checkout error. At 16:05, the presenter shows the workaround. You can skip the opening tour.",
      visual: (
        <div className="tm-recap">
          <small>Recorded demo · 24 min</small>
          <div aria-hidden="true">
            {[
              3, 8, 4, 12, 6, 14, 5, 7, 9, 3, 6, 14, 11, 5, 3, 8, 12, 5, 7, 4, 9, 12, 11, 6, 3, 10,
              7, 4, 11, 8, 5, 3,
            ].map((n, i) => (
              <i key={i} style={{ height: n * 3 }} />
            ))}
          </div>
          <span>00:00&#x3000;Product tour</span>
          <span>12:40&#x3000;Checkout error</span>
          <span>16:05&#x3000;Workaround</span>
        </div>
      ),
    },
    {
      title: "Meeting invite",
      question: "What should I prepare for tomorrow’s call?",
      answer:
        "Bring two venue quotes and a recommendation under $2,000. Send both quotes to Noor before the 10 am call so she can compare them.",
      visual: (
        <div className="tm-invite">
          <div>
            <b>14</b>May
          </div>
          <span>
            <b>Venue selection</b>
            <small>10:00–10:30 am · Teams</small>
          </span>
          <section>
            Choose a venue under $2,000. Bring your recommendation and share two quotes with Noor
            before we meet.
          </section>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Does signing in with Microsoft connect Teams?",
    a: "No. Review the requested permissions separately when connecting Teams. Your organization may require approval.",
  },
  {
    q: "Why can’t I find a channel?",
    a: "Check which organization you selected and confirm you can open the channel in Teams. A private channel may require a separate invitation.",
  },
  {
    q: "Can every meeting be summarized?",
    a: "A summary depends on what’s available to you. If there’s no accessible transcript, use shared notes or meeting chat and check for missing decisions.",
  },
  {
    q: "Do these examples read or send messages?",
    a: "No. These are fictional examples. Switching views here doesn’t open your account, post replies or contact anyone.",
  },
] as const;
export function TeamsShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Chats");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about teams-connection-showcase">
        <section className="about-intro" aria-labelledby="teams-connection-title">
          <p className="about-kicker">
            <img src={teamsLogo} alt="Microsoft Teams" width={36} height={36} />
          </p>
          <h1 id="teams-connection-title">Microsoft Teams connection</h1>
          <p className="about-lead">
            Catch up on chats, find the decision in a channel and turn a meeting into your next
            steps.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="teams-connection-example"
            role="group"
            aria-label="Microsoft Teams scenarios"
          >
            <div
              className="teams-connection-options"
              role="group"
              aria-label="Microsoft Teams examples"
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
            <div aria-live="polite" className="grid gap-12 lg:gap-20">
              {examples[index].map((story, i) => {
                return (
                  <article key={story.title} className="teams-connection-preview">
                    <div className="teams-art" data-kind={(index + i) % 3}>
                      <div className="teams-file">
                        <div className="teams-bar">
                          <img src={teamsLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>Teams</span>
                        </div>
                        <div className="teams-body">
                          <div className={["teams-chat", "teams-channel", "teams-meeting"][index]}>
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={"teams-connection-panel" + (i === 1 ? " teams-reverse" : "")}
                    >
                      <p className={i === 0 ? "teams-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="tm-label">KovaGPT</b>
                      <p className={i === 0 ? "teams-connection-answer" : "text-muted-foreground"}>
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="teams-connection-caption">
              These examples are fictional. This page doesn’t access your Teams account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your organization.</h2>
            <p>
              Open Connections and check whether Microsoft Teams is available. Select your
              organization and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Include the channel name or meeting date in your question. Open the original thread in
              Microsoft Teams to check the details.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your Teams account.</p>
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
        <section className="teams-connection-faq">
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
