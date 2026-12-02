import { NovaLogo } from "@/components/NovaLogo";
import { useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import { PublicAction, PublicHero } from "@/components/public/PublicSections";
import { Button } from "@/components/ui/button";

const examples = [
  {
    label: "Write",
    prompt: "Help me turn these rough notes into a clear first draft.",
    title: "Find the thread in your ideas.",
    body: "Start with the main point, give it a little context, and close with a useful next step. Then refine the tone until it sounds like you.",
    steps: ["A clear opening", "The details that matter", "A next step your reader can take"],
  },
  {
    label: "Learn",
    prompt: "Explain a difficult idea, then help me check my understanding.",
    title: "Make room for the next question.",
    body: "Break a topic into smaller parts. Try an example, explain it in your own words, and revisit the part that still feels unclear.",
    steps: ["Understand the idea", "Work through an example", "Try it for yourself"],
  },
  {
    label: "Plan",
    prompt: "Help me turn a big project into a manageable plan.",
    title: "Give the work a place to start.",
    body: "Define the outcome, gather what you need, and choose the first useful task. Keep the plan flexible as you learn more.",
    steps: ["Define the outcome", "Set a few milestones", "Choose the first task"],
  },
] as const;

const featureLinks = [
  ["Chat", "/features/chat", "Ask, explore and refine"],
  ["Search", "/features/search", "Find and review sources"],
  ["Thinking", "/features/reasoning", "Work through a problem"],
  ["Images", "/features/images", "Explore visual creation"],
  ["Files", "/features/files", "Work with documents"],
  ["Projects", "/features/projects", "Organize ongoing work"],
  ["Library", "/features/library", "Find your saved content"],
  ["Voice", "/features/voice", "Explore voice conversations"],
  ["Agents", "/features/agents", "Explore delegated tasks"],
  ["Cloud Browser", "/features/cloud-browser", "Explore browser-assisted work"],
  ["Scheduled Tasks", "/features/scheduled-tasks", "Plan recurring tasks"],
  ["Connections", "/connections", "Connect supported services"],
] as const;

export function ProductOverview() {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];
  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        className="public-overview"
        data-ui-reference="grok-product-overview"
      >
        <PublicHero
          eyebrow=""
          title="Chat, learn and create in KovaGPT."
          description="Ask a question, shape an idea, or organize a project. Explore what KovaGPT can help you do, then start your own conversation."
        >
          <PublicAction to="/">Open KovaGPT</PublicAction>
          <PublicAction to="/features" secondary>
            Explore features
          </PublicAction>
        </PublicHero>

        <section
          className="public-workflow-example"
          data-ui-reference="chatgpt-conversation-example"
          aria-labelledby="workflow-example-title"
        >
          <aside className="public-example-sidebar">
            <span className="public-example-sidebar-brand">
              <NovaLogo decorative className="h-6 w-6" /> KovaGPT
            </span>
            <small>Example conversations</small>
            <div className="public-example-options" role="group" aria-label="Choose an example">
              {examples.map((item, index) => (
                <Button
                  key={item.label}
                  type="button"
                  variant={selected === index ? "secondary" : "ghost"}
                  aria-pressed={selected === index}
                  aria-controls="workflow-example-content"
                  onClick={() => setSelected(index)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </aside>
          <div className="public-example-main">
            <div className="public-example-toolbar">
              <h2 id="workflow-example-title">One conversation. Many possibilities.</h2>
            </div>
            <div
              id="workflow-example-content"
              className="public-example-conversation"
              aria-live="polite"
            >
              <p className="public-example-prompt">{example.prompt}</p>
              <div className="public-example-answer">
                <p className="public-eyebrow">KovaGPT · Example response</p>
                <h3>{example.title}</h3>
                <p>{example.body}</p>
                <ol>
                  {example.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="public-example-start">
              <p className="public-example-caption">
                Illustrative conversation. Select an example to change the sample response.
              </p>
              <PublicAction to="/">Start your own conversation</PublicAction>
            </div>
          </div>
        </section>

        <section className="public-use-cases" aria-labelledby="use-cases-title">
          <div className="public-section-heading">
            <h2 id="use-cases-title">
              For your work, your ideas,
              <br />
              and everything in between.
            </h2>
          </div>
          <div className="public-use-case-grid">
            <article className="public-use-case">
              <h3>Find the right words.</h3>
              <p>
                Shape a first draft, try a different tone, or make a complicated idea easier to
                follow.
              </p>
              <div
                className="public-document-illustration"
                aria-label="Illustrative writing outline"
              >
                <span className="public-illustration-label">Example · First draft</span>
                <strong>
                  A small idea.
                  <br />A clear beginning.
                </strong>
                <span className="public-illustration-rule" />
                <span className="public-illustration-rule" />
                <span className="public-illustration-rule is-short" />
                <span className="public-illustration-note">Make it sound like you.</span>
              </div>
            </article>
            <article className="public-use-case">
              <h3>Follow your curiosity.</h3>
              <p>
                Ask a follow-up, work through an example, and find a way of understanding that
                clicks.
              </p>
              <div
                className="public-learning-illustration"
                aria-label="Illustrative learning conversation"
              >
                <span className="public-illustration-label">Example · Learn together</span>
                <span className="public-learning-question">Can you explain it another way?</span>
                <span className="public-learning-answer">Let’s start with something familiar.</span>
                <span className="public-learning-question">Now give me a question to try.</span>
              </div>
            </article>
            <article className="public-use-case">
              <h3>See the next step.</h3>
              <p>
                Break a big task into smaller pieces and turn an open-ended idea into a useful plan.
              </p>
              <div className="public-plan-illustration" aria-label="Illustrative project plan">
                <span className="public-illustration-label">Example · Project outline</span>
                <ol>
                  <li>
                    <span>01</span>Define the outcome
                  </li>
                  <li>
                    <span>02</span>Gather your ideas
                  </li>
                  <li>
                    <span>03</span>Choose where to start
                  </li>
                </ol>
              </div>
            </article>
          </div>
        </section>

        <section className="public-overview-features" aria-labelledby="overview-features-title">
          <div className="public-section-heading">
            <h2 id="overview-features-title">Explore more of KovaGPT.</h2>
            <p>Discover the tools, their requirements, and how to get started.</p>
          </div>
          <div className="public-overview-feature-links">
            {featureLinks.map(([label, to, description]) => (
              <PublicAction key={to} to={to} secondary>
                <span className="public-feature-label">{label}</span>
                <span className="public-feature-description">{description}</span>
              </PublicAction>
            ))}
          </div>
        </section>

        <section className="public-plan-band" aria-labelledby="overview-plans-title">
          <div>
            <h2 id="overview-plans-title">A plan for the way you work.</h2>
            <p>
              Compare Free, Plus, Pro, Business and Enterprise, including published allowances and
              workspace options.
            </p>
          </div>
          <PublicAction to="/pricing">Explore plans</PublicAction>
        </section>

        <section className="public-control-section" aria-labelledby="overview-control-title">
          <div className="public-section-heading">
            <h2 id="overview-control-title">Your work. Your choices.</h2>
            <p>Understand your settings and take a thoughtful approach to every answer.</p>
          </div>
          <div className="public-control-grid">
            <article>
              <h3>Know your privacy options.</h3>
              <p>
                Review how KovaGPT handles information and where to find your account and data
                controls.
              </p>
              <PublicAction to="/consumer-privacy" secondary>
                Explore privacy controls
              </PublicAction>
            </article>
            <article>
              <h3>Keep your judgment in the loop.</h3>
              <p>
                AI can make mistakes. Check sources, review important details, and decide what works
                for you.
              </p>
              <PublicAction to="/" secondary>
                Start a conversation
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="public-closing" aria-labelledby="overview-closing-title">
          <h2 id="overview-closing-title">Start with KovaGPT.</h2>
          <PublicAction to="/">Open KovaGPT</PublicAction>
        </section>
      </main>
    </PublicShell>
  );
}
