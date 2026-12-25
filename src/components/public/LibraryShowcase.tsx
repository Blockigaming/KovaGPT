import { useState } from "react";
import { FileText, Image, MessageSquare, Grid2X2, List } from "lucide-react";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./library-showcase.css";

const filters = ["All", "Chats", "Images", "Files", "Text"] as const;
type Filter = (typeof filters)[number];

const samples = [
  { name: "Weekend plans", kind: "Chats", description: "Conversation", icon: MessageSquare },
  { name: "Garden inspiration", kind: "Images", description: "Image", icon: Image },
  { name: "Project brief.pdf", kind: "Files", description: "File", icon: FileText },
  { name: "Notes for the garden", kind: "Text", description: "Text", icon: FileText },
  { name: "Study practice", kind: "Chats", description: "Conversation", icon: MessageSquare },
  { name: "City at dusk", kind: "Images", description: "Image", icon: Image },
  { name: "Weekly budget.xlsx", kind: "Files", description: "File", icon: FileText },
  { name: "Reading notes", kind: "Text", description: "Text", icon: FileText },
  { name: "Trip itinerary", kind: "Chats", description: "Conversation", icon: MessageSquare },
  { name: "Botanical sketch", kind: "Images", description: "Image", icon: Image },
  { name: "Writing feedback", kind: "Chats", description: "Conversation", icon: MessageSquare },
  { name: "Meal ideas", kind: "Chats", description: "Conversation", icon: MessageSquare },
  { name: "Coastal landscape", kind: "Images", description: "Image", icon: Image },
  { name: "Interior concept", kind: "Images", description: "Image", icon: Image },
  { name: "Project overview.pptx", kind: "Files", description: "File", icon: FileText },
  { name: "Meeting notes.docx", kind: "Files", description: "File", icon: FileText },
  { name: "Plant list.csv", kind: "Files", description: "File", icon: FileText },
  { name: "Article outline", kind: "Text", description: "Text", icon: FileText },
  { name: "Brainstorm ideas", kind: "Text", description: "Text", icon: FileText },
  { name: "Weekly checklist", kind: "Text", description: "Text", icon: FileText },
] as const;

const questions = [
  {
    q: "What can I find in Library?",
    a: "Library brings together supported saved chats, images, files, and text for your account.",
  },
  {
    q: "Will archived chats appear here?",
    a: "Archived chats do not appear in this Library view.",
  },
  {
    q: "Do I need an account?",
    a: "Sign in to access the items saved to your account.",
  },
] as const;

export function LibraryShowcase() {
  const [filter, setFilter] = useState<Filter>("All");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const visible =
    filter === "All" ? samples.slice(0, 5) : samples.filter((item) => item.kind === filter);
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about library-showcase">
        <section className="about-intro" aria-labelledby="library-title">
          <p className="about-kicker">KovaGPT / Library</p>
          <h1 id="library-title">Your work, ready when you are.</h1>
          <p className="about-lead">
            Find the conversations, images, files, and text you want to return to.
          </p>
          <div className="about-actions">
            <PublicAction to="/library">Open Library</PublicAction>
            <PublicAction to="/features/files" secondary>
              Explore files
            </PublicAction>
          </div>
          <div className="library-sample" role="group" aria-label="Illustrative Library example">
            <div className="library-sample-head">
              <div>
                <h2>Library</h2>
                <p>Archived chats won’t appear here.</p>
              </div>
              <div className="library-layout" role="group" aria-label="Example layout">
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={layout === "grid"}
                  onClick={() => setLayout("grid")}
                >
                  <Grid2X2 size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={layout === "list"}
                  onClick={() => setLayout("list")}
                >
                  <List size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="library-filters" role="group" aria-label="Example categories">
              {filters.map((label) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={filter === label}
                  onClick={() => setFilter(label)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className={`library-items is-${layout}`} aria-live="polite">
              {visible.map(({ name, description, icon: Icon }) => (
                <article key={name}>
                  <Icon size={22} aria-hidden="true" />
                  <div>
                    <h3>{name}</h3>
                    <p>{description}</p>
                  </div>
                </article>
              ))}
            </div>
            <p className="library-note">
              Illustrative examples. These are not items in your account.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision">
          <div className="about-editorial-copy">
            <h2>Pick up where you left off.</h2>
            <p>Return to saved work, switch between categories, and find the material you need.</p>
          </div>
          <div className="about-editorial-copy">
            <h2>Make space for what’s next.</h2>
            <p>
              Keep related material close as your ideas grow, then continue working in a
              conversation or project.
            </p>
          </div>
        </section>
        <section className="about-principles">
          <h2>Work across KovaGPT.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Work with files</h3>
              <p>Bring supported files into a conversation.</p>
              <PublicAction to="/features/files" secondary>
                Explore files
              </PublicAction>
            </article>
            <article>
              <h3>Organize in Projects</h3>
              <p>Keep conversations, source material, and instructions together.</p>
              <PublicAction to="/features/projects" secondary>
                Explore Projects
              </PublicAction>
            </article>
          </div>
        </section>
        <section className="library-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing">
          <h2>Find your work again.</h2>
          <p>Sign in to open your Library.</p>
          <div className="about-actions">
            <PublicAction to="/library">Open Library</PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
