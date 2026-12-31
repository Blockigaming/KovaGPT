import { useContext, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  ImageOff,
  Image as Images,
  MessageCircle,
  Pencil,
  Maximize2 as Scan,
  X,
  ArrowUp,
  Plus,
  Bookmark,
  Share2,
  Copy,
  EyeOff,
} from "lucide-react";
import { toast } from "sonner";
import { AttachmentViewerServices } from "./attachment-viewer-services";
import {
  readChatImage,
  downloadChatImage,
  shareChatImage,
  copyChatImage,
} from "@/lib/chat-image-actions";
import { safeImageUrl } from "@/lib/safe-image-url";
import "@/styles/reference-attachment-viewer.css";
import { useMobileImageGestures } from "@/hooks/use-mobile-image-gestures";

export type ViewerImage = { src: string; name: string; uploadId?: string };
type Point = { x: number; y: number };
type Stroke = { mode: "markup" | "erase"; points: Point[] };
type Mode = "markup" | "erase" | "comment" | null;

async function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read image."));
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(blob);
  });
}

async function actionSource(src: string, allowed: () => boolean): Promise<string> {
  if (!allowed()) throw new DOMException("Cancelled", "AbortError");
  if (!src.startsWith("blob:")) return src;
  const url = new URL(src);
  if (url.origin !== window.location.origin) throw new Error("Image unavailable.");
  const response = await fetch(src);
  const blob = await response.blob();
  if (!allowed()) throw new DOMException("Cancelled", "AbortError");
  if (
    !response.ok ||
    blob.size > 8 * 1024 * 1024 ||
    !/^image\/(png|jpeg|webp|gif)$/.test(blob.type)
  )
    throw new Error("Image unavailable.");
  return dataUrl(blob);
}

export function ReferenceImageViewer({
  images,
  initial,
  initialIndex,
  onClose,
  temporary = false,
  onRemove,
  onAdd,
  onHide,
  onCanvas,
}: {
  images: ViewerImage[];
  initial: string;
  initialIndex?: number;
  onClose: () => void;
  temporary?: boolean;
  onRemove?: (src: string) => void;
  onAdd?: (src: string) => void;
  onHide?: () => void;
  onCanvas?: () => void;
}) {
  const { owner, saveImage, requestImage } = useContext(AttachmentViewerServices);
  const [selectedIndex, setSelectedIndex] = useState(() =>
    initialIndex !== undefined && images[initialIndex]?.src === initial
      ? initialIndex
      : Math.max(
          0,
          images.findIndex((item) => item.src === initial),
        ),
  );
  const [result, setResult] = useState<ViewerImage | null>(null);
  const index = Math.min(selectedIndex, Math.max(0, images.length - 1));
  const image = result ?? images[index] ?? images[0];
  const [zoom, setZoom] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [comment, setComment] = useState<Point | null>(null);
  const [prompt, setPrompt] = useState("");
  const [removeBackground, setRemoveBackground] = useState(false);
  const [ratio, setRatio] = useState<"1:1" | "3:2" | "2:3">("1:1");
  const [resizeOpen, setResizeOpen] = useState(false);
  const [ratioChosen, setRatioChosen] = useState(false);
  const maskKey = useRef<{ url: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = promptRef.current;
    if (!input) return;
    const fit = () => {
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    };
    fit();
    let width = input.clientWidth;
    const resize = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      fit();
    });
    resize.observe(input);
    return () => resize.disconnect();
  }, [prompt, image?.src]);
  const controller = useRef<AbortController | null>(null);
  const drawing = useRef(false);
  const sourceId = useRef<{ src: string; id: string } | null>(null);
  const sourceKeys = useRef(new Map<string, string>());
  const live = useRef({ owner, src: image?.src, temporary });
  live.current = { owner, src: image?.src, temporary };
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    controller.current?.abort();
    sourceId.current = null;
    sourceKeys.current.clear();
    maskKey.current = null;
    setBusy(false);
  }, [owner, temporary]);
  const gestures = useMobileImageGestures(zoom ?? 100, (value) =>
    setZoom(value > 100 ? value : null),
  );
  if (!image) return null;
  const canEdit = Boolean(owner && !temporary);
  const reset = () => {
    setZoom(null);
    setMode(null);
    setStrokes([]);
    setComment(null);
    setPrompt("");
    setRemoveBackground(false);
    setResizeOpen(false);
    setRatioChosen(false);
    setSaved(false);
    setError("");
  };
  const select = (next: number) => {
    if (busy || !images[next]) return;
    setResult(null);
    setSelectedIndex(next);
    reset();
  };
  const navigate = (step: number) => select(index + step);
  const point = (event: PointerEvent<SVGSVGElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  };
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (!mode || busy) return;
    const p = point(event);
    if (mode === "comment") {
      setComment(p);
      promptRef.current?.focus();
      return;
    }
    if (strokes.length >= 50) {
      setError("Clear your selection before marking more areas.");
      return;
    }
    drawing.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    setStrokes((previous) => [...previous, { mode, points: [p] }]);
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return;
    const p = point(event);
    setStrokes((previous) => {
      const last = previous.at(-1);
      return last && last.points.length < 500
        ? [...previous.slice(0, -1), { ...last, points: [...last.points, p] }]
        : previous;
    });
  };
  const run = async (fn: (signal: AbortSignal, allowed: () => boolean) => Promise<void>) => {
    if (busy) return;
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    const src = image.src;
    const allowed = () =>
      !next.signal.aborted &&
      live.current.owner === owner &&
      live.current.src === src &&
      live.current.temporary === temporary;
    setError("");
    setBusy(true);
    try {
      await fn(next.signal, allowed);
    } catch (e) {
      if (allowed())
        setError(e instanceof Error ? e.message : "Could not complete the image action.");
    } finally {
      if (controller.current === next) {
        setBusy(false);
        controller.current = null;
      }
    }
  };
  const storeSource = async (target: ViewerImage, allowed: () => boolean) => {
    if (!owner || temporary)
      throw new Error("Image editing saves its source to Library. Leave temporary chat to use it.");
    if (sourceId.current?.src === target.src) return sourceId.current.id;

    const bytes = await readChatImage(await actionSource(target.src, allowed), allowed);
    const url = await dataUrl(bytes);
    if (!allowed()) throw new DOMException("Cancelled", "AbortError");
    const idempotencyKey =
      target.uploadId ?? sourceKeys.current.get(target.src) ?? crypto.randomUUID();
    sourceKeys.current.set(target.src, idempotencyKey);
    const row = await saveImage({
      data: {
        expectedOwnerId: owner,
        imageUrl: url,
        title: target.name.slice(0, 200) || "Image",
        source: "upload",
        idempotencyKey,
      },
    });
    if (!allowed()) throw new DOMException("Cancelled", "AbortError");
    sourceId.current = { src: target.src, id: row.id };
    return row.id;
  };
  const submit = () => {
    if (
      !canEdit ||
      (!prompt.trim() && !removeBackground && !strokes.some((s) => s.mode === "erase"))
    )
      return;
    void run(async (signal, allowed) => {
      const instructions = [
        prompt.trim(),
        removeBackground ? "Remove the background; preserve the foreground with transparency." : "",
        strokes.some((s) => s.mode === "erase")
          ? "Erase the selected objects and fill those areas naturally."
          : "",
        comment
          ? "The comment refers to the point at " +
            Math.round(comment.x * 100) +
            "% across and " +
            Math.round(comment.y * 100) +
            "% down."
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      const options = await requestImage(owner!, "/api/generate-image", signal);
      if (!options.response.ok || options.body.editingEnabled !== true)
        throw new Error(
          typeof options.body.error === "string"
            ? options.body.error
            : "Image editing is currently unavailable.",
        );
      if (!allowed()) throw new DOMException("Cancelled", "AbortError");
      const parentImageId = await storeSource(image, allowed);
      let maskAssetId: string | undefined;
      if (strokes.length) {
        const img = imageRef.current;
        if (!img?.naturalWidth || img.naturalWidth * img.naturalHeight > 16_000_000)
          throw new Error("This image is too large for a marked region.");
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Unable to create the edit mask.");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = "destination-out";
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.min(canvas.width, canvas.height) * 0.06;
        for (const stroke of strokes) {
          const first = stroke.points[0];
          if (!first) continue;
          ctx.beginPath();
          ctx.moveTo(first.x * canvas.width, first.y * canvas.height);
          for (const p of stroke.points) ctx.lineTo(p.x * canvas.width, p.y * canvas.height);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(
            first.x * canvas.width,
            first.y * canvas.height,
            ctx.lineWidth / 2,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        if (!allowed()) throw new DOMException("Cancelled", "AbortError");
        const maskUrl = canvas.toDataURL("image/png");
        if (maskKey.current?.url !== maskUrl)
          maskKey.current = { url: maskUrl, id: crypto.randomUUID() };
        const mask = await saveImage({
          data: {
            expectedOwnerId: owner!,
            imageUrl: maskUrl,
            title: "Image edit selection",
            source: "upload",
            idempotencyKey: maskKey.current.id,
          },
        });
        maskAssetId = mask.id;
      }
      if (!allowed()) throw new DOMException("Cancelled", "AbortError");
      const { response, body } = await requestImage(owner!, "/api/generate-image", signal, {
        operation: "edit",
        parentImageId,
        prompt: instructions.slice(0, 2000),
        aspectRatio: ratioChosen
          ? ratio
          : imageRef.current && imageRef.current.naturalWidth > imageRef.current.naturalHeight * 1.2
            ? "3:2"
            : imageRef.current &&
                imageRef.current.naturalHeight > imageRef.current.naturalWidth * 1.2
              ? "2:3"
              : "1:1",
        ...(maskAssetId ? { maskAssetId } : {}),
        ...(removeBackground ? { transparentBackground: true } : {}),
      });
      if (!response.ok)
        throw new Error(typeof body.error === "string" ? body.error : "Image edit failed.");
      const src = safeImageUrl(body.imageUrl);
      if (!src) throw new Error("The image service returned an invalid image.");
      if (allowed()) {
        setResult({ src, name: "Edited image.png" });
        reset();
      }
    });
  };
  return (
    <section
      className="kova-reference-image-viewer"
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLElement &&
          /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)
        )
          return;
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          navigate(-1);
        }
        if (event.key === "ArrowRight") {
          event.preventDefault();
          navigate(1);
        }
      }}
    >
      <header className="kova-reference-viewer-bar">
        <details className="kova-reference-viewer-menu">
          <summary aria-label="Image menu">
            <Images />
            <span>Image</span>
            <ChevronDown />
          </summary>
          <div className="kova-reference-dropdown">
            {images.map((entry, i) => (
              <button
                key={entry.src + ":" + i}
                disabled={busy}
                aria-current={!result && i === index ? "true" : undefined}
                onClick={(event) => {
                  select(i);
                  event.currentTarget.closest("details")?.removeAttribute("open");
                }}
              >
                <Images />
                {entry.name}
              </button>
            ))}
            <button
              disabled={busy}
              onClick={() =>
                void run(async (_, allowed) => {
                  const outcome = await shareChatImage(
                    image.src.startsWith("blob:")
                      ? await actionSource(image.src, allowed)
                      : image.src,
                    allowed,
                  );
                  if (outcome === "copied" && allowed()) toast.success("Image copied for sharing");
                })
              }
            >
              <Share2 />
              Share
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async (_, allowed) => {
                  await copyChatImage(
                    image.src.startsWith("blob:")
                      ? await actionSource(image.src, allowed)
                      : image.src,
                    allowed,
                  );
                  if (allowed()) toast.success("Image copied");
                })
              }
            >
              <Copy />
              Copy image
            </button>
            {onAdd && (
              <button disabled={busy} onClick={() => onAdd(image.src)}>
                <Plus />
                Add to chat
              </button>
            )}
            {onHide && image.src === initial && (
              <button disabled={busy} onClick={onHide}>
                <EyeOff />
                Hide
              </button>
            )}
            {onCanvas && (
              <button disabled={busy} onClick={onCanvas}>
                <Images />
                All images
              </button>
            )}
            {canEdit && (
              <button
                disabled={busy || saved}
                onClick={() =>
                  void run(async (_, allowed) => {
                    await storeSource(image, allowed);
                    if (allowed()) setSaved(true);
                  })
                }
              >
                <Bookmark />
                {saved ? "Saved to Library" : "Save to Library"}
              </button>
            )}
            {onRemove && !result && (
              <button disabled={busy} onClick={() => onRemove(image.src)}>
                <X />
                Remove attachment
              </button>
            )}
          </div>
        </details>
        <div className="kova-reference-viewer-actions">
          <label className="kova-reference-fit">
            <select
              aria-label="Image zoom"
              value={zoom ?? "fit"}
              onChange={(event) =>
                setZoom(event.target.value === "fit" ? null : Number(event.target.value))
              }
            >
              <option value="fit">Fit</option>
              {[25, 50, 75, 100, 150, 200].map((value) => (
                <option key={value} value={value}>
                  {value}%
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <button
            aria-label="Download image"
            disabled={busy}
            onClick={() =>
              void run(async (_, allowed) =>
                downloadChatImage(await actionSource(image.src, allowed), allowed),
              )
            }
          >
            <Download />
          </button>
          <button aria-label="Close image preview" onClick={onClose}>
            <X />
          </button>
        </div>
      </header>
      <div
        className="kova-reference-image-stage"
        data-multiple={images.length > 1 || undefined}
        data-drawing={!!mode || undefined}
        data-zoomed={zoom !== null || undefined}
      >
        {images.length > 1 && (
          <button
            className="kova-reference-image-prev"
            aria-label="Previous image"
            disabled={busy || index === 0}
            onClick={() => navigate(-1)}
          >
            <ChevronLeft />
          </button>
        )}
        <div
          className="kova-reference-image-scroll"
          role="region"
          aria-label="Image preview"
          tabIndex={zoom !== null ? 0 : undefined}
          {...(!mode ? gestures : {})}
        >
          <div
            className="kova-reference-image-frame"
            style={zoom === null ? undefined : { width: `${zoom}%`, maxWidth: "none" }}
          >
            <img
              ref={imageRef}
              src={image.src}
              alt={image.name}
              referrerPolicy="no-referrer"
              onError={() => setError("This image could not be loaded.")}
              draggable={false}
            />
            {(mode || strokes.length > 0 || comment) && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                data-active={!!mode || undefined}
                className="kova-reference-image-markup"
                onPointerDown={start}
                onPointerMove={move}
                onPointerUp={() => {
                  drawing.current = false;
                }}
                onPointerCancel={() => {
                  drawing.current = false;
                }}
                aria-label="Image edit selection"
                role="img"
              >
                {strokes.map((stroke, i) => (
                  <polyline
                    key={i}
                    points={stroke.points.map((p) => `${p.x * 1000},${p.y * 1000}`).join(" ")}
                    stroke={stroke.mode === "erase" ? "#ffffff" : "#0ea5e9"}
                    strokeWidth="30"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    opacity=".65"
                  />
                ))}
                {comment && (
                  <circle
                    cx={comment.x * 1000}
                    cy={comment.y * 1000}
                    r="18"
                    fill="#0ea5e9"
                    stroke="white"
                    strokeWidth="3"
                  />
                )}
              </svg>
            )}
          </div>
        </div>
        {images.length > 1 && (
          <>
            <span className="kova-reference-image-count" aria-live="polite">
              {index + 1} / {images.length}
            </span>
            <button
              className="kova-reference-image-next"
              aria-label="Next image"
              disabled={busy || index === images.length - 1}
              onClick={() => navigate(1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {error && (
        <p className="kova-reference-image-status" role="alert">
          {error}
        </p>
      )}
      {!canEdit && (
        <p className="kova-reference-image-status">
          {temporary
            ? "Image edits require saving the source in Library and are unavailable in temporary chat."
            : "Sign in to edit images."}
        </p>
      )}
      <footer className="kova-reference-photo-tools">
        {canEdit && (prompt.trim() || mode || removeBackground || resizeOpen) && (
          <p className="kova-reference-image-status">
            Submitting an edit saves its source to Library and uses your image allowance.
          </p>
        )}
        {resizeOpen && (
          <div className="kova-reference-resize">
            <label>
              Output shape{" "}
              <select
                aria-label="Output shape"
                value={ratio}
                onChange={(event) => {
                  setRatio(event.target.value as typeof ratio);
                  setRatioChosen(true);
                  if (!prompt.trim())
                    setPrompt(
                      "Resize the image to this aspect ratio without cropping the main subject.",
                    );
                }}
              >
                <option value="1:1">Square</option>
                <option value="3:2">Landscape</option>
                <option value="2:3">Portrait</option>
              </select>
            </label>
            <button onClick={() => setResizeOpen(false)}>Done</button>
          </div>
        )}
        <div className="kova-reference-edit-toolbar">
          <button
            disabled={!canEdit || busy}
            aria-pressed={mode === "markup"}
            onClick={() => setMode(mode === "markup" ? null : "markup")}
          >
            <Pencil />
            <span>Markup</span>
          </button>
          <button
            disabled={!canEdit || busy}
            aria-pressed={mode === "comment"}
            onClick={() => {
              setMode(mode === "comment" ? null : "comment");
              promptRef.current?.focus();
            }}
          >
            <MessageCircle />
            <span>Comment</span>
          </button>
          <button
            disabled={!canEdit || busy}
            aria-pressed={removeBackground}
            onClick={() => setRemoveBackground(!removeBackground)}
          >
            <ImageOff />
            <span>Remove BG</span>
          </button>
          <button
            disabled={!canEdit || busy}
            aria-pressed={mode === "erase"}
            onClick={() => setMode(mode === "erase" ? null : "erase")}
          >
            <Eraser />
            <span>Erase</span>
          </button>
          <button
            disabled={!canEdit || busy}
            aria-expanded={resizeOpen}
            onClick={() => setResizeOpen(!resizeOpen)}
          >
            <Scan />
            <span>Resize</span>
          </button>
        </div>
        {(strokes.length > 0 || comment) && (
          <button
            className="kova-reference-clear-selection"
            onClick={() => {
              setStrokes([]);
              setComment(null);
            }}
            disabled={busy}
          >
            Clear selection
          </button>
        )}
        <form
          className="kova-reference-edit-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <button
            type="button"
            disabled={!canEdit || busy}
            aria-label="Add edit instruction"
            onClick={() => promptRef.current?.focus()}
          >
            <Plus />
          </button>
          <textarea
            ref={promptRef}
            rows={1}
            value={prompt}
            maxLength={1800}
            disabled={!canEdit || busy}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder={mode === "comment" ? "Describe the selected point" : "Describe edits"}
            aria-label="Describe edits"
          />
          <button
            className="kova-reference-edit-send"
            type="submit"
            aria-label="Create edited image"
            disabled={
              !canEdit ||
              busy ||
              (!prompt.trim() && !removeBackground && !strokes.some((s) => s.mode === "erase"))
            }
          >
            <ArrowUp />
          </button>
        </form>
        {busy && (
          <span className="kova-reference-image-status" role="status">
            Working…
          </span>
        )}
      </footer>
    </section>
  );
}
