import outlookLogo from "@/assets/plugins/outlook.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./outlook-showcase.css";

const styles = ["Inbox", "Threads", "Drafts"] as const;
function Mail({ name, detail }: { name: string; detail: string }) {
  return (
    <div className="om-row">
      <i>{name[0]}</i>
      <span>
        <b>{name}</b>
        <small>{detail}</small>
      </span>
    </div>
  );
}
const examples = [
  [
    {
      title: "Focused inbox",
      question: "Which email needs a reply before lunch?",
      answer:
        "Maya needs your poster size by 11 AM to hold the print slot. The gallery can wait until Friday.",
      visual: (
        <div>
          <div className="om-tabs">
            <b>Focused</b>Other
          </div>
          <Mail
            name="Maya · Print studio"
            detail="8:42 AM · Confirm the poster size by 11 AM today."
          />
          <Mail name="Gallery team" detail="8:15 AM · Send artist bios by Friday." />
        </div>
      ),
    },
    {
      title: "Order confirmation",
      question: "What do I need at pickup?",
      answer:
        "Show the desk your ID and order number PX-248. Pickup is at the West Street store after 3 PM.",
      visual: (
        <div>
          <small>Receipts / Paper Exchange</small>
          <b>Ready for collection</b>
          <div className="om-change">PX-248 · West Street</div>
          <span>After 3 PM today. Bring ID and your order number.</span>
        </div>
      ),
    },
    {
      title: "Flagged mail",
      question: "Who’s still waiting on me?",
      answer:
        "Send Eli the updated seating plan by Thursday. Nia already confirmed she has the guest list.",
      visual: (
        <div>
          <div className="om-note">⚑ Follow up by Thursday</div>
          <Mail name="Eli · Venue" detail="Could you send the revised seating plan?" />
          <span>✓ Nia · Guest list received</span>
        </div>
      ),
    },
  ],
  [
    {
      title: "Conversation history",
      question: "Where should the crew unload?",
      answer:
        "Use Dock B at 7 AM. Jo changed the dock in the latest reply and kept the original time.",
      visual: (
        <div>
          <b>Re: Load-in instructions</b>
          <div className="om-quote">
            <small>Sam · Yesterday</small>Dock A at 7 AM.
          </div>
          <div className="om-change">
            <small>Jo · 9:12 AM</small>Switch to Dock B. Same time.
          </div>
        </div>
      ),
    },
    {
      title: "Proof revisions",
      question: "Which proof did the editor approve?",
      answer:
        "Use cover-v3.pdf. Alex approved it for print after the designer corrected the spine on version 2.",
      visual: (
        <div>
          <small>Design / 3 messages</small>
          <s>cover-v2.pdf</s>
          <div className="om-chip">PDF · cover-v3.pdf</div>
          <Mail name="Designer" detail="Fixed the spine in v3." />
          <span>Alex · v3 approved for print.</span>
        </div>
      ),
    },
    {
      title: "Reply all",
      question: "Am I responsible for both tasks?",
      answer:
        "You only need to send the room number. Luis is handling the projector, and Ana is copied for visibility.",
      visual: (
        <div>
          <b>Workshop setup</b>
          <span>To: You, Luis</span>
          <small>Cc: Ana · FYI</small>
          <div className="om-quote">
            Please send the room number. Luis, can you bring the projector?
          </div>
          <span>Luis · I’ll bring it.</span>
        </div>
      ),
    },
  ],
  [
    {
      title: "Interview invitation",
      question: "Draft a short reply choosing Friday.",
      answer:
        "Hi Priya, Friday at 10 AM Eastern works for me. Could you send the video link? Thanks!",
      visual: (
        <div>
          <Mail name="Priya · Recruiting" detail="Which time works for a video interview?" />
          <div className="om-tabs">
            <span>Thu · 2 PM</span>
            <b>Fri · 10 AM</b>
          </div>
          <small>Eastern time · Link to follow</small>
        </div>
      ),
    },
    {
      title: "Support request",
      question: "Ask for the missing detail without repeating their questions.",
      answer:
        "Hi Jules, thanks for the screenshot and the browser version. What time did the export fail, including your time zone? That’ll help us find the right log entry.",
      visual: (
        <div>
          <b>Re: Export error #481</b>
          <small>From Jules · Support inbox</small>
          <span>✓ Screenshot received</span>
          <span>✓ Browser version included</span>
          <div className="om-note">Still needed · Time of error and zone</div>
        </div>
      ),
    },
    {
      title: "Coverage handoff",
      question: "Write a handoff for the supplier.",
      answer:
        "Hi, I’ll be away Monday through Wednesday. Please send urgent delivery updates to Ren and keep invoices in this thread. I’ll review them Thursday.",
      visual: (
        <div>
          <small>Internal mail · Coverage plan</small>
          <b>Monday – Wednesday</b>
          <div className="om-change">Ren covers urgent deliveries</div>
          <div className="om-quote">
            Keep invoices on the supplier thread for your return Thursday.
          </div>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Can KovaGPT send a message for me?",
    a: "This connection reads mail. Drafts here are suggested replies in chat. You decide what to copy and send in Outlook.",
  },
  {
    q: "Does this include Outlook Calendar?",
    a: "Calendar access is separate. Choose Outlook Calendar in Connections to review its permissions.",
  },
  {
    q: "Why does Outlook say Reconnect?",
    a: "KovaGPT needs authorization again. Open Connections, select Outlook and check which Microsoft account you’re authorizing.",
  },
  {
    q: "How do I disconnect Outlook?",
    a: "Open Connections, choose Outlook and disconnect it. If your organization manages access, ask your administrator about Microsoft permissions.",
  },
] as const;
export function OutlookShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Inbox");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about outlook-connection-showcase">
        <section className="about-intro" aria-labelledby="outlook-connection-title">
          <p className="about-kicker">
            <img src={outlookLogo} alt="Outlook" width={36} height={36} />
          </p>
          <h1 id="outlook-connection-title">Outlook connection</h1>
          <p className="about-lead">
            Catch deadlines in Outlook mail, follow a conversation and draft a reply in KovaGPT.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="outlook-connection-example" role="group" aria-label="Outlook scenarios">
            <div className="outlook-connection-options" role="group" aria-label="Outlook examples">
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
                  <article key={story.title} className="outlook-connection-preview">
                    <div className="outlook-art" data-kind={(index + i) % 3}>
                      <div className="outlook-file">
                        <div className="outlook-bar">
                          <img src={outlookLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>Outlook</span>
                        </div>
                        <div className="outlook-body">
                          <div
                            className={["outlook-inbox", "outlook-thread", "outlook-draft"][index]}
                          >
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={"outlook-connection-panel" + (i === 1 ? " outlook-reverse" : "")}
                    >
                      <p className={i === 0 ? "outlook-connection-state" : "text-muted-foreground"}>
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="om-label">KovaGPT</b>
                      <p
                        className={i === 0 ? "outlook-connection-answer" : "text-muted-foreground"}
                      >
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="outlook-connection-caption">
              These examples are fictional. This page doesn’t access your Outlook account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your mailbox.</h2>
            <p>
              Open Connections and check whether Outlook is available. Select your Microsoft account
              and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Keep replies in your hands.</h2>
            <p>
              KovaGPT reads authorized mail. Review the suggested text in chat, then copy it into
              Outlook and check the recipients before sending.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your Outlook account.</p>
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
        <section className="outlook-connection-faq">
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
