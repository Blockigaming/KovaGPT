import calendarLogo from "@/assets/plugins/google-calendar.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./calendar-showcase.css";

const styles = ["Agenda", "Free time", "Conflicts"] as const;
const stories = [
  {
    topic: "Design team",
    name: "Monday, May 3",
    events: ["Team check-in", "Design review", "Client call"],
    times: ["9:00 – 9:30 am", "10:00 – 11:00 am", "10:30 – 11:30 am"],
    gap: "9:30 – 10:00 am",
    minutes: 30,
    overlap: "10:30 – 11:00 am",
    questions: [
      "What’s first on Monday?",
      "Can I fit in a half-hour walk?",
      "What overlaps with the client call?",
    ],
    answers: [
      "The team check-in starts at 9 am. You have half an hour after it ends before the design review.",
      "Yes. The check-in ends at 9:30, leaving exactly 30 minutes before the review.",
      "The call starts halfway through the design review. Moving the call to 11 am would avoid the overlap.",
    ],
  },
  {
    topic: "Campus visit",
    name: "Wednesday, May 5",
    events: ["Campus tour", "Student panel", "Library visit"],
    times: ["11:00 am – noon", "1:00 – 1:45 pm", "1:30 – 2:00 pm"],
    gap: "Noon – 1:00 pm",
    minutes: 60,
    overlap: "1:30 – 1:45 pm",
    questions: [
      "When does the tour finish?",
      "Is there time for lunch?",
      "Can I attend the whole panel?",
    ],
    answers: [
      "The tour ends at noon. The student panel starts an hour later.",
      "You have an hour between the tour and the panel. Leave a few minutes to get back to campus.",
      "The library visit starts 15 minutes before the panel ends. Ask whether you can join the visit at 1:45.",
    ],
  },
  {
    topic: "Concert crew",
    name: "Friday, May 7",
    events: ["Stage setup", "Sound check", "Crew briefing"],
    times: ["2:00 – 3:15 pm", "4:00 – 5:00 pm", "4:40 – 5:10 pm"],
    gap: "3:15 – 4:00 pm",
    minutes: 45,
    overlap: "4:40 – 5:00 pm",
    questions: [
      "When should the crew arrive?",
      "When can we test the lights?",
      "Will the crew miss sound check?",
    ],
    answers: [
      "Stage setup begins at 2 pm. Sound check follows at 4 pm.",
      "There’s a 45-minute opening after setup. A 30-minute lighting test would leave 15 minutes to spare.",
      "The briefing overlaps the last 20 minutes of sound check. Starting the briefing at 5 pm would resolve it.",
    ],
  },
] as const;
const questions = [
  {
    q: "Does signing in with Google connect my calendar?",
    a: "No. Calendar access requires separate permission. Review the account and permissions before connecting.",
  },
  {
    q: "Why is an event missing?",
    a: "Check the Google account, calendar and date you selected. Confirm the event is visible in Google Calendar and check its time zone.",
  },
  {
    q: "Will these examples change my schedule?",
    a: "No. The events are fictional. Switching views here doesn’t create events, move meetings or send invitations.",
  },
  {
    q: "How do I disconnect Google Calendar?",
    a: "Disconnect Google Calendar in Connections. You can also review third-party access in your Google Account.",
  },
] as const;
function CalendarPreview({ story, index }: { story: (typeof stories)[number]; index: number }) {
  return (
    <div className="calendar-art" data-kind={index}>
      <div className="calendar-file">
        <div className="calendar-bar">
          <img src={calendarLogo} alt="" width={22} height={22} />
          {story.name}
          <span>2027</span>
        </div>
        <div className="calendar-body">
          {index === 0 ? (
            <div className="calendar-agenda">
              {story.events.map((event, i) => (
                <div className="calendar-event" key={event}>
                  <strong>{event}</strong>
                  <span>{story.times[i]}</span>
                </div>
              ))}
            </div>
          ) : index === 1 ? (
            <div className="calendar-gap">
              <span>{story.events[0]}</span>
              <div>
                <strong>{story.minutes} minutes free</strong>
                {story.gap}
              </div>
              <span>{story.events[1]}</span>
            </div>
          ) : (
            <div className="calendar-clash">
              <div className="calendar-event">
                <strong>{story.events[1]}</strong>
                {story.times[1]}
              </div>
              <div className="calendar-event">
                <strong>{story.events[2]}</strong>
                {story.times[2]}
              </div>
              <span>Overlap · {story.overlap}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export function CalendarShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Agenda");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about calendar-connection-showcase">
        <section className="about-intro" aria-labelledby="calendar-connection-title">
          <p className="about-kicker">
            <img src={calendarLogo} alt="Google Calendar" width={36} height={36} />
          </p>
          <h1 id="calendar-connection-title">Google Calendar connection</h1>
          <p className="about-lead">
            See what’s coming up, find time between events and spot overlapping plans.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="calendar-connection-example"
            role="group"
            aria-label="Google Calendar scenarios"
          >
            <div
              className="calendar-connection-options"
              role="group"
              aria-label="Google Calendar examples"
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
              {stories.map((story, i) => {
                return (
                  <article key={story.name} className="calendar-connection-preview">
                    <CalendarPreview story={story} index={index} />
                    <section
                      className={"calendar-connection-panel" + (i === 1 ? " calendar-reverse" : "")}
                    >
                      <p
                        className={i === 0 ? "calendar-connection-state" : "text-muted-foreground"}
                      >
                        {i === 0 ? style : story.topic}
                      </p>
                      <h2>{story.questions[index]}</h2>
                      <p
                        className={i === 0 ? "calendar-connection-answer" : "text-muted-foreground"}
                      >
                        {story.answers[index]}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="calendar-connection-caption">
              These events are fictional. This page doesn’t access your calendar.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your account.</h2>
            <p>
              Open Connections and check whether Google Calendar is available. Select the account
              that holds your calendar and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Include the date and time zone in your question. Check the original invitation before
              you change plans.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in with Google does not give KovaGPT access to Google Calendar.</p>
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
        <section className="calendar-connection-faq">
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
