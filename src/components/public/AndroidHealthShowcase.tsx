import healthLogo from "@/assets/plugins/android-health-connect.png";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./android-health-connect-showcase.css";

const styles = ["Steps", "Sleep", "Heart rate"] as const;
function Meter({ label, value, percent }: { label: string; value: string; percent: number }) {
  return (
    <div>
      <div className="ah-line">
        <span>{label}</span>
        <b>{value}</b>
      </div>
      <div className="ah-track">
        <div style={{ width: percent + "%" }} />
      </div>
    </div>
  );
}
const examples = [
  [
    {
      title: "Weekly steps",
      question: "How much more did I walk on the weekend?",
      answer:
        "You averaged 9,000 steps per weekend day and 6,000 per weekday. That’s 3,000 more steps a day, a 50% increase.",
      visual: (
        <div>
          <small>Daily steps · Monday to Sunday</small>
          <div className="ah-week">
            {[5, 7, 6, 4, 8, 10, 8].map((n, i) => (
              <div key={i}>
                <small>{n}k</small>
                <i style={{ height: n * 10 }} />
                <small>{["M", "T", "W", "T", "F", "S", "S"][i]}</small>
              </div>
            ))}
          </div>
          <b>48,000 steps in 7 days</b>
        </div>
      ),
    },
    {
      title: "Personal target",
      question: "What would it take to hit my 50,000-step goal?",
      answer:
        "You’ve logged 36,400 steps through Friday. That leaves 13,600 steps, or 6,800 each on Saturday and Sunday if you split them evenly.",
      visual: (
        <div>
          <div className="ah-ring">
            <b>72.8%</b>
          </div>
          <div className="ah-line">
            Logged<b>36,400</b>
          </div>
          <div className="ah-note">Your weekly goal · 50,000 steps</div>
        </div>
      ),
    },
    {
      title: "Missing day",
      question: "Did my daily average really drop to 4,000?",
      answer:
        "Thursday has no reading. The two recorded days average 6,000 steps. Counting Thursday as zero would bring that down to 4,000, but we don’t know how far you walked.",
      visual: (
        <div>
          <Meter label="Wednesday" value="5,400" percent={54} />
          <div className="ah-warn">Thursday · No data</div>
          <Meter label="Friday" value="6,600" percent={66} />
          <small>Steps · 2 of 3 days recorded</small>
        </div>
      ),
    },
  ],
  [
    {
      title: "Sleep duration",
      question: "Did I sleep longer this week?",
      answer:
        "Your nightly average rose by 35 minutes. Across seven nights, that adds up to 4 hours and 5 minutes more recorded sleep.",
      visual: (
        <div>
          <small>Two complete weeks · Nightly average</small>
          <Meter label="Last week" value="6 h 35 min" percent={395 / 6} />
          <Meter label="This week" value="7 h 10 min" percent={430 / 6} />
          <div className="ah-note">+35 minutes per night</div>
        </div>
      ),
    },
    {
      title: "Split sleep",
      question: "Why does an eight-hour window show only seven hours of sleep?",
      answer:
        "The two sleep records total seven hours. There’s a one-hour gap from 2 to 3 AM. The records alone can’t tell us whether you were awake or tracking stopped.",
      visual: (
        <div>
          <small>Friday night · 11 PM to 7 AM</small>
          <div className="ah-split">
            <span>3 h</span>
            <span>?</span>
            <span>4 h</span>
          </div>
          <div className="ah-line">
            11 PM – 2 AM<b>3 hours</b>
          </div>
          <div className="ah-warn">2 AM – 3 AM · No record</div>
          <div className="ah-line">
            3 AM – 7 AM<b>4 hours</b>
          </div>
        </div>
      ),
    },
    {
      title: "Nightly variation",
      question: "Which night pulled my average down the most?",
      answer:
        "Tuesday was the shortest at 5 hours. The other three nights averaged 7 hours 40 minutes. Including Tuesday brings the four-night average to 7 hours.",
      visual: (
        <div>
          <small>Recorded sleep · Four nights</small>
          {[8, 5, 7, 8].map((n, i) => (
            <Meter
              key={i}
              label={["Mon", "Tue", "Wed", "Thu"][i]}
              value={n + " hours"}
              percent={n * 10}
            />
          ))}
        </div>
      ),
    },
  ],
  [
    {
      title: "Morning readings",
      question: "Was Friday’s reading unusual for this week?",
      answer:
        "Friday’s 78 bpm was 10 above the next highest morning reading. It stands out in these five samples. They don’t explain why it changed.",
      visual: (
        <div>
          <small>8 AM readings · Beats per minute</small>
          <svg
            viewBox="0 0 260 100"
            role="img"
            aria-label="Monday to Friday readings of 64, 68, 66, 64 and 78 beats per minute"
          >
            <polyline
              points="14,80 72,60 130,70 188,80 246,10"
              fill="none"
              stroke="#4889f8"
              strokeWidth="3"
            />
            {[64, 68, 66, 64, 78].map((n, i) => (
              <circle
                key={i}
                cx={14 + 58 * i}
                cy={(80 - n) * 5}
                r="5"
                fill={i === 4 ? "#e79b23" : "#4889f8"}
              />
            ))}
          </svg>
          <div className="ah-line">
            {[64, 68, 66, 64, 78].map((n, i) => (
              <div key={i}>
                <b>{n}</b>
                <small>{["Mon", "Tue", "Wed", "Thu", "Fri"][i]}</small>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    {
      title: "Walk comparison",
      question: "How did my readings change after the two walks?",
      answer:
        "Ten minutes after Monday’s walk, your reading was 28 bpm lower. On Thursday it was 24 bpm lower. That’s a difference of 4 bpm between the two drops.",
      visual: (
        <div>
          <small>Walk end times supplied by you · bpm</small>
          <div className="ah-table">
            <b>Day</b>
            <b>Finish</b>
            <b>+10 min</b>
            <span>Mon</span>
            <span>112</span>
            <span>84</span>
            <span>Thu</span>
            <span>108</span>
            <span>84</span>
          </div>
          <div className="ah-note">Both readings ended at 84 bpm</div>
        </div>
      ),
    },
    {
      title: "Data coverage",
      question: "Can I compare these two afternoons fairly?",
      answer:
        "Only at 1 PM and 3 PM. Wednesday has no 2 PM reading. At the matching times, Tuesday averaged 74 bpm and Wednesday averaged 76 bpm.",
      visual: (
        <div>
          <small>Hourly samples · Beats per minute</small>
          <div className="ah-table">
            <b>Time</b>
            <b>Tue</b>
            <b>Wed</b>
            <span>1 PM</span>
            <span>72</span>
            <span>74</span>
            <span>2 PM</span>
            <span>96</span>
            <span className="ah-gap">—</span>
            <span>3 PM</span>
            <span>76</span>
            <span>78</span>
          </div>
          <small>— No sample recorded</small>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "How do I share data from Android?",
    a: "Open KovaGPT Health on Android and review the Health Connect permissions. Choose which supported categories you want to share.",
  },
  {
    q: "Can I share steps without sharing heart rate?",
    a: "Review the individual permissions in Health Connect. Allow steps and leave heart rate and sleep off if you only want step summaries.",
  },
  {
    q: "Why is part of my chart empty?",
    a: "A gap means there’s no reading available for that period. Check whether the source app recorded the data and whether you allowed that category.",
  },
  {
    q: "Can KovaGPT explain a change in my heart rate?",
    a: "It can compare recorded values and times. Those readings alone can’t establish a cause or diagnose a condition. Ask a healthcare professional about medical concerns.",
  },
] as const;
export function AndroidHealthShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Steps");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        className="public-about android-health-connect-connection-showcase"
      >
        <section className="about-intro" aria-labelledby="android-health-connect-connection-title">
          <p className="about-kicker">
            <img src={healthLogo} alt="Android Health Connect" width={36} height={36} />
          </p>
          <h1 id="android-health-connect-connection-title">Android Health Connect</h1>
          <p className="about-lead">
            Compare steps, sleep and heart rate over time using the data you choose to share.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="android-health-connect-connection-example"
            role="group"
            aria-label="Android Health Connect scenarios"
          >
            <div
              className="android-health-connect-connection-options"
              role="group"
              aria-label="Android Health Connect examples"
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
                  <article key={story.title} className="android-health-connect-connection-preview">
                    <div className="android-health-connect-art" data-kind={(index + i) % 3}>
                      <div className="android-health-connect-file">
                        <div className="android-health-connect-bar">
                          <img src={healthLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>Android</span>
                        </div>
                        <div className="android-health-connect-body">
                          <div
                            className={
                              [
                                "android-health-connect-steps",
                                "android-health-connect-sleep",
                                "android-health-connect-heart",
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
                        "android-health-connect-connection-panel" +
                        (i === 1 ? " android-health-connect-reverse" : "")
                      }
                    >
                      <p
                        className={
                          i === 0
                            ? "android-health-connect-connection-state"
                            : "text-muted-foreground"
                        }
                      >
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="ah-label">KovaGPT</b>
                      <p
                        className={
                          i === 0
                            ? "android-health-connect-connection-answer"
                            : "text-muted-foreground"
                        }
                      >
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="android-health-connect-connection-caption">
              These examples are fictional. This page doesn’t access your health data.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose what to share.</h2>
            <p>
              Open KovaGPT Health on Android. Review each Health Connect permission and allow only
              the data you want to use.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Compare similar days.</h2>
            <p>
              Pick a time range and ask which readings are missing. Compare the same hours or days
              before drawing conclusions.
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
        <section className="android-health-connect-connection-faq">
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
