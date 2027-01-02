import slackLogo from "@/assets/plugins/slack.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./slack-showcase.css";

const styles = ["Channels", "Threads", "DMs"] as const;
function Msg({ by, time, children }: { by: string; time: string; children: string }) {
  return (
    <div className="sk-msg">
      <i aria-hidden="true">{by[0]}</i>
      <div>
        <b>{by}</b> <small>{time}</small>
        <div>{children}</div>
      </div>
    </div>
  );
}
const examples = [
  [
    {
      title: "# launch",
      question: "I’ve been away since Monday. What changed for launch?",
      answer:
        "The release moved from Thursday to Friday at 10 AM Eastern. Update the announcement today, but wait for Priya’s sign-off before posting.",
      visual: (
        <div>
          <small>Tuesday</small>
          <Msg by="Leo" time="9:08 AM">
            Thursday launch is on hold.
          </Msg>
          <div className="sk-mark">Wednesday · New messages</div>
          <Msg by="Priya" time="8:41 AM">
            Friday at 10 AM ET is confirmed. Update the announcement today. I’ll approve it before
            it goes out.
          </Msg>
        </div>
      ),
    },
    {
      title: "# support",
      question: "Are these reports about the same problem?",
      answer:
        "Two people reported blank PDFs after exporting on iPhone. Group those reports together. The desktop sign-in failure needs a separate investigation.",
      visual: (
        <div>
          <Msg by="Ana" time="10:02 AM">
            iPhone export gave me a blank PDF.
          </Msg>
          <Msg by="Bo" time="10:07 AM">
            Desktop login is failing here.
          </Msg>
          <Msg by="Kit" time="10:14 AM">
            Another empty PDF on iPhone after export.
          </Msg>
        </div>
      ),
    },
    {
      title: "# event-crew",
      question: "Which shift still needs someone?",
      answer:
        "The noon check-in desk is open. Dani has setup and Sol has cleanup. You could offer to take the desk from noon to 2 PM.",
      visual: (
        <div>
          <div className="sk-pin">Pinned · Saturday coverage</div>
          <Msg by="Dani" time="2:15 PM">
            I’ve got setup from 10 to noon.
          </Msg>
          <div className="sk-open">12–2 PM · Check-in desk · Open</div>
          <Msg by="Sol" time="2:18 PM">
            I can cover cleanup from 2 to 3.
          </Msg>
        </div>
      ),
    },
  ],
  [
    {
      title: "Design decision",
      question: "Did we actually agree on the blue button?",
      answer:
        "No. Blue got four reactions, but the final reply says to keep charcoal until the contrast check passes.",
      visual: (
        <div>
          <Msg by="Milo" time="9:10 AM">
            Try blue for the checkout button?
          </Msg>
          <span className="sk-pill">+1 · 4 reactions</span>
          <div className="sk-thread">
            <small>2 replies</small>
            <Msg by="Eli" time="9:18 AM">
              Has it passed the contrast check?
            </Msg>
            <Msg by="Jo" time="9:26 AM">
              Decision for now: keep charcoal until it passes.
            </Msg>
          </div>
        </div>
      ),
    },
    {
      title: "Incident recap",
      question: "What’s fixed, and what still needs checking?",
      answer:
        "New uploads work again after the rollback. Files uploaded between 2:00 and 2:12 PM still need verification. Ren owns that check.",
      visual: (
        <div>
          <Msg by="Tess" time="2:00 PM">
            Uploads are timing out.
          </Msg>
          <div className="sk-thread">
            <Msg by="Ari" time="2:12 PM">
              Rolled back. New uploads work.
            </Msg>
            <Msg by="Ren" time="2:16 PM">
              I’ll verify files from 2:00–2:12.
            </Msg>
          </div>
          <div className="sk-open">Follow-up · Verification pending</div>
        </div>
      ),
    },
    {
      title: "Unanswered asks",
      question: "What should I bump in this thread?",
      answer:
        "Ask who can bring a spare microphone. The projector and adapters are covered, so there’s no need to repeat those requests.",
      visual: (
        <div>
          <Msg by="You" time="11:05 AM">
            Can anyone bring a projector, adapters and a spare mic?
          </Msg>
          <div className="sk-thread">
            <Msg by="Rae" time="11:09 AM">
              Projector is packed.
            </Msg>
            <Msg by="Jay" time="11:20 AM">
              I’ll bring the adapters.
            </Msg>
          </div>
          <span className="sk-pill">2 replies · Last at 11:20 AM</span>
        </div>
      ),
    },
  ],
  [
    {
      title: "My promises",
      question: "What did I promise Sam before Friday?",
      answer:
        "You promised a rough cut by Thursday evening. Sam moved the captions to Monday, so you can finish the video first.",
      visual: (
        <div>
          <small>Direct message · Sam</small>
          <Msg by="You" time="3:10 PM">
            I’ll send a rough cut Thursday evening. Captions too?
          </Msg>
          <Msg by="Sam" time="3:13 PM">
            Monday is fine for captions.
          </Msg>
        </div>
      ),
    },
    {
      title: "Time zones",
      question: "Which call time works for both of us?",
      answer:
        "Suggest 3:30 PM Eastern. That’s 12:30 PM Pacific, giving you both 30 minutes before Casey has to leave.",
      visual: (
        <div>
          <small>Direct message · Casey</small>
          <Msg by="Casey" time="8:48 AM">
            I’m free noon to 1 PM Pacific for a half-hour call.
          </Msg>
          <Msg by="You" time="8:51 AM">
            I can start at 3:30 PM Eastern or later.
          </Msg>
          <div className="sk-pin">Pacific 12:30 PM · Eastern 3:30 PM</div>
        </div>
      ),
    },
    {
      title: "Private context",
      question: "Draft a team update without sharing the personal details.",
      answer:
        "“I’ll cover today’s demo. Please send me any last-minute slide changes by 2 PM. The demo time stays the same.”",
      visual: (
        <div>
          <small>Direct message · Jules</small>
          <Msg by="Jules" time="1:06 PM">
            I have a family appointment. Can you present today? Please keep the reason private.
          </Msg>
          <Msg by="You" time="1:08 PM">
            Yes. Same time. I’ll collect edits until 2 PM.
          </Msg>
          <span className="sk-pill">Draft in KovaGPT</span>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Which Slack conversations can KovaGPT read?",
    a: "Access depends on the workspace and conversations you authorize. Check the grant in Connections before asking about a private channel or direct message.",
  },
  {
    q: "How do I narrow a recap?",
    a: "Give the channel name, a time range and the decision you care about. Ask for the sender and time so you can check the original reply in Slack.",
  },
  {
    q: "Will KovaGPT post my reply?",
    a: "This connection reads messages. Suggested replies stay in chat. Review the wording and audience before posting in Slack yourself.",
  },
  {
    q: "Why is a channel missing?",
    a: "Check the workspace, your channel membership and the permissions granted to the connection. Your workspace administrator may limit access.",
  },
] as const;
export function SlackShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Channels");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about slack-connection-showcase">
        <section className="about-intro" aria-labelledby="slack-connection-title">
          <p className="about-kicker">
            <img src={slackLogo} alt="Slack" width={36} height={36} />
          </p>
          <h1 id="slack-connection-title">Slack connection</h1>
          <p className="about-lead">
            Catch up on channels, find decisions buried in threads and remember what you promised in
            DMs.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="slack-connection-example" role="group" aria-label="Slack scenarios">
            <div className="slack-connection-options" role="group" aria-label="Slack examples">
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
                  <article key={story.title} className="slack-connection-preview">
                    <div className="slack-art" data-kind={(index + i) % 3}>
                      <div className="slack-file">
                        <div className="slack-bar">
                          <img src={slackLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>Slack</span>
                        </div>
                        <div className="slack-body">
                          <div className={["slack-channel", "slack-thread", "slack-dm"][index]}>
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={"slack-connection-panel" + (i === 1 ? " slack-reverse" : "")}
                    >
                      <p className={i === 0 ? "slack-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="sk-label">KovaGPT</b>
                      <p className={i === 0 ? "slack-connection-answer" : "text-muted-foreground"}>
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="slack-connection-caption">
              These examples are fictional. This page doesn’t access your Slack account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your workspace.</h2>
            <p>
              Open Connections and check whether Slack is available. Select your Slack workspace and
              review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the last reply.</h2>
            <p>
              Ask who made the decision and when. Open the original Slack thread to check for later
              replies before you act.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your Slack account.</p>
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
        <section className="slack-connection-faq">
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
