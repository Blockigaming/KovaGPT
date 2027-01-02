import sharepointLogo from "@/assets/plugins/sharepoint.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./sharepoint-showcase.css";

const styles = ["Files", "Sites", "Lists"] as const;
const examples = [
  [
    {
      title: "Version history",
      question: "Which handbook should I send to new hires?",
      answer:
        "Send version 3.0. HR approved it on June 4. The newer 3.1 is a draft, so check back with HR before sharing that revision.",
      visual: (
        <div className="sp-history">
          <b>Employee handbook.docx</b>
          {[
            ["3.1", "Draft", "June 6 · Edits in progress"],
            ["3.0", "Approved", "June 4 · HR sign-off"],
            ["2.0", "Archived", "April 12 · Previous edition"],
          ].map(([v, label, date]) => (
            <div key={v}>
              <i>{v}</i>
              <span>
                <b>{label}</b>
                <small>{date}</small>
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      title: "Document library",
      question: "Where’s the signed venue agreement?",
      answer:
        "Open Events → Contracts → North Hall. The signed copy is Venue.pdf. The Word document beside it is still a proposal.",
      visual: (
        <div className="sp-files">
          <small>Events / Contracts / North Hall</small>
          <b>North Hall</b>
          <div>
            <i>W</i>
            <span>
              Venue.docx<small>Proposal · May 8</small>
            </span>
          </div>
          <div>
            <i>PDF</i>
            <span>
              Venue.pdf<small>Signed · May 14</small>
            </span>
          </div>
        </div>
      ),
    },
    {
      title: "Sharing links",
      question: "Why can’t the photographer open this folder?",
      answer:
        "The link is limited to people in your organization. Ask the folder owner to invite the photographer by email if your sharing policy allows it.",
      visual: (
        <div className="sp-access">
          <b>Campaign photos</b>
          <small>Manage access / Links</small>
          <div>
            People in your organization<small>Can view · Sign-in required</small>
          </div>
          <span>Photographer · External guest</span>
        </div>
      ),
    },
  ],
  [
    {
      title: "Site usage",
      question: "When should I post our next team update?",
      answer:
        "Try Wednesday. The site averaged 480 visits on Wednesdays, twice Friday’s 240. Compare the next post’s views with your last Friday update to see if the timing helps.",
      visual: (
        <div className="sp-traffic">
          <b>Average daily site visits</b>
          <small>Team hub · Last four weeks</small>
          <div className="sp-week">
            {[320, 395, 480, 350, 240].map((visits, i) => (
              <div key={i}>
                <span>{visits}</span>
                <i aria-hidden="true" style={{ height: (visits / 500) * 100 + "%" }} />
                <small>{["Mon", "Tue", "Wed", "Thu", "Fri"][i]}</small>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    {
      title: "Quick links",
      question: "I lost my badge. Which form do I need?",
      answer:
        "Choose Replacement badge under Workplace. The Visitor pass form is for guests. You’ll need your employee ID to request the replacement.",
      visual: (
        <div className="sp-links">
          <b>Workplace</b>
          <small>Quick links</small>
          <div>
            <span>Visitor pass</span>
            <span>Desk booking</span>
            <span>Replacement badge</span>
            <span>IT support</span>
          </div>
          <small>Badge requests require an employee ID.</small>
        </div>
      ),
    },
    {
      title: "Site contacts",
      question: "Who should I ask about the missing sales figures?",
      answer:
        "Ask Jules in Sales Operations for the June figures. Ren maintains the site, but Jules owns the monthly sales report.",
      visual: (
        <div className="sp-people">
          <b>Sales hub</b>
          {[
            ["J", "Jules Reed", "Sales Operations · Monthly sales report"],
            ["R", "Ren Park", "Site owner · Pages and permissions"],
          ].map(([initial, name, role]) => (
            <div key={name}>
              <i>{initial}</i>
              <span>
                <b>{name}</b>
                <small>{role}</small>
              </span>
            </div>
          ))}
        </div>
      ),
    },
  ],
  [
    {
      title: "Request tracker",
      question: "Which request needs a follow-up today?",
      answer:
        "Follow up with Kai on the projector request. It’s due today and still waiting for approval. The chairs are already approved.",
      visual: (
        <div className="sp-tracker">
          <b>Equipment requests</b>
          {[
            ["Projector", "Kai · Today", "Pending"],
            ["Chairs", "Jo · Today", "Approved"],
            ["Speakers", "Ari · Friday", "Pending"],
          ].map(([name, owner, status]) => (
            <div key={name}>
              <span>
                {name}
                <small>{owner}</small>
              </span>
              <em>{status}</em>
            </div>
          ))}
        </div>
      ),
    },
    {
      title: "Inventory",
      question: "How many welcome kits should I order?",
      answer:
        "Order 13 kits to reach the target of 40. You have 19 on hand and 8 already on order. Counting the incoming delivery avoids buying eight extras.",
      visual: (
        <div className="sp-stock">
          <small>Supply list / Welcome kits</small>
          <b>40 kits needed</b>
          <div aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <span>
            In stock <b>19</b>
          </span>
          <span>
            On order <b>8</b>
          </span>
          <span>
            Still needed <b>13</b>
          </span>
        </div>
      ),
    },
    {
      title: "Calendar view",
      question: "Can we fit a 90-minute rehearsal before lunch?",
      answer:
        "Book Studio A from 10 to 11:30 am. That fits between the photo shoot and the sound check, with no setup time to spare.",
      visual: (
        <div className="sp-day">
          <b>Studio A · Thursday</b>
          <span>9 am&#x3000; Photo shoot</span>
          <span>10 am – 11:30 am&#x3000; Open</span>
          <span>11:30 am&#x3000; Sound check</span>
          <small>Room bookings / Calendar</small>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Does signing in with Microsoft connect SharePoint?",
    a: "No. Check the organization and permissions when connecting SharePoint. Your administrator may need to approve access.",
  },
  {
    q: "Why can’t I find a document?",
    a: "Check the site, library and file name. Try opening the document in SharePoint with the same account. If you can’t open it, ask the site owner about access.",
  },
  {
    q: "Will these examples change my files or lists?",
    a: "No. The examples use fictional content. Switching views doesn’t open your site, change permissions or update list items.",
  },
  {
    q: "How do I remove access?",
    a: "Disconnect SharePoint in Connections. Check with your Microsoft administrator if your organization manages app permissions.",
  },
] as const;
export function SharePointShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Files");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about sharepoint-connection-showcase">
        <section className="about-intro" aria-labelledby="sharepoint-connection-title">
          <p className="about-kicker">
            <img src={sharepointLogo} alt="SharePoint" width={36} height={36} />
          </p>
          <h1 id="sharepoint-connection-title">SharePoint connection</h1>
          <p className="about-lead">
            Find the approved file, compare site traffic and see which requests need your attention.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div
            className="sharepoint-connection-example"
            role="group"
            aria-label="SharePoint scenarios"
          >
            <div
              className="sharepoint-connection-options"
              role="group"
              aria-label="SharePoint examples"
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
                  <article key={story.title} className="sharepoint-connection-preview">
                    <div className="sharepoint-art" data-kind={(index + i) % 3}>
                      <div className="sharepoint-file">
                        <div className="sharepoint-bar">
                          <img src={sharepointLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>SharePoint</span>
                        </div>
                        <div className="sharepoint-body">
                          <div
                            className={
                              ["sharepoint-doc", "sharepoint-site", "sharepoint-list"][index]
                            }
                          >
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={
                        "sharepoint-connection-panel" + (i === 1 ? " sharepoint-reverse" : "")
                      }
                    >
                      <p
                        className={
                          i === 0 ? "sharepoint-connection-state" : "text-muted-foreground"
                        }
                      >
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="sp-label">KovaGPT</b>
                      <p
                        className={
                          i === 0 ? "sharepoint-connection-answer" : "text-muted-foreground"
                        }
                      >
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="sharepoint-connection-caption">
              These examples are fictional. This page doesn’t access your SharePoint account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose your organization.</h2>
            <p>
              Open Connections and check whether SharePoint is available. Select your organization
              and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Check the source.</h2>
            <p>
              Include the site name and document title in your question. Open the original item in
              SharePoint to check the details.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your SharePoint account.</p>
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
        <section className="sharepoint-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>
            Describe the connection problem without including confidential files or credentials.
          </p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
