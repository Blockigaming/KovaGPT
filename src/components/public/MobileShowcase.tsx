import { useState } from "react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./mobile-web-showcase.css";

const styles = ["Chat", "Files", "Voice"] as const;
const examples = [
  [
    "On the train, you remember a detail for tomorrow’s meeting.",
    "Open the conversation on your phone and add the detail while it’s fresh.",
  ],
  [
    "A teammate sends you a document while you’re away from your desk.",
    "Save it to your phone, then use the attachment button in chat to select the file.",
  ],
  [
    "You want to talk through an idea on a walk.",
    "If voice is available, open it in chat and allow microphone access when your browser asks.",
  ],
] as const;
const questions = [
  {
    q: "Do I need to install an app?",
    a: "You can open KovaGPT directly in a supported mobile browser.",
  },
  {
    q: "Where are my chats from another device?",
    a: "Sign in with the same account and open your chat history. Temporary chats won’t appear there.",
  },
  {
    q: "Can I use my phone in landscape?",
    a: "Yes. Turn your phone sideways for more room to read wide tables. Check your device’s rotation lock if the screen stays upright.",
  },
  {
    q: "Why can’t KovaGPT hear me?",
    a: "Check that your browser can use the microphone and that the site has permission. If voice is unavailable, you can still type your message.",
  },
] as const;
export function MobileShowcase() {
  const [style, setStyle] = useState<(typeof styles)[number]>("Chat");
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about mobile-web-showcase">
        <section className="about-intro" aria-labelledby="mobile-web-title">
          <p className="about-kicker">KovaGPT / Mobile</p>
          <h1 id="mobile-web-title">KovaGPT on mobile</h1>
          <p className="about-lead">
            Pick up a conversation, attach a file or talk through an idea from your phone’s browser.
          </p>
          <div className="about-actions">
            <PublicAction to="/download">View downloads</PublicAction>
            <PublicAction to="/help" secondary>
              Get help
            </PublicAction>
          </div>
          <div className="mobile-web-example" role="group" aria-label="Mobile scenarios">
            <div className="mobile-web-options" role="group" aria-label="Mobile activity">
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
            <div className="mobile-web-preview" aria-live="polite">
              <section className="mobile-web-panel">
                <h2>On the go</h2>

                <p className="mobile-web-state">{style}</p>
                <p>{examples[styles.indexOf(style)][0]}</p>
              </section>
              <section className="mobile-web-panel">
                <h2>In KovaGPT</h2>

                <p className="mobile-web-answer">{examples[styles.indexOf(style)][1]}</p>
              </section>
            </div>
            <p className="mobile-web-caption">
              These examples don’t send messages, upload files or use your microphone.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Switch screens.</h2>
            <p>
              Sign in with the same account on your phone and computer to continue a saved chat.
            </p>
          </div>
          <div className="about-editorial-copy">
            <h2>Turn for more room.</h2>
            <p>Keep your phone upright for short messages or rotate it to read a wide table.</p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Get started on your phone</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Your account</h3>
              <p>Find help signing in or recovering your account.</p>
              <PublicAction to="/help/login" secondary>
                Sign-in help
              </PublicAction>
            </article>
            <article>
              <h3>File uploads</h3>
              <p>Check which files you can attach and how to fix upload issues.</p>
              <PublicAction to="/help/files" secondary>
                File help
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="mobile-web-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Need a hand?</h2>
          <p>Tell support which phone and browser you’re using.</p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact support</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
