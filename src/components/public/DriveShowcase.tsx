import driveLogo from "@/assets/plugins/google-drive.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./drive-showcase.css";

const styles = ["Docs", "Sheets", "Slides"] as const;
const stories = [
  {
    topic: "Field trip",
    name: "Museum visit",
    heading: "Meet at the north gate",
    note: "The bus leaves at 9:15. Bring a packed lunch and a water bottle.",
    date: "Friday, May 7",
    amounts: [120, 80, 40],
    rows: ["Bus", "Tickets", "Supplies"],
    slide: "A day at the museum",
    tag: "Class trip",
    questions: [
      "Where should we meet?",
      "What will the trip cost?",
      "How should the invitation open?",
    ],
    answers: [
      "Meet at the north gate before the bus leaves at 9:15. Pack lunch and a water bottle.",
      "The trip costs $240. The bus accounts for half the total.",
      "Lead with the museum visit and the date. Keep the packing list for the next slide.",
    ],
  },
  {
    topic: "Community garden",
    name: "Planting plan",
    heading: "Start with the sunny beds",
    note: "Plant tomatoes along the south wall. Save the shaded corner for mint.",
    date: "Saturday, May 15",
    amounts: [65, 45, 30],
    rows: ["Soil", "Seeds", "Tools"],
    slide: "Planting day",
    tag: "Garden club",
    questions: [
      "Which plants belong in the shade?",
      "How much is left for seedlings?",
      "What should volunteers see first?",
    ],
    answers: [
      "Put the mint in the shaded corner. The tomatoes need the sun along the south wall.",
      "The supplies add up to $140. With a $200 budget, you have $60 left for seedlings.",
      "Start with the date and the name of the event. Follow with a map of the garden beds.",
    ],
  },
  {
    topic: "Summer concert",
    name: "Concert notes",
    heading: "Sound check moves to 4 pm",
    note: "Doors open at 6 pm. Ask the stage crew to arrive thirty minutes before sound check.",
    date: "Sunday, June 6",
    amounts: [180, 95, 25],
    rows: ["Sound", "Lights", "Posters"],
    slide: "Music in the park",
    tag: "Summer concert",
    questions: [
      "When does the crew need to arrive?",
      "Which expense is the largest?",
      "How can we introduce the concert?",
    ],
    answers: [
      "Ask the crew to arrive at 3:30 pm. That gives them half an hour to set up before sound check.",
      "Sound costs $180 of the $300 total. That’s 60% of the budget.",
      "Use the event name and date as the opening slide. Put the performance schedule on the next one.",
    ],
  },
] as const;
const questions = [
  {
    q: "Does signing in with Google connect my Drive?",
    a: "No. Signing in and granting access to Drive are separate steps. Review the permissions shown when you connect.",
  },
  {
    q: "Why can’t I find a file?",
    a: "Check which Google account you connected. Open the file in Drive to confirm you still have access.",
  },
  {
    q: "Are these examples using my files?",
    a: "No. The documents, budgets and slides on this page are fictional.",
  },
  {
    q: "How do I remove access?",
    a: "Open Connections to disconnect Google Drive. You can also review third-party access in your Google Account.",
  },
] as const;
function DrivePreview({ story, index }: { story: (typeof stories)[number]; index: number }) {
  const total = story.amounts.reduce<number>((sum, n) => sum + n, 0);
  return (
    <div className="drive-art" data-kind={index}>
      <div className="drive-file">
        <div className="drive-bar">
          <img src={driveLogo} width={21} height={21} alt="" />
          {story.name}
          <span>{styles[index]}</span>
        </div>
        {index === 0 ? (
          <div className="drive-paper">
            <small>{story.date}</small>
            <strong>{story.heading}</strong>
            <div>{story.note}</div>
          </div>
        ) : index === 1 ? (
          <table>
            <thead>
              <tr>
                <th>Expense</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {story.rows.map((label, i) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>
                    <span style={{ width: Math.round((story.amounts[i] / total) * 100) + "%" }} />$
                    {story.amounts[i]}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>Total</th>
                <th>${total}</th>
              </tr>
            </tfoot>
          </table>
        ) : (
          <div className="drive-slide">
            <small>{story.tag}</small>
            <strong>{story.slide}</strong>
            {story.date}
          </div>
        )}
      </div>
    </div>
  );
}
export function DriveShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Docs");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about drive-connection-showcase">
        <section className="about-intro" aria-labelledby="drive-connection-title">
          <p className="about-kicker">
            <img src={driveLogo} alt="Google Drive" width={36} height={36} />
          </p>
          <h1 id="drive-connection-title">Google Drive connection</h1>
          <p className="about-lead">
            Find a detail in a document, check a budget or plan your next presentation.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="drive-connection-example"
            role="group"
            aria-label="Google Drive scenarios"
          >
            <div className="drive-connection-options" role="group" aria-label="Google Drive files">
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
                  <article key={story.name} className="drive-connection-preview">
                    <DrivePreview story={story} index={index} />
                    <section
                      className={"drive-connection-panel" + (i === 1 ? " drive-reverse" : "")}
                    >
                      <p className={i === 0 ? "drive-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.topic}
                      </p>
                      <h2>{story.questions[index]}</h2>
                      <p className={i === 0 ? "drive-connection-answer" : "text-muted-foreground"}>
                        {story.answers[index]}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="drive-connection-caption">
              These examples are fictional. No files from your Drive are shown.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your account.</h2>
            <p>
              Open Connections and check whether Google Drive is available. Select the account that
              holds your files and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Give the file name and ask a specific question. Open the original in Drive to check
              dates, totals and other details.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in with Google does not give KovaGPT access to Drive.</p>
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
        <section className="drive-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Describe the connection problem without including private files or credentials.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
