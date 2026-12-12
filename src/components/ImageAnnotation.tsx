import { useEffect, useId, useState, type ReactNode, type PointerEvent } from "react";

import {
  chatImageFile,
  cutOutChatImage,
  type ChatImageAttachmentHandler,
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

export function ImageAnnotation({
  src,
  alt,
  prepareComment,
  onCommentAdded,
}: {
  src: string;
  alt: string;
  prepareComment?: () => { attach: ChatImageAttachmentHandler; appendText: (text: string) => void };
  onCommentAdded?: () => void;
}) {
  const [mode, setMode] = useState<"draw" | "erase" | "comment">("draw");
  const [paths, setPaths] = useState<ImageEditStroke[]>([]);
  const [undone, setUndone] = useState<ImageEditStroke[]>([]);
  const [brush, setBrush] = useState({ draw: 1, erase: 6 });
  const [color, setColor] = useState("");
  const [ratio, setRatio] = useState("");
  const maskId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [tolerance, setTolerance] = useState(42);
  const [removing, setRemoving] = useState(false);
  const [addingComments, setAddingComments] = useState(false);
  const [cutout, setCutout] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(
    () => () => {
      if (cutout) URL.revokeObjectURL(cutout.url);
    },
    [cutout],
  );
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
          disabled={removing || saving}
          onClick={async (event) => {
            const button = event.currentTarget;
            setRemoving(true);
            setError("");
            try {
              const blob = await cutOutChatImage(src, tolerance, () => button.isConnected);
              if (button.isConnected) setCutout({ blob, url: URL.createObjectURL(blob) });
            } catch (cause) {
              if (button.isConnected)
                setError(
                  cause instanceof Error ? cause.message : "Could not remove the background.",
                );
            } finally {
              if (button.isConnected) setRemoving(false);
            }
          }}
        >
          {removing ? "Removing…" : "Remove background"}
        </button>
        {cutout && (
          <button
            type="button"
            className="kova-preview-action"
            disabled={removing || saving}
            onClick={() => setCutout(null)}
          >
            Restore background
          </button>
        )}
        <button
          type="button"
          className="kova-preview-action"
          disabled={!paths.length || saving}
          onClick={() => {
            const last = paths.at(-1);
            if (!last) return;
            setUndone([...undone, last]);
            setPaths(paths.slice(0, -1));
          }}
        >
          Undo edit
        </button>
        <button
          type="button"
          className="kova-preview-action"
          disabled={!undone.length || saving}
          onClick={() => {
            const last = undone.at(-1);
            if (!last) return;
            setPaths([...paths, last]);
            setUndone(undone.slice(0, -1));
          }}
        >
          Redo edit
        </button>
        <button
          type="button"
          className="kova-preview-action"
          disabled={(!paths.length && !cutout && !ratio) || saving || removing}
          onClick={async (event) => {
            const button = event.currentTarget;
            setSaving(true);
            setError("");
            try {
              await downloadEditedChatImage(
                cutout?.blob ?? src,
                paths,
                () => button.isConnected,
                Number(ratio) || undefined,
              );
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
      <div className="flex flex-wrap items-center gap-4 text-sm">
        {mode !== "comment" && (
          <label className="flex items-center gap-2">
            Brush size
            <input
              type="range"
              min={0.5}
              max={20}
              step={0.5}
              value={brush[mode]}
              onChange={(event) =>
                setBrush({ ...brush, [mode]: event.currentTarget.valueAsNumber })
              }
            />
          </label>
        )}
        {mode === "draw" && (
          <label className="flex items-center gap-2">
            Ink
            <input
              type="color"
              value={color || "#3b82f6"}
              onChange={(event) => setColor(event.currentTarget.value)}
            />
          </label>
        )}
        <label className="flex items-center gap-2">
          Export size
          <select
            className="kova-preview-action"
            value={ratio}
            onChange={(event) => setRatio(event.currentTarget.value)}
          >
            <option value="">Original</option>
            <option value="1">Square (1:1)</option>
            <option value="0.75">Portrait (3:4)</option>
            <option value="0.5625">Story (9:16)</option>
            <option value={4 / 3}>Landscape (4:3)</option>
            <option value={16 / 9}>Widescreen (16:9)</option>
          </select>
        </label>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Background tolerance
        <input
          type="range"
          min={10}
          max={110}
          step={1}
          value={tolerance}
          onChange={(event) => setTolerance(event.currentTarget.valueAsNumber)}
          className="accent-[var(--kova-message-accent,#3b82f6)]"
        />
        <output>{tolerance}</output>
      </label>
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
            if (!event.isPrimary || event.button !== 0 || saving) return;
            const point = position(event);
            if (mode === "comment") setAnchor(point);
            else if (paths.length < 200) {
              event.currentTarget.setPointerCapture(event.pointerId);
              const accent = getComputedStyle(event.currentTarget)
                .getPropertyValue("--kova-message-accent")
                .trim();
              setUndone([]);
              setPaths((previous) => [
                ...previous,
                { mode, points: [point], width: brush[mode], color: color || accent || "#3b82f6" },
              ]);
            }
          }}
          onPointerMove={(event) => {
            if (saving || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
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
                    {stroke.points.every(
                      ({ x, y }) => x === stroke.points[0].x && y === stroke.points[0].y,
                    ) ? (
                      <circle
                        cx={stroke.points[0].x}
                        cy={stroke.points[0].y}
                        r={stroke.width / 2}
                        fill="black"
                      />
                    ) : (
                      <path
                        d={strokePath(stroke.points)}
                        stroke="black"
                        strokeWidth={stroke.width}
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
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
                  {stroke.points.every(
                    ({ x, y }) => x === stroke.points[0].x && y === stroke.points[0].y,
                  ) ? (
                    <circle
                      cx={stroke.points[0].x}
                      cy={stroke.points[0].y}
                      r={stroke.width / 2}
                      fill={stroke.color}
                    />
                  ) : (
                    <path
                      d={strokePath(stroke.points)}
                      fill="none"
                      stroke={stroke.color}
                      strokeWidth={stroke.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              ),
            <image href={cutout?.url ?? src} width="100" height="100" preserveAspectRatio="none" />,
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
      {notes.length > 0 && prepareComment && (
        <button
          type="button"
          className="kova-preview-action justify-self-start"
          disabled={addingComments}
          onClick={async (event) => {
            const button = event.currentTarget;
            const allowed = () => button.isConnected;
            setAddingComments(true);
            setError("");
            try {
              const composer = prepareComment();
              const file = await chatImageFile(src, allowed);
              await composer.attach(file, allowed);
              if (allowed()) {
                composer.appendText(
                  [
                    "Comments on the attached image (positions measured from the upper left):",
                    ...notes.map(
                      ({ x, y, text }, index) =>
                        `${index + 1}. At ${Math.round(x)}% across, ${Math.round(y)}% down: ${text}`,
                    ),
                  ].join("\n"),
                );
                onCommentAdded?.();
              }
            } catch (cause) {
              if (allowed())
                setError(cause instanceof Error ? cause.message : "Could not add image comments.");
            } finally {
              if (allowed()) setAddingComments(false);
            }
          }}
        >
          {addingComments ? "Adding comments…" : "Add image and comments to message"}
        </button>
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
