import { useState, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Note = Point & { text: string };

export function ImageAnnotation({ src, alt }: { src: string; alt: string }) {
  const [mode, setMode] = useState<"draw" | "comment">("draw");
  const [paths, setPaths] = useState<Point[][]>([]);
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
          Undo drawing
        </button>
      </div>
      <div className="relative mx-auto w-fit max-w-full">
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className="block max-h-[55dvh] max-w-full"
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
              setPaths((previous) => [...previous, [point]]);
            }
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const point = position(event);
            setPaths((previous) => {
              const last = previous.at(-1);
              if (!last || last.length >= 1024) return previous;
              return [...previous.slice(0, -1), [...last, point]];
            });
          }}
        >
          {paths.map((points, index) => (
            <polyline
              key={index}
              points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
              fill="none"
              stroke="var(--kova-message-accent, #3b82f6)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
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
