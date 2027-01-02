import calLogo from "@/assets/plugins/outlook-calendar.png";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./outlook-calendar-showcase.css";

const styles = ["Agenda", "Gaps", "Conflicts"] as const;
function Slot({
  time,
  children,
  tone = "blue",
}: {
  time: string;
  children: string;
  tone?: "blue" | "gold" | "green";
}) {
  return (
    <div className={"oc-slot oc-" + tone}>
      <small>{time}</small>
      <b>{children}</b>
    </div>
  );
}
const examples = [
  [
    {
      title: "Tuesday",
      question: "What should I prepare before my first call?",
      answer:
        "Have the budget and the demo ready by 9 AM. The demo starts as soon as the budget review ends. Your first break is at 10.",
      visual: (
        <div>
          <small>Morning · Eastern time</small>
          <Slot time="9:00 – 9:30">Budget review</Slot>
          <Slot time="9:30 – 10:00" tone="gold">
            Client demo
          </Slot>
          <Slot time="10:30 – 11:00">Design critique</Slot>
        </div>
      ),
    },
    {
      title: "Launch week",
      question: "When’s the last review before we go live?",
      answer:
        "The final launch review is Thursday at 3 PM. That leaves one night before Friday’s 9 AM release.",
      visual: (
        <div>
          <small>Search results · Launch</small>
          <Slot time="Mon 8 · 11 AM">Launch kickoff</Slot>
          <Slot time="Thu 11 · 3 PM" tone="green">
            Final launch review
          </Slot>
          <Slot time="Fri 12 · 9 AM">Launch release</Slot>
        </div>
      ),
    },
    {
      title: "Meeting load",
      question: "Which morning has the least meeting time?",
      answer:
        "Wednesday has just 30 minutes booked. That’s 90 minutes less than Monday and an hour less than Tuesday.",
      visual: (
        <div>
          <small>9 AM to noon · This week</small>
          {["Mon · Planning", "Tue · Workshop", "Wed · Standup"].map((title, i) => (
            <div key={title}>
              <div className="oc-line">
                {title}
                <b>{[120, 90, 30][i]} min</b>
              </div>
              <div className="oc-track">
                <div style={{ width: ([120, 90, 30][i] / 180) * 100 + "%" }} />
              </div>
            </div>
          ))}
        </div>
      ),
    },
  ],
  [
    {
      title: "Focus time",
      question: "Can I fit 90 minutes of writing in before lunch?",
      answer:
        "Yes. Write from 10 to 11:30 AM between standup and the team check-in. You’ll have no buffer before the check-in.",
      visual: (
        <div>
          <small>Wednesday morning</small>
          <Slot time="9:30 – 10:00">Standup</Slot>
          <Slot time="10:00 – 11:30" tone="green">
            90 minutes open
          </Slot>
          <Slot time="11:30 – noon">Team check-in</Slot>
        </div>
      ),
    },
    {
      title: "Coffee break",
      question: "Which gap gives me 20 minutes and five to get back?",
      answer:
        "Take the 2:40 PM break. You’ll be back by 3:05, five minutes before the recording. The earlier break is only 15 minutes.",
      visual: (
        <div>
          <small>Thursday afternoon</small>
          <div className="oc-line">
            1:00 – 1:45<b>Script read</b>
          </div>
          <small>15 min open</small>
          <div className="oc-line">
            2:00 – 2:40<b>Sound check</b>
          </div>
          <Slot time="2:40 – 3:10" tone="green">
            30 minutes open
          </Slot>
          <div className="oc-line">
            3:10 – 4:00<b>Recording</b>
          </div>
        </div>
      ),
    },
    {
      title: "Interview slots",
      question: "Give me two 45-minute options after 1 PM.",
      answer:
        "Offer Tuesday from 1:45 to 2:30 PM or Thursday from 2 to 2:45 PM Eastern. Both leave 15 minutes before your next event.",
      visual: (
        <div>
          <small>1–4 PM · Eastern time</small>
          <div className="oc-pair">
            <div>
              <b>Tuesday</b>
              <Slot time="1 – 1:45">Debrief</Slot>
              <Slot time="1:45 – 2:45" tone="green">
                Open
              </Slot>
              <Slot time="2:45 – 4">Training</Slot>
            </div>
            <div>
              <b>Thursday</b>
              <Slot time="1 – 2">Planning</Slot>
              <Slot time="2 – 3" tone="green">
                Open
              </Slot>
              <Slot time="3 – 4">Review</Slot>
            </div>
          </div>
        </div>
      ),
    },
  ],
  [
    {
      title: "Double booking",
      question: "How much of the panel would I miss?",
      answer:
        "You’d miss the first 15 minutes if you stayed until the end of the design review. Ask to leave at 10:30 AM to catch the whole panel.",
      visual: (
        <div>
          <div className="oc-line">
            <small>10 AM</small>
            <small>10:30</small>
            <small>11 AM</small>
            <small>11:30</small>
          </div>
          <div className="oc-overlap">
            <Slot time="10:00 – 10:45">Design review</Slot>
            <Slot time="10:30 – 11:30" tone="gold">
              Hiring panel
            </Slot>
          </div>
          <small>Overlap · 10:30 to 10:45 AM</small>
        </div>
      ),
    },
    {
      title: "Travel buffer",
      question: "Can I make the train if the walk takes 25 minutes?",
      answer:
        "You’re five minutes short. Leave the site visit by 4:25 PM to reach the station at departure, or leave at 4:15 for a ten-minute cushion.",
      visual: (
        <div>
          <small>Friday afternoon</small>
          <Slot time="3:30 – 4:30">Site visit</Slot>
          <div className="oc-line">
            20 min available<b>25 min walk</b>
          </div>
          <Slot time="4:50" tone="gold">
            Train to Boston
          </Slot>
        </div>
      ),
    },
    {
      title: "Weekly sync",
      question: "Which Thursday needs a different sync time?",
      answer:
        "Only June 18. The 9 AM sync overlaps training until 9:15. Suggest 9:15 to 9:45 and check the team’s availability before moving it.",
      visual: (
        <div>
          <small>Team sync · Thursdays, 9–9:30 AM</small>
          <Slot time="June 11" tone="green">
            No overlap
          </Slot>
          <Slot time="June 18" tone="gold">
            Training · 8–9:15 AM
          </Slot>
          <Slot time="June 25" tone="green">
            No overlap
          </Slot>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Which Outlook events can KovaGPT see?",
    a: "This connection reads event titles and times from your default Outlook calendar. Check Outlook for other calendars, meeting notes and guest lists.",
  },
  {
    q: "Can KovaGPT move a meeting for me?",
    a: "KovaGPT can suggest another time. Open Outlook to make changes and send updates to guests.",
  },
  {
    q: "Does an open slot mean everyone is free?",
    a: "An open slot only reflects the events found on your default calendar. Check shared calendars and other people’s availability in Outlook before sending an invitation.",
  },
  {
    q: "Do I need to connect Outlook mail too?",
    a: "No. Choose Outlook Calendar in Connections and review calendar access separately. You can disconnect it there at any time.",
  },
] as const;
export function OutlookCalendarShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Agenda");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        className="public-about outlook-calendar-connection-showcase"
      >
        <section className="about-intro" aria-labelledby="outlook-calendar-connection-title">
          <p className="about-kicker">
            <img src={calLogo} alt="Outlook Calendar" width={36} height={36} />
          </p>
          <h1 id="outlook-calendar-connection-title">Outlook Calendar connection</h1>
          <p className="about-lead">
            See what’s next, find time to focus and catch conflicts on your default Outlook
            calendar.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="outlook-calendar-connection-example"
            role="group"
            aria-label="Outlook Calendar scenarios"
          >
            <div
              className="outlook-calendar-connection-options"
              role="group"
              aria-label="Outlook Calendar examples"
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
                  <article key={story.title} className="outlook-calendar-connection-preview">
                    <div className="outlook-calendar-art" data-kind={(index + i) % 3}>
                      <div className="outlook-calendar-file">
                        <div className="outlook-calendar-bar">
                          <img src={calLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>Calendar</span>
                        </div>
                        <div className="outlook-calendar-body">
                          <div
                            className={
                              [
                                "outlook-calendar-agenda",
                                "outlook-calendar-gap",
                                "outlook-calendar-conflict",
                              ][index]
                            }
                          >
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={
                        "outlook-calendar-connection-panel" +
                        (i === 1 ? " outlook-calendar-reverse" : "")
                      }
                    >
                      <p
                        className={
                          i === 0 ? "outlook-calendar-connection-state" : "text-muted-foreground"
                        }
                      >
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="oc-label">KovaGPT</b>
                      <p
                        className={
                          i === 0 ? "outlook-calendar-connection-answer" : "text-muted-foreground"
                        }
                      >
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="outlook-calendar-connection-caption">
              These examples are fictional. This page doesn’t access your Outlook Calendar account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your calendar account.</h2>
            <p>
              Open Connections and check whether Outlook Calendar is available. Select your
              Microsoft account and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Plan around real constraints.</h2>
            <p>
              KovaGPT reads event titles and times. Include your time zone, travel time or preferred
              breaks in your question. Make any scheduling changes in Outlook.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your Outlook Calendar account.</p>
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
        <section className="outlook-calendar-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>
            Describe the connection problem without including private event details or credentials.
          </p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
