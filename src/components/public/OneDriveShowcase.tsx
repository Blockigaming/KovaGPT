import driveLogo from "@/assets/plugins/onedrive.svg";
import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./onedrive-showcase.css";

const styles = ["Files", "Compare", "Plans"] as const;
function FileRow({
  kind,
  name,
  info,
}: {
  kind: "PDF" | "W" | "X" | "P";
  name: string;
  info: string;
}) {
  return (
    <div className="od-row">
      <i data-type={kind}>{kind}</i>
      <div>
        <b>{name}</b>
        <small>{info}</small>
      </div>
    </div>
  );
}
const examples = [
  [
    {
      title: "Similar filenames",
      question: "Which lease should I use for my move-in date?",
      answer:
        "Use the signed PDF in Housing. It lists August 12. The Word copy in Drafts still says August 1.",
      visual: (
        <div>
          <small>My files / Housing</small>
          <FileRow kind="PDF" name="Lease – signed.pdf" info="Both signatures · August 12" />
          <small>My files / Drafts</small>
          <FileRow kind="W" name="Lease – final.docx" info="Unsigned · August 1" />
        </div>
      ),
    },
    {
      title: "Shared with me",
      question: "Which deck can I show the client?",
      answer:
        "The Partner preview is marked for external use. The internal deck includes margins. Confirm the client has access before sharing the preview.",
      visual: (
        <div>
          <FileRow kind="P" name="Partner preview.pptx" info="From Maya · 12 slides" />
          <div className="od-ok">Cover · Approved for external use</div>
          <FileRow kind="P" name="Pricing review.pptx" info="From Luis · 18 slides" />
          <div className="od-warn">Internal only · Margin analysis</div>
        </div>
      ),
    },
    {
      title: "Scanned receipts",
      question: "Which receipt matches the $86.40 card charge?",
      answer:
        "Use the June 8 scan from Harbor Supply. The $80 subtotal plus $6.40 tax matches the charge. The June 9 receipt totals $68.40.",
      visual: (
        <div>
          <small>OneDrive / Receipts / June</small>
          <div className="od-paper">
            <b>Harbor Supply · June 8</b>
            <div>
              Materials<span>$80.00</span>
            </div>
            <div>
              Tax<span>$6.40</span>
            </div>
            <div>
              Total<b>$86.40</b>
            </div>
          </div>
          <small>June 9 · City Print · $68.40</small>
        </div>
      ),
    },
  ],
  [
    {
      title: "Two estimates",
      question: "Which quote costs less once delivery is included?",
      answer:
        "Oak Studio comes to $920 delivered. Pine’s $850 quote rises to $970 with freight. Oak saves you $50.",
      visual: (
        <div>
          <small>Quotes / Oak.pdf + Pine.pdf</small>
          <div className="od-table">
            <b>Vendor</b>
            <b>Base</b>
            <b>Delivery</b>
            <span>Oak</span>
            <span>$920</span>
            <span>Included</span>
            <span>Pine</span>
            <span>$850</span>
            <span>$120</span>
          </div>
          <div className="od-ok">Oak · $50 less delivered</div>
        </div>
      ),
    },
    {
      title: "Revised terms",
      question: "What changed in the cancellation policy?",
      answer:
        "The new agreement requires 30 days’ notice instead of 14. Set your reminder 16 days earlier. Both versions still require written notice.",
      visual: (
        <div>
          <FileRow kind="W" name="Venue terms.docx" info="Two copies · Section 6" />
          <div className="od-warn">
            <small>March copy</small>
            <s>14 days’ written notice</s>
          </div>
          <div className="od-ok">
            <small>April copy</small>30 days’ written notice
          </div>
        </div>
      ),
    },
    {
      title: "Budget check",
      question: "Why are we $300 over budget?",
      answer:
        "Printing went $400 over plan, while shipping came in $100 under. That leaves a $300 overrun. Start by checking the print invoice.",
      visual: (
        <div>
          <FileRow kind="X" name="Launch costs.xlsx" info="Plan and actuals · April" />
          {[
            ["Printing", "$800 planned · $1,200 actual"],
            ["Shipping", "$500 planned · $400 actual"],
          ].map(([label, values], i) => (
            <div key={label}>
              <b>{label}</b>
              <small>{values}</small>
              <div className="od-bars">
                <i style={{ width: i ? "41.67%" : "66.67%" }} />
                <i style={{ width: i ? "33.33%" : "100%" }} />
              </div>
            </div>
          ))}
        </div>
      ),
    },
  ],
  [
    {
      title: "Application packet",
      question: "What’s missing from the files I picked?",
      answer:
        "The grant checklist asks for a signed consent form. Your selected files cover the proposal and budget. Add the signed form before submitting.",
      visual: (
        <div>
          <small>Grant guidelines.pdf · Required documents</small>
          <FileRow kind="W" name="Proposal.docx" info="Selected" />
          <FileRow kind="X" name="Budget.xlsx" info="Selected" />
          <div className="od-warn">Signed consent · Missing from selection</div>
        </div>
      ),
    },
    {
      title: "Travel documents",
      question: "When should I leave the hotel for my train?",
      answer:
        "Leave by 8:05 AM. The shuttle takes 25 minutes, which gets you to the station at 8:30, 15 minutes before departure.",
      visual: (
        <div>
          <div className="od-ticket">
            <small>Rail ticket.pdf · Departure</small>
            <b>8:45 AM</b>
            <span>Boston → New York</span>
          </div>
          <FileRow kind="PDF" name="Hotel guide.pdf" info="Station shuttle · 25 minutes" />
          <small>Your requested buffer · 15 minutes</small>
        </div>
      ),
    },
    {
      title: "Meeting notes",
      question: "Turn these notes into a handoff for Friday.",
      answer:
        "Mina, please send the final artwork by Thursday. Theo, use it to order the prints Friday morning. Flag any delay to Theo before the order goes in.",
      visual: (
        <div>
          <FileRow kind="W" name="Exhibit notes.docx" info="Installation team · Action items" />
          <div className="od-step">
            <b>Thu</b> Mina finishes artwork
          </div>
          <div className="od-step">
            <b>Fri AM</b> Theo orders prints
          </div>
          <small>Print order depends on final artwork.</small>
        </div>
      ),
    },
  ],
] as const;
const questions = [
  {
    q: "Which OneDrive files can I reference?",
    a: "Use files available through the Microsoft account and permissions you approved. Include the folder and filename when several copies look alike.",
  },
  {
    q: "What if someone shared a file with me?",
    a: "Open it in OneDrive with the connected account first. If it still isn’t available in KovaGPT, check the sharing permissions with the owner.",
  },
  {
    q: "Can KovaGPT change or share the original?",
    a: "These examples use file references. Review suggested changes in chat and use OneDrive to edit the original or manage sharing.",
  },
  {
    q: "Does this also connect SharePoint?",
    a: "SharePoint has its own connection. For a team library, check which service hosts the file and review that connection separately.",
  },
] as const;
export function OneDriveShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Files");
  const index = styles.indexOf(style);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about onedrive-connection-showcase">
        <section className="about-intro" aria-labelledby="onedrive-connection-title">
          <p className="about-kicker">
            <img src={driveLogo} alt="OneDrive" width={36} height={36} />
          </p>
          <h1 id="onedrive-connection-title">OneDrive connection</h1>
          <p className="about-lead">
            Choose the right copy, compare costs and turn the files you reference into a plan.
          </p>
          <div className="about-actions">
            <PublicAction to="/apps">Open Connections</PublicAction>
            <PublicAction to="/help/connections" secondary>
              Connection help
            </PublicAction>
          </div>
          <div className="onedrive-connection-example" role="group" aria-label="OneDrive scenarios">
            <div
              className="onedrive-connection-options"
              role="group"
              aria-label="OneDrive examples"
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
                  <article key={story.title} className="onedrive-connection-preview">
                    <div className="onedrive-art" data-kind={(index + i) % 3}>
                      <div className="onedrive-file">
                        <div className="onedrive-bar">
                          <img src={driveLogo} width={20} height={20} alt="" />
                          {story.title}
                          <span>OneDrive</span>
                        </div>
                        <div className="onedrive-body">
                          <div
                            className={
                              ["onedrive-source", "onedrive-compare", "onedrive-plan"][index]
                            }
                          >
                            {story.visual}
                          </div>
                        </div>
                      </div>
                    </div>
                    <section
                      className={"onedrive-connection-panel" + (i === 1 ? " onedrive-reverse" : "")}
                    >
                      <p
                        className={i === 0 ? "onedrive-connection-state" : "text-muted-foreground"}
                      >
                        {i === 0 ? style : story.title}
                      </p>
                      <h2>{story.question}</h2>
                      <b className="od-label">KovaGPT</b>
                      <p
                        className={i === 0 ? "onedrive-connection-answer" : "text-muted-foreground"}
                      >
                        {story.answer}
                      </p>
                    </section>
                  </article>
                );
              })}
            </div>
            <p className="onedrive-connection-caption">
              These examples are fictional. This page doesn’t access your OneDrive account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Choose the right account.</h2>
            <p>
              Open Connections and check whether OneDrive is available. Select your Microsoft
              account and review the requested permissions.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Point to the source.</h2>
            <p>
              Reference the files you want to use and ask for the exact page, section or row behind
              each answer. Check the original before acting on it.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Manage access</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Signing in</h3>
              <p>Signing in to KovaGPT does not grant access to your OneDrive account.</p>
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
        <section className="onedrive-connection-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>
            Describe the connection problem without including private file contents or credentials.
          </p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
