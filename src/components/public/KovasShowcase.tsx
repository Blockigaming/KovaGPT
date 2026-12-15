import { BookOpen, Code2, PenLine } from "lucide-react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./kovas-showcase.css";

const examples = [
  {
    title: "Writing reviewer",
    description: "Improve clarity, structure and tone.",
    icon: PenLine,
    color: "rose",
  },
  {
    title: "Study partner",
    description: "Explore a topic with explanations and practice questions.",
    icon: BookOpen,
    color: "blue",
  },
  {
    title: "Coding helper",
    description: "Reason through an implementation and check possible solutions.",
    icon: Code2,
    color: "gold",
  },
] as const;

const questions = [
  {
    q: "What is a Kova?",
    a: "A Kova is a specialized chat with a defined purpose, instructions and supported settings.",
  },
  {
    q: "Can I make my own Kova?",
    a: "Signed-in accounts can create and manage Kovas. Available modes and tools depend on your account and plan.",
  },
  {
    q: "Where can I find published Kovas?",
    a: "The community directory shows Kovas published through KovaGPT. Availability can change.",
  },
  {
    q: "Does a shared Kova give me the creator's permissions?",
    a: "No. Kovas use your own account's permissions and plan.",
  },
] as const;

export function KovasShowcase() {
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about public-kovas">
        <section className="about-intro" aria-labelledby="kovas-title">
          <p className="about-kicker">KovaGPT / Kovas</p>
          <h1 id="kovas-title">Kovas</h1>
          <p className="about-lead">
            Specialized chats for the way you work. Give a conversation a purpose and make it your
            own.
          </p>
          <div className="about-actions">
            <PublicAction to="/assistants">Explore Kovas</PublicAction>
            <PublicAction to="/kovas" secondary>
              Create a Kova
            </PublicAction>
          </div>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="kovas-purpose">
          <div className="about-editorial-copy">
            <h2 id="kovas-purpose">Start with a purpose.</h2>
            <p>
              Set a clear goal for a conversation, then use instructions and relevant context to
              guide how it responds.
            </p>
            <p>Explore published Kovas or create one tailored to a task you return to often.</p>
          </div>
          <div className="kovas-example-art" aria-label="Illustrative specialized chats">
            <span className="kovas-art-caption">Examples of specialized chats</span>
            {examples.map(({ title, description, icon: Icon, color }) => (
              <article className="kovas-example" data-color={color} key={title}>
                <span className="kovas-example-icon">
                  <Icon size={24} strokeWidth={1.7} aria-hidden="true" />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </article>
            ))}
            <span className="kovas-art-caption">
              Illustrative examples, not published listings.
            </span>
          </div>
        </section>
        <section className="about-statement" aria-labelledby="kovas-statement">
          <div className="about-statement-copy">
            <h2 id="kovas-statement">One workspace. A conversation for every purpose.</h2>
            <p>Keep the context that matters. Leave the rest behind.</p>
          </div>
          <div className="kovas-ribbon" aria-hidden="true">
            <svg viewBox="0 0 1200 210" preserveAspectRatio="xMidYMid slice">
              <path fill="#dbe5ee" d="M0 0H1200V210H0Z" />
              <path fill="#738da9" d="M0 150C240-65 395 270 620 85S965-55 1200 90V210H0Z" />
              <path fill="#b2c8d7" d="M0 190C290 45 370 300 660 155S1010 45 1200 170V210H0Z" />
              <path fill="#e9b5a8" d="M0 65C210 225 405-90 690 40S950 220 1200 10V0H0Z" />
              <path fill="#edce95" d="M0 0H1200V45C970 170 800-35 600 20S240 130 0 15Z" />
            </svg>
          </div>
        </section>
        <section className="about-editorial about-structure" aria-labelledby="kovas-create">
          <div className="kovas-example-art" aria-label="Illustrative Kova configuration">
            <span className="kovas-art-caption">Example configuration</span>
            <h3>My Kova</h3>
            <div className="kovas-config-field">
              <strong>Name and description</strong>
              <p>A focused conversation for a recurring task.</p>
            </div>
            <div className="kovas-config-field">
              <strong>Instructions</strong>
              <p>Ask clear questions, explain your approach and check important details.</p>
            </div>
            <div className="kovas-config-field">
              <strong>Context and tools</strong>
              <p>Choose supported options that fit your task.</p>
            </div>
            <span className="kovas-art-caption">
              Illustration only. Configure real Kovas in the app.
            </span>
          </div>
          <div className="about-editorial-copy">
            <h2 id="kovas-create">Make it your own.</h2>
            <p>
              Give your Kova a name, description and instructions. Add supported context and
              available tools. Keep only information you are authorized to use.
            </p>
            <div className="about-actions">
              <PublicAction to="/kovas">Open Kovas workspace</PublicAction>
            </div>
          </div>
        </section>
        <section className="about-principles" aria-labelledby="kovas-control">
          <h2 id="kovas-control">Explore with confidence.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Discover published Kovas</h3>
              <p>Find Kovas published through KovaGPT, without imported third-party listings.</p>
              <div className="about-actions">
                <PublicAction to="/assistants" secondary>
                  Community directory
                </PublicAction>
              </div>
            </article>
            <article>
              <h3>Stay in control</h3>
              <p>
                Your permissions and plan determine available capabilities. Review a Kova's
                instructions, data needs and output before relying on it.
              </p>
              <div className="about-actions">
                <PublicAction to="/pricing" secondary>
                  Compare plans
                </PublicAction>
                <PublicAction to="/privacy" secondary>
                  Privacy
                </PublicAction>
              </div>
            </article>
          </div>
        </section>
        <div className="kovas-faq">
          <PublicFaq items={questions} />
        </div>
        <section className="about-closing" aria-labelledby="kovas-ready">
          <h2 id="kovas-ready">Find your next conversation.</h2>
          <p>Start with a published Kova or create a specialized chat of your own.</p>
          <div className="about-actions">
            <PublicAction to="/assistants">Explore Kovas</PublicAction>
            <PublicAction to="/kovas" secondary>
              Create a Kova
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
