import { useState } from "react";
import { CAPABILITY_REGISTRY } from "@/lib/capability-registry";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicTryKova } from "./PublicTryKova";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./thinking-showcase.css";

const modes = CAPABILITY_REGISTRY.modesByTier.pro;
const planDescriptions = {
  free: "Fast and quick thinking that best suits light, non-repetitive work.",
  plus: "For regular users who want a broad variety of powerful models.",
  pro: "For users who want to go above and beyond with the most advanced and powerful models Kova has to offer.",
} as const;
const questions = [
  {
    q: "When should I use Thinking?",
    a: "Use it for requests involving several constraints, comparisons, planning, or verification. A simpler request may need only a quick response.",
  },
  {
    q: "Which effort levels can I use?",
    a: "Available levels follow your plan. The effort selector shows which plans include each level; usage limits and serving availability still apply.",
  },
  {
    q: "Does choosing a higher effort guarantee a correct answer?",
    a: "No. Always check important claims, calculations, and assumptions, regardless of the selected effort.",
  },
  {
    q: "Is thinking effort the same as choosing a model?",
    a: "No. Model choice and response effort are separate controls. Model availability and supported effort depend on your account.",
  },
] as const;

export function ThinkingShowcase() {
  const [selected, setSelected] = useState<(typeof modes)[number]["id"]>("thinking");
  const configuration = modes.find((mode) => mode.id === selected) ?? modes[0];
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about public-thinking">
        <section className="about-intro" aria-labelledby="thinking-title">
          <p className="about-kicker">KovaGPT / Thinking</p>
          <h1 id="thinking-title">Thinking</h1>
          <p className="about-lead">
            Give complex questions more room. Choose the response effort that suits the task.
          </p>
          <div className="about-actions">
            <PublicAction to="/modes">Explore models and modes</PublicAction>
            <PublicAction to="/pricing" secondary>
              Compare plans
            </PublicAction>
          </div>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="thinking-depth">
          <div className="about-editorial-copy">
            <h2 id="thinking-depth">The right depth for the task.</h2>
            <p>
              Quick questions can use Lite. For harder work, choose a more deliberate response
              effort and explain the outcome, constraints, and checks that matter.
            </p>
            <p>Higher effort is not a guarantee of accuracy. Review important results yourself.</p>
          </div>
          <div className="thinking-selector">
            <h3>Choose an effort level</h3>
            <div className="thinking-options" role="group" aria-label="Response effort">
              {modes.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={configuration.id === mode.id}
                  onClick={() => setSelected(mode.id)}
                >
                  {mode.label}
                </button>
              ))}
            </div>
            <div className="thinking-selection" aria-live="polite">
              <h3>{configuration.label}</h3>
              <p>{configuration.description}</p>
              <span>
                Available on{" "}
                {configuration.minimumTier === "free"
                  ? "Free, Plus and Pro"
                  : configuration.minimumTier === "plus"
                    ? "Plus and Pro"
                    : "Pro"}
              </span>
            </div>
          </div>
        </section>
        <section className="thinking-try" aria-label="Try your selected response effort">
          <PublicTryKova
            configuration={configuration}
            unframed
            resumeAfterSignIn
            example="Compare two approaches to a project. Explain their tradeoffs and check the assumptions."
          />
          <p className="thinking-note">
            Your prompt will send after you sign in or create an account. Your plan must include the
            selected effort.
          </p>
        </section>
        <section className="about-principles" aria-labelledby="thinking-use">
          <h2 id="thinking-use">Make the most of Thinking.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Give a clear goal</h3>
              <p>Explain the result you need, your constraints, and what you have already tried.</p>
            </article>
            <article>
              <h3>Check the answer</h3>
              <p>
                Ask for assumptions, alternatives, and checks. Verify consequential results
                independently.
              </p>
            </article>
          </div>
        </section>
        <section className="thinking-plans" aria-labelledby="thinking-plans-title">
          <h2 id="thinking-plans-title">Choose your plan.</h2>
          <div className="thinking-plan-grid">
            {(["free", "plus", "pro"] as const).map((tier) => (
              <article key={tier}>
                <h3>{CAPABILITY_REGISTRY.plans[tier].name}</h3>
                <p>{planDescriptions[tier]}</p>
              </article>
            ))}
          </div>
          <div className="about-actions">
            <PublicAction to="/pricing">Compare plans</PublicAction>
            <PublicAction to="/help/plans" secondary>
              Plan and usage guidance
            </PublicAction>
          </div>
        </section>
        <div className="thinking-faq">
          <PublicFaq items={questions} />
        </div>
        <section className="about-closing" aria-labelledby="thinking-ready">
          <h2 id="thinking-ready">Start with your next question.</h2>
          <p>Choose an available effort level and bring your own task.</p>
          <div className="about-actions">
            <PublicAction to="/">Open KovaGPT</PublicAction>
            <PublicAction to="/help" secondary>
              Get help
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
