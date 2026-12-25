import etoroLogo from "@/assets/plugins/etoro.png";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./etoro-showcase.css";

const styles = ["Value", "Cash", "P&L"] as const;
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="et-row">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
const examples = [
  [
    {
      title: "Account summary",
      question: "Is my cash already in the total?",
      answer:
        "Yes. In this example, the $12,500 portfolio value includes $2,500 in cash. That leaves $10,000 outside cash. Adding the cash again would overstate the total.",
      visual: (
        <div>
          <small>Real account example · USD</small>
          <b>$12,500</b>
          <div className="et-split">
            <span>80%</span>
            <span>20%</span>
          </div>
          <Row label="Non-cash value" value="$10,000" />
          <Row label="Cash balance" value="$2,500" />
        </div>
      ),
    },
    {
      title: "Monthly check",
      question: "How much did the total change after my deposit?",
      answer:
        "The account grew by $900. Subtracting the $750 deposit you reported leaves a $150 increase. To explain that difference, check the statement for other activity.",
      visual: (
        <div>
          <small>Starting value and deposit supplied by you</small>
          <Row label="Starting value" value="$8,000" />
          <Row label="Deposit" value="+$750" />
          <div className="et-box">Current value · $8,900</div>
          <Row label="Remaining change" value="+$150" />
        </div>
      ),
    },
    {
      title: "Personal milestone",
      question: "How close am I to the $20,000 milestone I set?",
      answer:
        "Your current portfolio value is $18,400. That’s 92% of your milestone, leaving a gap of $1,600. This is a snapshot, so the gap can change.",
      visual: (
        <div>
          <div className="et-ring">
            <b>92%</b>
          </div>
          <Row label="Current value" value="$18,400" />
          <Row label="Your milestone" value="$20,000" />
        </div>
      ),
    },
  ],
  [
    {
      title: "Cash share",
      question: "Did cash take up a bigger share than last month?",
      answer:
        "Yes. Cash rose from 10% to 15% of the total, a change of 5 percentage points. The cash balance itself increased by $800.",
      visual: (
        <div>
          <small>Prior figures supplied by you</small>
          <Row label="Last month" value="$1,000 / $10,000" />
          <div className="et-bar">
            <i style={{ width: "10%" }} />
          </div>
          <Row label="Today" value="$1,800 / $12,000" />
          <div className="et-bar">
            <i style={{ width: "15%" }} />
          </div>
          <small>Blue shows the cash share of each total.</small>
        </div>
      ),
    },
    {
      title: "Cash worksheet",
      question: "If I earmark $650 and $275, what’s left?",
      answer:
        "Those two amounts add up to $925. Subtracting them from your $1,400 cash balance leaves $475 on paper. Nothing has been reserved or moved.",
      visual: (
        <div>
          <Row label="Cash balance" value="$1,400" />
          <div className="et-box">
            <small>Your planning notes</small>
            <Row label="First amount" value="−$650" />
            <Row label="Second amount" value="−$275" />
          </div>
          <Row label="Unallocated" value="$475" />
        </div>
      ),
    },
    {
      title: "Statement check",
      question: "Does my cash balance match the activity I copied?",
      answer:
        "Your notes imply $1,125, but the account shows $1,100. That’s a $25 gap. Check whether the dates match and look for any entries missing from your notes.",
      visual: (
        <div>
          <small>Your notes · USD</small>
          <Row label="Opening cash" value="$900" />
          <Row label="Deposit" value="+$300" />
          <Row label="Purchase" value="−$75" />
          <div className="et-warn">Reported cash · $1,100</div>
        </div>
      ),
    },
  ],
  [
    {
      title: "Open positions",
      question: "Is the $420 gain money I can spend?",
      answer:
        "The $420 is an unrealized gain on open positions. The cash balance is $800. Keep the two figures separate and check eToro for the amount available to withdraw.",
      visual: (
        <div>
          <small>Unrealized profit and loss</small>
          <b>+$420</b>
          <div className="et-box">Open positions · Value can change</div>
          <Row label="Cash balance" value="$800" />
        </div>
      ),
    },
    {
      title: "Back above zero",
      question: "How far has my open P&L moved since Monday?",
      answer:
        "It moved up $450, from a $320 unrealized loss to a $130 unrealized gain. That’s the difference between two snapshots. It doesn’t show realized earnings.",
      visual: (
        <div>
          <small>Monday value supplied by you</small>
          <Row label="Monday" value="−$320" />
          <div className="et-zero">
            <i />
          </div>
          <Row label="Now" value="+$130" />
          <div className="et-zero et-plus">
            <i />
          </div>
          <small>Center line · $0</small>
        </div>
      ),
    },
    {
      title: "Journal entry",
      question: "Write a one-sentence account note without mixing up cash and losses.",
      answer:
        "“My eToro portfolio is worth $9,600, including $960 in cash, and my open positions show a $240 unrealized loss.”",
      visual: (
        <div>
          <small>Snapshot · USD</small>
          <Row label="Portfolio value" value="$9,600" />
          <Row label="Cash balance" value="$960" />
          <Row label="Unrealized P&L" value="−$240" />
          <div className="et-box">Cash share · 10%</div>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Which eToro figures can I reference?",
    a: "The connection covers real-account portfolio value, cash balance and unrealized profit or loss. Check the currency and account in eToro before comparing figures.",
  },
  {
    q: "Where do earlier balances come from?",
    a: "For a comparison, provide a dated figure from your own records. The examples use those notes alongside the current snapshot. You don’t need to share a full statement.",
  },
  {
    q: "Can KovaGPT place trades or move cash?",
    a: "This connection reads account figures. It cannot place orders, reserve funds or make withdrawals.",
  },
  {
    q: "Why might two snapshots differ?",
    a: "Check the account, currency and time of each reading. Open positions can change in value. Review the statement in eToro for transactions and fees.",
  },
] as const;
export function EtoroShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Value");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about etoro-connection-showcase">
        <section className="about-intro" aria-labelledby="etoro-connection-title">
          <p className="about-kicker">
            <img src={etoroLogo} alt="eToro" width={36} height={36} />
          </p>
          <h1 id="etoro-connection-title">eToro</h1>
          <p className="about-lead">
            Make sense of your portfolio value, cash balance and unrealized gains or losses.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="etoro-connection-example" role="group" aria-label="eToro scenarios">
            <div className="etoro-connection-options" role="group" aria-label="eToro examples">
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
                  <article key={story.title} className="etoro-connection-preview">
                    <div className="etoro-art" data-kind={(index + i) % 3}>
                      <div className="etoro-file">
                        <div className="etoro-bar">
                          <img src={etoroLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>eToro</span>
                        </div>
                        <div className="etoro-body">
                          <div className={["etoro-value", "etoro-cash", "etoro-pl"][index]}>
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={"etoro-connection-panel" + (i === 1 ? " etoro-reverse" : "")}
                    >
                      <p className={i === 0 ? "etoro-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="et-label">KovaGPT</b>
                      <p className={i === 0 ? "etoro-connection-answer" : "text-muted-foreground"}>
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="etoro-connection-caption">
              These examples are fictional. This page doesn’t access your eToro account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Check your account.</h2>
            <p>
              Open Connections and select eToro. Check that you’re using your real account and
              review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Compare snapshots.</h2>
            <p>
              Include the date, currency and earlier balance in your question. Identify any deposits
              or withdrawals you want included in the calculation.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your eToro account.</p>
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
        <section className="etoro-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Describe the connection problem without including account numbers or credentials.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
