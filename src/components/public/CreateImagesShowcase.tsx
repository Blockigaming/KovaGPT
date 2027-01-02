import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import cinematic from "@/assets/image-presets/cyberpunk.jpg";
import character from "@/assets/image-presets/3d-render.jpg";
import watercolor from "@/assets/image-presets/watercolor.jpg";
import interior from "@/assets/image-presets/interior-design.jpg";
import comic from "@/assets/image-presets/comic-book.jpg";
import { IMAGE_SHAPES } from "@/lib/multimodal/image-size-policy.mjs";
import { CAPABILITY_REGISTRY, PLAN_ALLOWANCE_COPY } from "@/lib/capability-registry";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./create-images-showcase.css";

const styles = [
  {
    label: "Cinematic",
    image: cinematic,
    alt: "A rain-soaked city street illuminated by pink and blue neon lights.",
    prompt:
      "A cinematic futuristic city at night, with vibrant neon signs, rain-soaked streets, and reflections.",
  },
  {
    label: "3D illustration",
    image: character,
    alt: "A playful yellow toy character in turquoise overalls against a simple studio backdrop.",
    prompt:
      "A playful 3D character with rounded shapes, yellow and turquoise colors, and soft studio lighting.",
  },
  {
    label: "Watercolor",
    image: watercolor,
    alt: "A mountain landscape with evergreen trees and soft blue and golden watercolor washes.",
    prompt:
      "A watercolor mountain landscape with evergreen trees, soft blue shadows, and warm golden light.",
  },
  {
    label: "Interior design",
    image: interior,
    alt: "A warm sunlit room with large windows, natural wood, and comfortable seating.",
    prompt:
      "A sunlit living room with warm wood, large windows, natural textures, and comfortable seating.",
  },
  {
    label: "Comic book",
    image: comic,
    alt: "A dynamic illustrated rocket surrounded by colorful comic-book panels.",
    prompt:
      "A bold retro comic-book illustration of a rocket launching, with bright colors and dynamic ink lines.",
  },
] as const;

const questions = [
  {
    q: "How do I create an image?",
    a: "Choose Create Image in the composer. Describe what you want, review the available options, and submit your prompt.",
  },
  {
    q: "Can I choose a different size?",
    a: "The image tool offers supported aspect ratios. Custom sizes depend on the selected image model.",
  },
  {
    q: "Can I edit an existing image?",
    a: "You can use supported image-editing controls for an eligible image when the configured model supports edits.",
  },
  {
    q: "Do I need an account?",
    a: "Yes. Image generation requires sign-in, an available provider, and enough remaining image allowance on your plan.",
  },
] as const;

export function CreateImagesShowcase() {
  const [selected, setSelected] = useState(0);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const current = styles[selected];
  const copyRevision = useRef(0);

  async function copyPrompt() {
    const revision = ++copyRevision.current;
    try {
      await navigator.clipboard.writeText(current.prompt);
      if (revision === copyRevision.current) setCopyStatus("copied");
    } catch {
      if (revision === copyRevision.current) setCopyStatus("error");
    }
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about public-create-images">
        <section className="about-intro" aria-labelledby="create-images-title">
          <p className="about-kicker">KovaGPT / Images</p>
          <h1 id="create-images-title">Create images</h1>
          <p className="about-lead">Bring your imagination to life, one image at a time.</p>
          <div className="about-actions">
            <PublicAction to="/">Create in chat</PublicAction>
            <PublicAction to="/pricing" secondary>
              Compare plans
            </PublicAction>
          </div>
          <div className="create-images-gallery">
            <div className="create-images-grid" role="group" aria-label="Image style examples">
              {styles.map((style, index) => (
                <button
                  key={style.label}
                  type="button"
                  aria-label={style.label}
                  aria-pressed={selected === index}
                  onClick={() => {
                    copyRevision.current += 1;
                    setSelected(index);
                    setCopyStatus("idle");
                  }}
                >
                  <img
                    src={style.image}
                    alt={style.alt}
                    width={512}
                    height={704}
                    decoding="async"
                  />
                  <span>{style.label}</span>
                </button>
              ))}
            </div>
            <p className="create-images-caption">
              Explore visual styles with illustrative image examples.
            </p>
          </div>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="image-prompt-title">
          <div className="about-editorial-copy">
            <h2 id="image-prompt-title">Start with an idea.</h2>
            <p>
              From cinematic scenes to playful illustrations, describe the image you have in mind.
              Select an example above to explore a different style and its suggested prompt.
            </p>
            <p>Change the details, experiment with the mood, and make the idea your own.</p>
          </div>
          <div className="create-images-prompt" aria-live="polite">
            <p className="about-kicker">Example prompt</p>
            <h3>{current.label}</h3>
            <p className="create-images-prompt-text">{current.prompt}</p>
            <button
              className="public-action is-secondary"
              type="button"
              onClick={() => void copyPrompt()}
            >
              {copyStatus === "copied" ? <Check size={16} /> : <Copy size={16} />}
              {copyStatus === "copied" ? "Copied" : "Copy prompt"}
            </button>
            {copyStatus === "error" && (
              <p role="alert">Could not copy automatically. Select the prompt text to copy it.</p>
            )}
          </div>
        </section>
        <section className="about-editorial about-structure" aria-labelledby="image-shapes-title">
          <div
            className="create-images-shapes"
            role="group"
            aria-label="Supported workspace aspect ratios"
          >
            {IMAGE_SHAPES.map((shape) => {
              const [width, height] = shape.id.split(":").map(Number);
              const scale = 68 / Math.max(width, height);
              return (
                <div key={shape.id} className="create-images-shape">
                  <span
                    style={{ width: width * scale, height: height * scale }}
                    aria-hidden="true"
                  />
                  <span>{shape.label}</span>
                  <small>{shape.id}</small>
                </div>
              );
            })}
          </div>
          <div className="about-editorial-copy">
            <h2 id="image-shapes-title">Make it fit your vision.</h2>
            <p>
              Create a square illustration, a wide composition, or a vertical image. Choose a
              supported aspect ratio for your selected image model.
            </p>
            <p>Review the finished image and refine your description whenever you need a change.</p>
          </div>
        </section>
        <section className="about-principles" aria-labelledby="image-workflow-title">
          <h2 id="image-workflow-title">Create. Refine. Keep.</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Make changes</h3>
              <p>
                Start from a supported existing image or refine your description. Editing depends on
                the image model and available allowance.
              </p>
              <div className="about-actions">
                <PublicAction to="/" secondary>
                  Open chat
                </PublicAction>
              </div>
            </article>
            <article>
              <h3>Find your work</h3>
              <p>Save supported results to your Library and revisit images from your account.</p>
              <div className="about-actions">
                <PublicAction to="/library" secondary>
                  Open Library
                </PublicAction>
              </div>
            </article>
          </div>
        </section>
        <section className="create-images-plans" aria-labelledby="image-plans-title">
          <h2 id="image-plans-title">Choose your plan.</h2>
          <div className="create-images-plan-grid">
            {(["free", "plus", "pro"] as const).map((tier) => (
              <article key={tier}>
                <h3>{CAPABILITY_REGISTRY.plans[tier].name}</h3>
                <p>{PLAN_ALLOWANCE_COPY[tier].image}</p>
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
        <section className="create-images-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing" aria-labelledby="image-ready">
          <h2 id="image-ready">What will you create?</h2>
          <p>Bring your next idea to chat and explore what you can make.</p>
          <div className="about-actions">
            <PublicAction to="/">Create in chat</PublicAction>
            <PublicAction to="/help/plans" secondary>
              Plan and usage guidance
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
