import { useState } from "react";
import { FileText, Folder, MessageSquare, Settings } from "lucide-react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./projects-showcase.css";

const views = ["Chats", "Files", "Instructions"] as const;
type ProjectView = (typeof views)[number];

const examples = {
  Chats: [
    ["Plan the garden", "Choose a layout and make a planting plan."],
    ["Research plants", "Compare plants for the available space."],
    ["Prepare the budget", "Review the cost of materials and supplies."],
  ],
  Files: [
    ["project-brief.pdf", "Project goals and next steps"],
    ["weekly-budget.xlsx", "Materials and estimated expenses"],
    ["project-overview.pptx", "Garden proposal"],
  ],
} as const;

const questions = [
  {
    q: "What can I keep in a project?",
    a: "Projects bring together related conversations, supported files, images, notes, tasks, and project instructions. Keep the material relevant to the work.",
  },
  {
    q: "How do project instructions work?",
    a: "Project instructions guide conversations in that project. The project owner can update them as the work changes.",
  },
  {
    q: "Can I work with other people?",
    a: "Shared projects use membership and file permissions to control access. Review who can access a project before adding sensitive material.",
  },
  {
    q: "Which plans include Projects?",
    a: "Projects are available to signed-in Free, Plus, and Pro accounts. Usage and file allowances vary by plan.",
  },
] as const;

export function ProjectsShowcase() {
  const [view, setView] = useState<ProjectView>("Chats");
  const Icon = view === "Chats" ? MessageSquare : FileText;
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about public-projects-showcase">
        <section className="about-intro" aria-labelledby="projects-title">
          <p className="about-kicker">KovaGPT / Projects</p>
          <h1 id="projects-title">Projects</h1>
          <p className="about-lead">
            Give your ideas a place to grow. Keep conversations, files, and instructions together as
            your work evolves.
          </p>
          <div className="about-actions">
            <PublicAction to="/projects">Open Projects</PublicAction>
            <PublicAction to="/help/projects" secondary>
              Learn about Projects
            </PublicAction>
          </div>
          <div
            className="projects-example"
            role="group"
            aria-label="Illustrative project workspace"
          >
            <div className="projects-example-intro">
              <div className="projects-folder">
                <Folder size={32} aria-hidden="true" />
              </div>
              <div>
                <p className="about-kicker">Sample project</p>
                <h2>Community garden</h2>
                <p>Plan a shared garden, from the first idea to planting day.</p>
              </div>
              <div className="projects-example-summary">
                <span>3 chats</span>
                <span>3 files</span>
              </div>
            </div>
            <div
              className="projects-example-options"
              role="group"
              aria-label="Project example views"
            >
              {views.map((label) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={view === label}
                  onClick={() => setView(label)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="projects-example-body" aria-live="polite">
              <section className="projects-example-preview" aria-label="Selected project content">
                <h3>{view}</h3>
                {view === "Instructions" ? (
                  <div className="projects-instruction">
                    <Settings size={22} aria-hidden="true" />
                    <div>
                      <strong>Project instructions</strong>
                      <p>
                        Keep suggestions practical, use the garden brief for context, and consider
                        the available space, seasonal plants, and budget.
                      </p>
                    </div>
                  </div>
                ) : (
                  <ul className="projects-example-list">
                    {examples[view].map(([title, detail]) => (
                      <li key={title}>
                        <Icon size={20} aria-hidden="true" />
                        <div>
                          <strong>{title}</strong>
                          <p>{detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <div className="projects-example-copy">
                <p className="about-kicker">One place for your work</p>
                <h3>
                  {view === "Chats"
                    ? "Pick up where you left off."
                    : view === "Files"
                      ? "Keep your sources close."
                      : "Set the direction once."}
                </h3>
                <p>
                  {view === "Chats"
                    ? "Organize conversations around the same goal, so you can find related ideas and continue the work."
                    : view === "Files"
                      ? "Keep supported source files with the project and select relevant material when you need it."
                      : "Add instructions for this project to guide new conversations as the work develops."}
                </p>
              </div>
            </div>
            <p className="projects-example-caption">
              Illustrative sample workspace. No project or file is created by this example.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="projects-context">
          <div className="about-editorial-copy">
            <h2 id="projects-context">Stay organized as you work.</h2>
            <p>
              Create a project for a continuing goal. Keep related chats together, add supported
              source files, and update project instructions when your plans change.
            </p>
            <div className="about-actions">
              <PublicAction to="/features/files" secondary>
                Explore working with files
              </PublicAction>
            </div>
          </div>
          <div className="projects-context-list">
            {[
              {
                icon: MessageSquare,
                label: "Conversations",
                description: "Return to related work without searching every chat.",
              },
              {
                icon: FileText,
                label: "Source material",
                description: "Keep the files that support your project together.",
              },
              {
                icon: Settings,
                label: "Instructions",
                description: "Give project conversations a consistent direction.",
              },
            ].map(({ icon: ContextIcon, label, description }) => (
              <div key={label} className="projects-context-item">
                <ContextIcon size={24} aria-hidden="true" />
                <div>
                  <h3>{label}</h3>
                  <p>{description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="about-principles" aria-labelledby="projects-access">
          <h2 id="projects-access">Work your way.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Keep a personal project</h3>
              <p>Group ongoing work for your own account and maintain the context you need.</p>
            </article>
            <article>
              <h3>Share with the right people</h3>
              <p>
                Shared projects use membership and file permissions. Review access before sharing
                and keep private information in the appropriate workspace.
              </p>
            </article>
          </div>
        </section>
        <section className="projects-plans" aria-labelledby="projects-plans-title">
          <h2 id="projects-plans-title">Start on any plan.</h2>
          <p>Projects are available with Free, Plus, and Pro. Usage and file limits still apply.</p>
          <div className="about-actions">
            <PublicAction to="/pricing">Compare plans</PublicAction>
            <PublicAction to="/help/plans" secondary>
              Plan and usage guidance
            </PublicAction>
          </div>
        </section>
        <section className="projects-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing" aria-labelledby="projects-ready">
          <h2 id="projects-ready">Make room for your next idea.</h2>
          <p>Create a project, bring your sources, and start a conversation.</p>
          <div className="about-actions">
            <PublicAction to="/projects">Open Projects</PublicAction>
            <PublicAction to="/help/projects" secondary>
              Project guidance
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
