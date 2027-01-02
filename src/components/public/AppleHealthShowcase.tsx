import healthLogo from "@/assets/plugins/apple-health.png";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./apple-health-showcase.css";

const styles = ["Activity", "Sleep", "Trends"] as const;
function Pair({ label, value }: { label: string; value: string }) {
  return (
    <div className="ap-pair">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
const examples = [
  [
    {
      title: "Daily rhythm",
      question: "Does the average describe my usual day?",
      answer:
        "Your average was 8,000 steps, but you logged 6,000 on six of seven days. Saturday’s 20,000 steps pulled the average up. The median of 6,000 better describes this week’s typical day.",
      visual: (
        <div>
          <small>Apple Health · Steps in thousands</small>
          <div className="ap-columns">
            {[6, 6, 6, 6, 6, 20, 6].map((n, i) => (
              <div key={i}>
                <b>{n}</b>
                <i style={{ height: n * 5 }} />
                <small>{"MTWTFSS"[i]}</small>
              </div>
            ))}
          </div>
          <Pair label="Weekly total" value="56,000" />
        </div>
      ),
    },
    {
      title: "Commute days",
      question: "How much walking do I miss on work-from-home days?",
      answer:
        "On the two office days you marked, you averaged 8,500 steps. On the two home days you averaged 5,000. That’s a gap of 3,500 steps per day across this sample.",
      visual: (
        <div>
          <small>Work locations supplied by you</small>
          <div className="ap-duo">
            <div>
              <b>Office</b>
              <small>Tue · 8,200</small>
              <small>Thu · 8,800</small>
            </div>
            <div>
              <b>Home</b>
              <small>Mon · 4,800</small>
              <small>Fri · 5,200</small>
            </div>
          </div>
          <Pair label="Daily difference" value="3,500 steps" />
        </div>
      ),
    },
    {
      title: "Consistency",
      question: "Which week did I meet my 7,000-step goal more often?",
      answer:
        "This week, even though both weeks totaled 49,000 steps. You reached your target five days instead of three. That’s two extra days on goal.",
      visual: (
        <div>
          <small>Your target · 7,000 steps a day</small>
          {["Last week", "This week"].map((label, i) => (
            <div key={label}>
              <Pair label={label} value={i ? "5 of 7" : "3 of 7"} />
              <div className="ap-dots">
                {Array.from("MTWTFSS", (day, j) => (
                  <span key={j} data-hit={(i ? [0, 1, 3, 4, 6] : [1, 3, 5]).includes(j)}>
                    {day}
                  </span>
                ))}
              </div>
            </div>
          ))}
          <small>Blue marks days on goal · 49,000 steps each week</small>
        </div>
      ),
    },
  ],
  [
    {
      title: "Weekend shift",
      question: "Did I sleep longer or just sleep later?",
      answer:
        "Both nights lasted eight hours. You fell asleep and woke up two hours later on Saturday, so the timing changed while the duration stayed the same.",
      visual: (
        <div>
          <small>Apple Health · Recorded sleep</small>
          <Pair label="Thursday" value="11 PM – 7 AM" />
          <div className="ap-night">
            <i />
          </div>
          <Pair label="Saturday" value="1 AM – 9 AM" />
          <div className="ap-night">
            <i style={{ marginLeft: "20%" }} />
          </div>
          <div className="ap-axis">
            <span>11 PM</span>
            <span>4 AM</span>
            <span>9 AM</span>
          </div>
        </div>
      ),
    },
    {
      title: "Overnight shift",
      question: "How much sleep did I log after my night shift, including my nap?",
      answer:
        "You logged 6 hours 45 minutes on Tuesday. The daytime sleep was 5 hours 30 minutes and the evening nap added 1 hour 15 minutes.",
      visual: (
        <div>
          <small>Tuesday · Shift ended at 7 AM</small>
          <div className="ap-card">
            <b>8:30 AM – 2 PM</b>
            <small>Daytime sleep · 5 h 30 min</small>
          </div>
          <div className="ap-card">
            <b>6 PM – 7:15 PM</b>
            <small>Evening nap · 1 h 15 min</small>
          </div>
          <small>Shift time supplied by you</small>
        </div>
      ),
    },
    {
      title: "Early mornings",
      question: "Why was my sleep shorter on the days I caught the early train?",
      answer:
        "Your recorded sleep started at 10:45 PM on both nights. It ended 45 minutes earlier on the train day. The difference came from the morning end time.",
      visual: (
        <div>
          <small>Days labeled by you · Same start time</small>
          <Pair label="Train day" value="6 h 45 min" />
          <div className="ap-bar">
            <i style={{ width: "90%" }} />
          </div>
          <small>10:45 PM – 5:30 AM</small>
          <Pair label="Other day" value="7 h 30 min" />
          <div className="ap-bar">
            <i />
          </div>
          <small>10:45 PM – 6:15 AM</small>
        </div>
      ),
    },
  ],
  [
    {
      title: "Weekly recap",
      question: "Give me a two-line summary for my journal.",
      answer:
        "I walked 4,200 more steps this week, up 10%. My average recorded sleep stayed at 7 hours 20 minutes a night.",
      visual: (
        <div>
          <small>Two full weeks · Apple Health</small>
          <div className="ap-grid">
            <b>Metric</b>
            <b>Prior</b>
            <b>Latest</b>
            <span>Steps</span>
            <span>42,000</span>
            <span>46,200</span>
            <span>Sleep</span>
            <span>7 h 20</span>
            <span>7 h 20</span>
          </div>
          <div className="ap-card">+600 steps per day on average</div>
        </div>
      ),
    },
    {
      title: "Two patterns",
      question: "Did my highest step counts line up with my longest nights of sleep?",
      answer:
        "No. Wednesday had the most steps, but Tuesday had the most sleep. Three days are too few to establish a pattern.",
      visual: (
        <div>
          <small>Daily steps and the following night</small>
          {[
            ["Mon", "5k", "7 h"],
            ["Tue", "8k", "8 h"],
            ["Wed", "10k", "6 h"],
          ].map(([day, n, h], i) => (
            <div key={day}>
              <Pair label={day} value={n + " steps · " + h} />
              <div className="ap-bars">
                <i style={{ width: [50, 80, 100][i] + "%" }} />
                <i style={{ width: [70, 80, 60][i] + "%" }} />
              </div>
            </div>
          ))}
          <small>Blue · Steps in thousands · Teal · Sleep in hours</small>
        </div>
      ),
    },
    {
      title: "Watch readings",
      question: "What changed in my Apple Watch readings after the first week?",
      answer:
        "The weekly average resting heart rate moved from 64 to 67 bpm, then settled at 65 for two weeks. The last week was 1 bpm above the first. These averages don’t tell us the cause.",
      visual: (
        <div>
          <small>Resting heart rate · Weekly averages</small>
          <svg
            viewBox="0 0 260 100"
            role="img"
            aria-label="Weekly averages of 64, 67, 65 and 65 beats per minute"
          >
            <path d="M15 80L92 20L168 60L245 60" fill="none" stroke="#e54a73" strokeWidth="3" />
            {[80, 20, 60, 60].map((y, i) => (
              <circle key={i} cx={[15, 92, 168, 245][i]} cy={y} r="5" fill="#e54a73" />
            ))}
          </svg>
          <div className="ap-axis">
            {[64, 67, 65, 65].map((v, i) => (
              <div key={i}>
                <b>{v}</b>
                <small>Wk {i + 1}</small>
              </div>
            ))}
          </div>
          <small>Apple Watch · Beats per minute</small>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "How do I connect Apple Health?",
    a: "Open KovaGPT Health on your iPhone. Review the HealthKit permissions it requests and choose which supported data types to share.",
  },
  {
    q: "Does KovaGPT need access to every category?",
    a: "You choose the categories. For a step comparison, you can leave sleep and heart rate access off.",
  },
  {
    q: "Can I include context from my own routine?",
    a: "Yes. Tell KovaGPT which days you commuted or worked a night shift. Those labels come from your question and help put the readings in context.",
  },
  {
    q: "What if a reading is missing?",
    a: "Check the date and source in Apple Health, then review the permissions for KovaGPT Health. Ask KovaGPT to flag gaps rather than count missing readings as zero.",
  },
] as const;
export function AppleHealthShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Activity");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        className="public-about apple-health-connection-showcase"
      >
        <section className="about-intro" aria-labelledby="apple-health-connection-title">
          <p className="about-kicker">
            <img src={healthLogo} alt="Apple Health" width={36} height={36} />
          </p>
          <h1 id="apple-health-connection-title">Apple Health</h1>
          <p className="about-lead">
            See how your routine shows up in the Apple Health data you choose to share.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="apple-health-connection-example"
            role="group"
            aria-label="Apple Health scenarios"
          >
            <div
              className="apple-health-connection-options"
              role="group"
              aria-label="Apple Health examples"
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
                  <article key={story.title} className="apple-health-connection-preview">
                    <div className="apple-health-art" data-kind={(index + i) % 3}>
                      <div className="apple-health-file">
                        <div className="apple-health-bar">
                          <img src={healthLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>Health</span>
                        </div>
                        <div className="apple-health-body">
                          <div
                            className={
                              [
                                "apple-health-activity",
                                "apple-health-sleep",
                                "apple-health-trends",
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
                        "apple-health-connection-panel" + (i === 1 ? " apple-health-reverse" : "")
                      }
                    >
                      <p
                        className={
                          i === 0 ? "apple-health-connection-state" : "text-muted-foreground"
                        }
                      >
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="ap-label">KovaGPT</b>
                      <p
                        className={
                          i === 0 ? "apple-health-connection-answer" : "text-muted-foreground"
                        }
                      >
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="apple-health-connection-caption">
              These examples are fictional. This page doesn’t access your health data.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose what to share.</h2>
            <p>
              Open KovaGPT Health on your iPhone. Review each HealthKit permission and allow only
              the data you want to use.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Add your routine.</h2>
            <p>
              Name the days you worked from home, took a trip or changed shifts. Ask how those days
              compare with the rest of your week.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your health data.</p>
              <PublicAction to="/help/login" secondary>
                Sign-in help
              </PublicAction>
            </article>
            <article>
              <h3>Permissions</h3>
              <p>
                Review which apps can access your data and remove permissions you no longer need.
              </p>
              <PublicAction to="/features/security" secondary>
                Security controls
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="apple-health-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Describe the connection problem without including health records or credentials.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
