import { useId, useState, type ReactNode, type PointerEvent } from "react";

import {
  downloadEditedChatImage,
  type ImageEditPoint,
  type ImageEditStroke,
} from "@/lib/chat-image-actions";

type Point = ImageEditPoint;

function strokePath(points: Point[]) {
  const [first, ...rest] = points;
  return `M ${first.x} ${first.y} ${rest.map(({ x, y }) => `L ${x} ${y}`).join(" ")}${rest.length ? "" : ` l 0.001 0`}`;
}
type Note = Point & { text: string };

export function ImageAnnotation({ src, alt }: { src: string; alt: string }) {
  const [mode, setMode] = useState<"draw" | "erase" | "comment">("draw");
  const [paths, setPaths] = useState<ImageEditStroke[]>([]);
  const maskId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [anchor, setAnchor] = useState<Point | null>(null);
  const [text, setText] = useState("");

  function position(event: PointerEvent<SVGSVGElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100)),
    };
  }

  return (
    <section className="grid min-h-0 gap-3 overflow-auto" aria-label="Image annotation">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="kova-preview-action"
          aria-pressed={mode === "draw"}
          onClick={() => setMode("draw")}
        >
          Draw
        </button>
        <button
          type="button"
          className="kova-preview-action"
          aria-pressed={mode === "erase"}
          onClick={() => setMode("erase")}
        >
          Erase
        </button>
        <button
          type="button"
          className="kova-preview-action"
          aria-pressed={mode === "comment"}
          onClick={() => {
            setAnchor({ x: 50, y: 50 });
            setMode("comment");
          }}
        >
          Comment
        </button>
        <button
          type="button"
          className="kova-preview-action"
          disabled={!paths.length}
          onClick={() => setPaths((previous) => previous.slice(0, -1))}
        >
          Undo edit
        </button>
        <button
          type="button"
          className="kova-preview-action"
          disabled={!paths.length || saving}
          onClick={async (event) => {
            const button = event.currentTarget;
            const accent = getComputedStyle(button)
              .getPropertyValue("--kova-message-accent")
              .trim();
            setSaving(true);
            setError("");
            try {
              await downloadEditedChatImage(src, paths, accent, () => button.isConnected);
            } catch (cause) {
              if (button.isConnected)
                setError(cause instanceof Error ? cause.message : "Could not save image.");
            } finally {
              if (button.isConnected) setSaving(false);
            }
          }}
        >
          {saving ? "Saving…" : "Save edited PNG"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <div className="relative mx-auto w-fit max-w-full">
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className="block max-h-[55dvh] max-w-full opacity-0"
        />
        <svg
          className="absolute inset-0 h-full w-full touch-none"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-label="Annotation canvas"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            const point = position(event);
            if (mode === "comment") setAnchor(point);
            else if (paths.length < 200) {
              event.currentTarget.setPointerCapture(event.pointerId);
              setPaths((previous) => [...previous, { mode, points: [point] }]);
            }
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const point = position(event);
            setPaths((previous) => {
              const last = previous.at(-1);
              if (!last || last.points.length >= 1024) return previous;
              return [...previous.slice(0, -1), { ...last, points: [...last.points, point] }];
            });
          }}
        >
          <defs>
            {paths.map(
              (stroke, index) =>
                stroke.mode === "erase" && (
                  <mask
                    key={index}
                    id={`${maskId}-${index}`}
                    maskUnits="userSpaceOnUse"
                    x="0"
                    y="0"
                    width="100"
                    height="100"
                  >
                    <rect width="100" height="100" fill="white" />
                    <path
                      d={strokePath(stroke.points)}
                      stroke="black"
                      strokeWidth="6"
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </mask>
                ),
            )}
          </defs>
          {paths.reduce<ReactNode>(
            (image, stroke, index) =>
              stroke.mode === "erase" ? (
                <g mask={`url(#${maskId}-${index})`}>{image}</g>
              ) : (
                <g>
                  {image}
                  <path
                    d={strokePath(stroke.points)}
                    fill="none"
                    stroke="var(--kova-message-accent, #3b82f6)"
                    strokeWidth="1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              ),
            <image href={src} width="100" height="100" preserveAspectRatio="none" />,
          )}
        </svg>
        {notes.map(({ x, y, text: title }, index) => (
          <span
            key={index}
            title={title}
            aria-hidden="true"
            className="pointer-events-none absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-content-center rounded-full bg-blue-700 text-xs text-white"
            style={{ left: `${x}%`, top: `${y}%` }}
          >
            {index + 1}
          </span>
        ))}
      </div>
      {mode === "comment" && anchor && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim() || notes.length >= 50) return;
            setNotes((previous) => [...previous, { ...anchor, text: text.trim() }]);
            setText("");
          }}
        >
          <input
            aria-label="Image comment"
            value={text}
            maxLength={500}
            placeholder="Add a comment"
            className="min-w-0 flex-1 rounded-lg border bg-background px-3"
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="submit"
            className="kova-preview-action"
            disabled={!text.trim() || notes.length >= 50}
          >
            Add comment
          </button>
        </form>
      )}
      {notes.length > 0 && (
        <ol className="list-decimal pl-6 text-sm">
          {notes.map((note, index) => (
            <li key={index} className="break-words">
              {note.text}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
