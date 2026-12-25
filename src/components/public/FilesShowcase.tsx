import { useState } from "react";
import { FileText, Table2, Monitor } from "lucide-react";
import { CAPABILITY_REGISTRY, PLAN_ALLOWANCE_COPY } from "@/lib/capability-registry";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./files-showcase.css";

const examples = [
  {
    label: "Document",
    filename: "project-brief.pdf",
    icon: FileText,
    prompt: "Summarize the goals and identify the next steps in this brief.",
  },
  {
    label: "Spreadsheet",
    filename: "weekly-budget.xlsx",
    icon: Table2,
    prompt: "Which category has the highest expense, and what is the total?",
  },
  {
    label: "Presentation",
    filename: "project-overview.pptx",
    icon: Monitor,
    prompt: "Extract the key points and suggest questions for the discussion.",
  },
] as const;

const expenses = [
  ["Materials", 84],
  ["Printing", 36],
  ["Transport", 48],
  ["Supplies", 22],
] as const;

const questions = [
  {
    q: "What types of files can I attach?",
    a: "Chat accepts text, code, CSV, JSON, and images. Supported PDF, DOCX, XLSX, and PPTX files can provide extracted readable text.",
  },
  {
    q: "How large can a document be?",
    a: "Document text extraction supports files up to 10 MB. Account upload allowances and other file limits also apply.",
  },
  {
    q: "Will KovaGPT see the original document layout?",
    a: "Extraction can omit formatting, scanned content, or unreadable pages. A Library original preview or download is separate from the extracted text.",
  },
  {
    q: "Can I run a spreadsheet or uploaded code?",
    a: "You can ask about supported extracted data and code, but file analysis is not a general spreadsheet or code execution environment.",
  },
] as const;

function ExamplePreview({ selected }: { selected: number }) {
  if (selected === 1) {
    return (
      <div className="files-preview-sheet files-preview-budget">
        <p className="files-preview-eyebrow">Sample spreadsheet</p>
        <h3>Weekly project budget</h3>
        <table aria-label="Sample project expenses">
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Expense</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map(([category, expense]) => (
              <tr key={category}>
                <td>{category}</td>
                <td>${expense}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>${expenses.reduce((sum, [, expense]) => sum + expense, 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }
  if (selected === 2) {
    return (
      <div className="files-preview-sheet files-preview-slide">
        <p className="files-preview-eyebrow">Sample presentation / 01</p>
        <h3>A better community garden</h3>
        <div className="files-slide-art" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p>Plan the space. Gather materials. Start planting.</p>
      </div>
    );
  }
  return (
    <div className="files-preview-sheet files-preview-document">
      <p className="files-preview-eyebrow">Sample document</p>
      <h3>Community garden</h3>
      <p>Project brief</p>
      <h4>Our goal</h4>
      <p>Create a welcoming garden with seasonal plants and a shared space to learn.</p>
      <h4>Next steps</h4>
      <ol>
        <li>Measure the available space.</li>
        <li>Choose plants and materials.</li>
        <li>Agree on a maintenance schedule.</li>
      </ol>
    </div>
  );
}

export function FilesShowcase() {
  const [selected, setSelected] = useState(0);
  const current = examples[selected];
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about public-files-showcase">
        <section className="about-intro" aria-labelledby="files-title">
          <p className="about-kicker">KovaGPT / Files</p>
          <h1 id="files-title">Work with files</h1>
          <p className="about-lead">
            Bring your documents, spreadsheets, and ideas into the conversation.
          </p>
          <div className="about-actions">
            <PublicAction to="/">Open KovaGPT</PublicAction>
            <PublicAction to="/files" secondary>
              Explore Files
            </PublicAction>
          </div>
          <div className="files-example" role="group" aria-label="Interactive file examples">
            <div className="files-example-options" role="group" aria-label="Example file types">
              {examples.map(({ label, icon: Icon }, index) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            <div className="files-example-body" aria-live="polite">
              <ExamplePreview selected={selected} />
              <div className="files-example-question">
                <p className="about-kicker">A question to try</p>
                <div className="files-example-filename">
                  <current.icon size={20} aria-hidden="true" />
                  <span>{current.filename}</span>
                </div>
                <h3>{current.prompt}</h3>
                <p>Attach a supported file in chat and ask about the information it contains.</p>
              </div>
            </div>
            <p className="files-example-caption">
              Illustrative sample content, not a live upload or an AI-generated answer.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="files-input-title">
          <div className="about-editorial-copy">
            <h2 id="files-input-title">Bring the right context.</h2>
            <p>
              Add a document, spreadsheet, or other supported attachment to your conversation. Ask
              about specific sections, compare information, or summarize the main points.
            </p>
            <p>Document text extraction supports files up to 10 MB.</p>
          </div>
          <div
            className="files-format-grid"
            role="group"
            aria-label="Examples of supported file formats"
          >
            {[
              ["PDF", "Documents"],
              ["DOCX", "Word files"],
              ["XLSX", "Spreadsheets"],
              ["PPTX", "Presentations"],
              ["CSV", "Tabular data"],
              ["TXT", "Plain text"],
            ].map(([extension, label]) => (
              <div key={extension}>
                <span className="files-format-name">{extension}</span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="about-principles" aria-labelledby="files-work-title">
          <h2 id="files-work-title">Keep your work together.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Organize with Projects</h3>
              <p>Keep related conversations, instructions, and supported files in one place.</p>
              <div className="about-actions">
                <PublicAction to="/projects" secondary>
                  Open Projects
                </PublicAction>
              </div>
            </article>
            <article>
              <h3>Find saved files</h3>
              <p>Browse your Library and revisit the supported originals and saved items.</p>
              <div className="about-actions">
                <PublicAction to="/library" secondary>
                  Open Library
                </PublicAction>
              </div>
            </article>
          </div>
        </section>
        <section className="files-plans" aria-labelledby="files-plans-title">
          <h2 id="files-plans-title">Choose your plan.</h2>
          <div className="files-plan-grid">
            {(["free", "plus", "pro"] as const).map((tier) => (
              <article key={tier}>
                <h3>{CAPABILITY_REGISTRY.plans[tier].name}</h3>
                <p>{PLAN_ALLOWANCE_COPY[tier].upload}</p>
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
        <section className="files-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing" aria-labelledby="files-ready">
          <h2 id="files-ready">Start with what you have.</h2>
          <p>Open a conversation, attach a supported file, and ask your first question.</p>
          <div className="about-actions">
            <PublicAction to="/">Open KovaGPT</PublicAction>
            <PublicAction to="/help/files" secondary>
              File upload guidance
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
