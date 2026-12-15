import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import watercolor from "@/assets/image-presets/watercolor.jpg";
import origami from "@/assets/image-presets/origami.jpg";
import interior from "@/assets/image-presets/interior-design.jpg";
import vintage from "@/assets/image-presets/vintage-poster.jpg";
import isometric from "@/assets/image-presets/isometric.jpg";
import lineDrawing from "@/assets/image-presets/line-drawing.jpg";
import { IMAGE_SHAPES } from "@/lib/multimodal/image-size-policy.mjs";
import { PublicShell } from "./PublicShell";
import { PublicAction } from "./PublicSections";
import { PublicFaq } from "./PublicFaq";
import "./about-page.css";
import "./create-images-showcase.css";

const styles = [
  {
    label: "Watercolor",
    image: watercolor,
    prompt: "A watercolor painting of a quiet mountain village, with soft colors and paper texture.",
  },
  {
    label: "Origami",
    image: origami,
    prompt: "An origami paper sculpture of a bird, with folded pastel paper and soft studio light.",
  },
  {
    label: "Interior design",
    image: interior,
    prompt: "A modern reading room with warm wood, natural light, and comfortable seating.",
  },
  {
    label: "Vintage poster",
    image: vintage,
    prompt: "A vintage travel poster of a seaside town, with bold shapes and a warm color palette.",
  },
  {
    label: "Isometric",
    image: isometric,
    prompt: "An isometric illustration of a miniature bookshop, with a detailed cutaway interior.",
  },
  {
    label: "Line drawing",
    image: lineDrawing,
    prompt: "A minimal continuous line drawing of a plant, using black ink on cream paper.",
  },
] as const;

const questions = [
  {
    q: "How do I create an image?",
    a: "Open Images or choose Create Image in the composer. Describe what you want, review the available options, and submit your prompt.",
  },
  {
    q: "Can I choose a different size?",
    a: "The Images workspace offers supported aspect ratios. Custom sizes depend on the selected image model.",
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
          <p className="about-lead">Turn an idea into something you can see.</p>
          <div className="about-actions">
            <PublicAction to="/images">Create an image</PublicAction>
            <PublicAction to="/pricing" secondary>
              Compare plans
            </PublicAction>
          </div>
        </section>
        <section className="create-images-gallery" aria-labelledby="image-styles-title">
          <h2 id="image-styles-title">Explore different styles.</h2>
          <p>Choose a style for an example of how to describe your next image.</p>
          <div className="create-images-grid" role="group" aria-label="Image style examples">
            {styles.map((style, index) => (
              <button
                key={style.label}
                type="button"
                aria-pressed={selected === index}
                onClick={() => {
                  copyRevision.current += 1;
                  setSelected(index);
                  setCopyStatus("idle");
                }}
              >
                <img src={style.image} alt="" width={512} height={704} decoding="async" />
                <span>{style.label}</span>
              </button>
            ))}
          </div>
          <p className="create-images-caption">
            Existing KovaGPT style previews, not live generation results.
          </p>
          <div className="create-images-prompt" aria-live="polite">
            <div>
              <h3>{current.label}</h3>
              <p>{current.prompt}</p>
            </div>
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
        <section className="about-editorial about-vision" aria-labelledby="image-shapes-title">
          <div className="about-editorial-copy">
            <h2 id="image-shapes-title">Make it fit your idea.</h2>
            <p>
              Describe the subject, style, framing, and details. Choose an aspect ratio supported by
              your selected image model.
            </p>
            <p>Review the finished image and refine the prompt when you want something different.</p>
          </div>
          <div className="create-images-shapes" aria-label="Supported workspace aspect ratios">
            {IMAGE_SHAPES.map((shape) => {
              const [width, height] = shape.id.split(":").map(Number);
              const scale = 60 / Math.max(width, height);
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
                <PublicAction to="/images" secondary>
                  Open Images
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
        <section className="create-images-faq">
          <PublicFaq items={questions} />
        </section>
        <section className="about-closing" aria-labelledby="image-ready">
          <h2 id="image-ready">What will you create?</h2>
          <p>Image generation is available when your account has an eligible image allowance.</p>
          <div className="about-actions">
            <PublicAction to="/images">Create an image</PublicAction>
            <PublicAction to="/help/plans" secondary>
              Plan and usage guidance
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
