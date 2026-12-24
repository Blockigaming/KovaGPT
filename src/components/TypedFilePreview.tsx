import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ChevronDown,
  Info,
  Star,
  History,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Loader2,
  Maximize2,
  PanelRightOpen,
  MoreHorizontal,
  Share2,
  Table2,
  X,
  Plus,
  Minus,
  Trash2,
  MessageCircle,
} from "lucide-react";
import { safeImageUrl } from "@/lib/safe-image-url";
import {
  filePreviewKind,
  filePreviewText,
  parseExtractedWorkbook,
  parseFilePreviewDrawing,
  parseFilePreviewTable,
  previewDelimiter,
  type PreviewDrawing,
  type PreviewSource,
  type PreviewTable,
} from "@/lib/file-preview.mjs";
import "@/styles/typed-file-preview.css";
import "@/styles/reference-attachment-viewer.css";
import { ReferenceImageViewer } from "./ReferenceImageViewer";
import { toast } from "sonner";
import { useUser } from "@/components/auth/ClerkSafe";
import { resolveLibraryPreviewGeneration } from "@/lib/library-file-preview-client";
import { libraryItemsRequest } from "@/lib/library-items-client";
import { libraryItemDetailPath } from "@/lib/library-detail";
import { principalScopedStorageKey, safeBrowserStorage } from "@/lib/principal-browser-storage.mjs";

export type FilePreviewSource = PreviewSource;
type PreviewAction = (signal: AbortSignal) => void | Promise<void>;
export type TypedFilePreviewProps = {
  source: FilePreviewSource;
  /** Owner + item + generation. A changed scope destroys all local viewer state. */
  scope: string;
  onDownload?: PreviewAction;
  onShare?: PreviewAction;
  onCopy?: PreviewAction;
  onClose?: () => void;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  compactDraft?: boolean;
  referenceLayout?: boolean;
  libraryReference?: { owner: string; id: string; generation?: string; unverified?: boolean };
  onRemoveDraftImage?: () => void;
  onAskDraftFile?: () => void;
};

function previewImageUrl(source: FilePreviewSource) {
  const safe = safeImageUrl(source.imageUrl);
  if (safe) return safe;
  // Object URLs are created locally by authenticated/local-file readers, not file markup.
  if (
    typeof window !== "undefined" &&
    /^image\/(?:png|jpe?g|webp|gif)$/i.test(source.mimeType ?? "")
  ) {
    try {
      const url = new URL(source.imageUrl ?? "");
      if (url.protocol === "blob:" && url.origin === window.location.origin) return url.href;
    } catch {
      /* Invalid URL has no image preview. */
    }
  }
  return null;
}

function DrawingPreview({
  drawing,
  label,
  thumbnail = false,
}: {
  drawing: PreviewDrawing;
  label: string;
  thumbnail?: boolean;
}) {
  return (
    <svg
      className="typed-file-drawing"
      style={{ background: drawing.background }}
      viewBox={drawing.viewBox.join(" ")}
      role={thumbnail ? undefined : "img"}
      aria-label={thumbnail ? undefined : label}
      aria-hidden={thumbnail || undefined}
      preserveAspectRatio="xMidYMid meet"
    >
      {drawing.elements.map((item, index) => {
        const shape =
          item.type === "rectangle" ? (
            <rect width={item.width} height={item.height} />
          ) : item.type === "ellipse" ? (
            <ellipse
              cx={item.width / 2}
              cy={item.height / 2}
              rx={item.width / 2}
              ry={item.height / 2}
            />
          ) : item.type === "diamond" ? (
            <polygon
              points={`${item.width / 2},0 ${item.width},${item.height / 2} ${item.width / 2},${item.height} 0,${item.height / 2}`}
            />
          ) : item.type === "text" ? (
            <text
              fill={item.stroke}
              stroke="none"
              fontFamily="system-ui, sans-serif"
              fontSize={item.fontSize}
            >
              {(item.text ?? "").split("\n").map((line, lineIndex) => (
                <tspan key={lineIndex} x={0} y={(item.fontSize ?? 20) * (1 + lineIndex * 1.25)}>
                  {line}
                </tspan>
              ))}
            </text>
          ) : (
            <>
              <polyline
                points={item.points?.map((point) => point.join(",")).join(" ")}
                fill="none"
              />
              {item.type === "arrow" &&
                item.points &&
                item.points.length > 1 &&
                (() => {
                  const last = item.points[item.points.length - 1],
                    before = item.points[item.points.length - 2];
                  const angle = Math.atan2(last[1] - before[1], last[0] - before[0]),
                    size = Math.max(8, item.strokeWidth * 3);
                  return (
                    <polyline
                      points={`${last[0] - size * Math.cos(angle - 0.45)},${last[1] - size * Math.sin(angle - 0.45)} ${last[0]},${last[1]} ${last[0] - size * Math.cos(angle + 0.45)},${last[1] - size * Math.sin(angle + 0.45)}`}
                      fill="none"
                    />
                  );
                })()}
            </>
          );
        return (
          <g
            key={index}
            transform={`translate(${item.x} ${item.y}) rotate(${(item.angle * 180) / Math.PI} ${item.width / 2} ${item.height / 2})`}
            stroke={item.stroke}
            fill={item.fill}
            strokeWidth={item.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={item.opacity}
          >
            {shape}
          </g>
        );
      })}
    </svg>
  );
}

function previewModel(source: FilePreviewSource) {
  const kind = filePreviewKind(source);
  const image = kind === "image" ? previewImageUrl(source) : null;
  const drawing =
    kind === "drawing" ? parseFilePreviewDrawing(source.drawing ?? source.text ?? "") : null;
  const tables: PreviewTable[] | null =
    kind === "table"
      ? (() => {
          const table = parseFilePreviewTable(source.text ?? "", previewDelimiter(source));
          return table ? [table] : null;
        })()
      : kind === "workbook"
        ? parseExtractedWorkbook(source.text ?? "")
        : null;
  return {
    kind,
    image,
    drawing,
    tables,
    text: typeof source.text === "string" ? filePreviewText(source.text) : null,
  };
}

function useFilePreviewModel(source: FilePreviewSource, thumbnail = false) {
  const { name, mimeType, imageUrl, drawing } = source;
  const kind = filePreviewKind(source);
  const text =
    thumbnail && (kind === "text" || kind === "table")
      ? source.text?.slice(0, 100_000)
      : source.text;
  return useMemo(
    () => previewModel({ name, mimeType, text, imageUrl, drawing }),
    [name, mimeType, text, imageUrl, drawing],
  );
}

/** Contents only: callers retain the existing docked/fullscreen Dialog and owner authorization. */
export function TypedFilePreview(props: TypedFilePreviewProps) {
  return <TypedFilePreviewContents key={props.scope} {...props} />;
}

function TypedFilePreviewContents({
  source,
  onDownload,
  onShare,
  onCopy,
  onClose,
  fullscreen,
  onToggleFullscreen,
  compactDraft = false,
  referenceLayout = false,
  libraryReference,
  onRemoveDraftImage,
  onAskDraftFile,
}: TypedFilePreviewProps) {
  const model = useFilePreviewModel(source);
  const { user } = useUser();
  const currentOwner = useRef(user?.id);
  currentOwner.current = user?.id;
  const [infoOpen, setInfoOpen] = useState(false);
  const [versions, setVersions] = useState<string[] | null>(null);
  const [favorite, setFavorite] = useState<boolean | null>(null);
  const currentReference =
    libraryReference && user?.id === libraryReference.owner ? libraryReference : null;
  const referenceOwner = currentReference?.owner;
  const referenceId = currentReference?.id;
  useEffect(() => {
    if (!referenceOwner || !referenceId) {
      setFavorite(null);
      return;
    }
    const key = principalScopedStorageKey("kova-library-favorites", referenceOwner);
    try {
      const raw: unknown = JSON.parse(
        key ? (safeBrowserStorage("localStorage")?.getItem(key) ?? "[]") : "[]",
      );
      setFavorite(Array.isArray(raw) && raw.includes(referenceId));
    } catch {
      setFavorite(false);
    }
  }, [referenceOwner, referenceId]);
  const checkReference = async (signal: AbortSignal) => {
    if (!currentReference || currentOwner.current !== currentReference.owner)
      throw new Error("This Library item is no longer available.");
    const generation = await resolveLibraryPreviewGeneration(
      currentReference.owner,
      { id: currentReference.id, contentGeneration: currentReference.generation },
      signal,
    );
    signal.throwIfAborted();
    if (currentOwner.current !== currentReference.owner) throw new Error("Account changed.");
    return { ...currentReference, generation };
  };
  const referenceCopy =
    onCopy ??
    (typeof source.text === "string"
      ? async (signal: AbortSignal) => {
          signal.throwIfAborted();
          await navigator.clipboard.writeText(source.text!);
          if (!signal.aborted) toast.success("Text copied");
        }
      : undefined);
  const shareText = async (signal: AbortSignal) => {
    if (typeof source.text !== "string") throw new Error("Sharing is unavailable for this file.");
    signal.throwIfAborted();
    if (navigator.share) await navigator.share({ title: source.name, text: source.text });
    else if (navigator.clipboard) {
      await navigator.clipboard.writeText(source.text);
      if (!signal.aborted) toast.success("Text copied for sharing");
    } else throw new Error("Sharing is unavailable in this browser.");
  };

  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(0);
  const [sheet, setSheet] = useState(0);
  const [wrap, setWrap] = useState(compactDraft || referenceLayout);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const table = model.tables?.[Math.min(sheet, model.tables.length - 1)];
  const isImage = !!model.image && failedImage !== model.image;
  const isDrawing = !!model.drawing;
  const hasPreview = isImage || isDrawing || !!table || !!model.text;
  const count = table?.rows.length ?? model.text?.lines.length ?? 0;
  const pageSize = table ? 50 : referenceLayout ? Math.max(count, 1) : 100;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(count / pageSize) - 1));
  const start = currentPage * pageSize,
    end = Math.min(count, start + pageSize);
  const kindLabel = model.image
    ? "Image"
    : isDrawing
      ? model.drawing!.sanitized
        ? "Sanitized drawing"
        : "Drawing"
      : table
        ? model.kind === "workbook"
          ? "Extracted worksheet cells"
          : "Spreadsheet"
        : source.textKind === "extracted"
          ? "Extracted text"
          : model.text
            ? "Text preview"
            : "File preview";
  const run = async (label: string, action: PreviewAction) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setActionError("");
    setBusy(label);
    try {
      await action(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted)
        setActionError(error instanceof Error ? error.message : `${label} could not be completed.`);
    } finally {
      if (!controller.signal.aborted && pending.current === controller) {
        setBusy(null);
        pending.current = null;
      }
    }
  };
  const actions = (
    <>
      {onCopy && (
        <button type="button" disabled={!!busy} onClick={() => void run("Copy", onCopy)}>
          <Copy aria-hidden="true" />
          Copy text
        </button>
      )}
      {onShare && (
        <button type="button" disabled={!!busy} onClick={() => void run("Share", onShare)}>
          <Share2 aria-hidden="true" />
          Share
        </button>
      )}
      {onDownload && (
        <button type="button" disabled={!!busy} onClick={() => void run("Download", onDownload)}>
          <Download aria-hidden="true" />
          {model.kind === "text" ? "Download text" : "Download file"}
        </button>
      )}
    </>
  );
  const zoomControls = (
    <div className="typed-file-zoom" role="group" aria-label="Preview zoom">
      <button
        type="button"
        aria-label="Zoom out"
        disabled={zoom <= 50}
        onClick={() => setZoom((value) => Math.max(50, value - 25))}
      >
        <Minus />
      </button>
      <button
        type="button"
        className="typed-file-zoom-reset"
        aria-label="Reset zoom"
        onClick={() => setZoom(100)}
      >
        {zoom}%
      </button>
      <button
        type="button"
        aria-label="Zoom in"
        disabled={zoom >= 300}
        onClick={() => setZoom((value) => Math.min(300, value + 25))}
      >
        <Plus />
      </button>
    </div>
  );
  const canWrap = !table && !isImage && !isDrawing && !!model.text;
  const wrapControl = (
    <label className="typed-file-wrap">
      <input type="checkbox" checked={wrap} onChange={(event) => setWrap(event.target.checked)} />
      Wrap lines
    </label>
  );
  const closeButton = onClose && (
    <button type="button" data-file-preview-close="" aria-label="Close preview" onClick={onClose}>
      <X />
    </button>
  );
  if (referenceLayout && model.image && onClose)
    return (
      <ReferenceImageViewer
        images={[{ src: model.image, name: source.name }]}
        initial={model.image}
        onClose={onClose}
        temporary={!currentReference}
      />
    );
  return (
    <section
      className="typed-file-preview"
      data-reference-layout={referenceLayout || undefined}
      data-compact-draft={compactDraft || undefined}
      data-file-preview-kind={
        isImage
          ? "image"
          : isDrawing
            ? "drawing"
            : table
              ? "table"
              : model.text
                ? "text"
                : "unavailable"
      }
    >
      {referenceLayout ? (
        <header className="typed-file-header kova-reference-viewer-bar">
          <details className="kova-reference-viewer-menu">
            <summary aria-label="File options" title={source.name}>
              <FileText />
              <span>{source.name}</span>
              <ChevronDown />
            </summary>
            <div className="kova-reference-dropdown">
              <div className="kova-reference-menu-heading">
                <strong>{source.name}</strong>
                <small>
                  {currentReference && !currentReference.unverified ? "Library" : "Chat attachment"}
                </small>
              </div>
              <button onClick={() => setInfoOpen(!infoOpen)} aria-expanded={infoOpen}>
                <Info />
                File info
              </button>
              {infoOpen && (
                <p className="kova-reference-menu-heading">
                  {kindLabel}
                  {typeof source.size === "number"
                    ? ` · ${source.size.toLocaleString()} bytes`
                    : ""}
                  {source.mimeType ? ` · ${source.mimeType}` : ""}
                </p>
              )}
              {currentReference && (
                <>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      void run("Open in Library", async (signal) => {
                        const ref = await checkReference(signal);
                        const path = libraryItemDetailPath({
                          id: ref.id,
                          content_generation: ref.generation,
                        });
                        if (!path) throw new Error("Invalid Library link.");
                        window.location.assign(path);
                      })
                    }
                  >
                    <ExternalLink />
                    Open in Library
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      void run("Favorites", async (signal) => {
                        const ref = await checkReference(signal);
                        const key = principalScopedStorageKey("kova-library-favorites", ref.owner);
                        const storage = safeBrowserStorage("localStorage");
                        if (!key || !storage) throw new Error("Favorites unavailable.");
                        let ids: string[] = [];
                        try {
                          const raw: unknown = JSON.parse(storage.getItem(key) ?? "[]");
                          if (Array.isArray(raw))
                            ids = raw.filter((x): x is string => typeof x === "string");
                        } catch {
                          /* invalid storage */
                        }
                        const next = new Set(ids);
                        const added = !next.has(ref.id);
                        if (added && next.size >= 1000)
                          throw new Error("Library supports up to 1,000 favorites.");
                        if (added) next.add(ref.id);
                        else next.delete(ref.id);
                        storage.setItem(key, JSON.stringify([...next]));
                        window.dispatchEvent(
                          new StorageEvent("storage", { key, newValue: JSON.stringify([...next]) }),
                        );
                        setFavorite(added);
                      })
                    }
                  >
                    <Star />
                    {favorite === true ? "Remove from Favorites" : "Add to Favorites"}
                  </button>
                  <button
                    disabled={!!busy}
                    aria-expanded={versions !== null}
                    onClick={() => {
                      if (versions !== null) {
                        setVersions(null);
                        return;
                      }
                      void run("Version history", async (signal) => {
                        const ref = await checkReference(signal);
                        const value = await libraryItemsRequest(
                          ref.owner,
                          `?id=${encodeURIComponent(ref.id)}&generation=${encodeURIComponent(ref.generation)}&history=1`,
                          signal,
                        );
                        signal.throwIfAborted();
                        if (currentOwner.current !== ref.owner) return;
                        if (!value || typeof value !== "object")
                          throw new Error("Version history unavailable.");
                        const result = value as {
                          supported?: boolean;
                          versions?: {
                            revision?: number;
                            current?: boolean;
                            created_at?: string;
                          }[];
                        };
                        setVersions(
                          result.supported && Array.isArray(result.versions)
                            ? result.versions.map(
                                (v) =>
                                  `Version ${v.revision}${v.current ? " (current)" : ""}${v.created_at ? ` · ${new Date(v.created_at).toLocaleDateString()}` : ""}`,
                              )
                            : ["Version history is unavailable for this item."],
                        );
                      });
                    }}
                  >
                    <History />
                    Version history
                  </button>
                  {versions && (
                    <ul className="kova-reference-menu-heading">
                      {versions.map((v, i) => (
                        <li key={i}>{v}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              {referenceCopy && (
                <button disabled={!!busy} onClick={() => void run("Copy", referenceCopy)}>
                  <Copy />
                  Copy text
                </button>
              )}
              {hasPreview && zoomControls}
              {canWrap && wrapControl}
              {onAskDraftFile && (
                <button
                  onClick={(event) => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    onAskDraftFile();
                  }}
                >
                  <MessageCircle />
                  Ask about this file
                </button>
              )}
            </div>
          </details>
          <div className="kova-reference-file-actions">
            <div className="kova-reference-file-action-group">
              {onDownload && (
                <button
                  disabled={!!busy}
                  aria-label="Download file"
                  onClick={() => void run("Download", onDownload)}
                >
                  <Download />
                </button>
              )}
              {(onShare || typeof source.text === "string") && (
                <button
                  disabled={!!busy}
                  aria-label="Share"
                  onClick={() => void run("Share", onShare ?? shareText)}
                >
                  <Share2 />
                  <span className="kova-reference-share-label">Share</span>
                </button>
              )}
            </div>
            {onToggleFullscreen && (
              <button
                className="kova-reference-file-expand"
                data-file-preview-expand=""
                aria-label={fullscreen ? "Exit full view" : "Expand preview"}
                onClick={onToggleFullscreen}
              >
                {fullscreen ? <PanelRightOpen /> : <Maximize2 />}
              </button>
            )}
            {closeButton}
          </div>
        </header>
      ) : (
        <header className="typed-file-header">
          <div className="typed-file-title">
            <strong title={source.name}>{source.name}</strong>
            <span>
              {kindLabel}
              {typeof source.size === "number" && source.size > 0
                ? ` · ${source.size < 1024 ? `${source.size} B` : source.size < 1024 * 1024 ? `${(source.size / 1024).toFixed(1)} KB` : `${(source.size / (1024 * 1024)).toFixed(1)} MB`}`
                : ""}
            </span>
          </div>
          <div className="typed-file-header-actions">
            {compactDraft && closeButton}
            {onToggleFullscreen && !compactDraft && (
              <button
                type="button"
                data-file-preview-expand=""
                aria-label={fullscreen ? "Exit fullscreen preview" : "Expand preview"}
                title={fullscreen ? "Exit fullscreen preview" : "Expand preview"}
                onClick={onToggleFullscreen}
              >
                {fullscreen ? <PanelRightOpen /> : <Maximize2 />}
              </button>
            )}
            {(onCopy || onShare || onDownload || (compactDraft && hasPreview)) && (
              <details className="typed-file-more">
                <summary aria-label="More options" title="More options">
                  <MoreHorizontal aria-hidden="true" />
                </summary>
                <div className="typed-file-action-menu">
                  {actions}
                  {onAskDraftFile && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.currentTarget.closest("details")?.removeAttribute("open");
                        onAskDraftFile();
                      }}
                    >
                      <MessageCircle aria-hidden="true" />
                      Ask about this file
                    </button>
                  )}
                  {compactDraft && hasPreview && zoomControls}
                  {compactDraft && canWrap && wrapControl}
                </div>
              </details>
            )}
            {compactDraft && isImage && onRemoveDraftImage && (
              <button
                type="button"
                data-file-preview-remove=""
                aria-label={`Remove ${source.name}`}
                onClick={onRemoveDraftImage}
              >
                <Trash2 aria-hidden="true" />
              </button>
            )}
            {!compactDraft && closeButton}
          </div>
        </header>
      )}
      <div
        className="typed-file-toolbar"
        hidden={
          (compactDraft || referenceLayout) && !(model.tables && model.tables.length > 1) && !busy
        }
      >
        {!referenceLayout && !compactDraft && hasPreview && zoomControls}
        {model.tables && model.tables.length > 1 && (
          <label className="typed-file-sheet-label">
            Sheet
            <select
              aria-label="Worksheet"
              value={Math.min(sheet, model.tables.length - 1)}
              onChange={(event) => {
                setSheet(Number(event.target.value));
                setPage(0);
              }}
            >
              {model.tables.map((entry, index) => (
                <option key={index} value={index}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!referenceLayout && !compactDraft && canWrap && wrapControl}
        {!referenceLayout && <div className="typed-file-desktop-actions">{actions}</div>}
        {busy && (
          <span className="typed-file-busy" role="status">
            <Loader2 className="animate-spin" aria-hidden="true" />
            {busy}…
          </span>
        )}
      </div>
      {actionError && (
        <p role="alert" className="typed-file-notice">
          {actionError}
        </p>
      )}
      <div className="typed-file-stage" tabIndex={0} aria-label={`${kindLabel}: ${source.name}`}>
        {isImage ? (
          <div
            className="typed-file-image-size"
            style={{ width: `${zoom}%`, "--file-image-zoom": zoom / 100 } as CSSProperties}
          >
            <img
              className="typed-file-image"
              src={model.image!}
              alt={source.name}
              referrerPolicy="no-referrer"
              onError={() => setFailedImage(model.image)}
            />
          </div>
        ) : isDrawing ? (
          <div className="typed-file-image-size" style={{ width: `${zoom}%` }}>
            <DrawingPreview drawing={model.drawing!} label={source.name} />
          </div>
        ) : table ? (
          <table className="typed-file-grid" style={{ fontSize: `${(13 * zoom) / 100}px` }}>
            <caption className="sr-only">
              {source.name}
              {model.kind === "workbook" ? ` — ${table.label}, extracted cells` : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="typed-file-row-number">
                  Row
                </th>
                {table.headers.map((header, index) => (
                  <th scope="col" key={index}>
                    {header || `Column ${index + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.slice(start, end).map((row, index) => (
                <tr key={start + index}>
                  <th scope="row" className="typed-file-row-number">
                    {table.rowNumbers[start + index]}
                  </th>
                  {row.map((value, column) => (
                    <td key={column}>{value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : model.text && referenceLayout ? (
          <div
            className="kova-reference-continuous-text"
            data-wrap={wrap || undefined}
            style={{ fontSize: `calc(var(--kova-native-font-size,16px) * ${zoom / 100})` }}
          >
            {model.text.lines.join("\n")}
          </div>
        ) : model.text ? (
          <ol
            className="typed-file-lines"
            start={start + 1}
            data-wrap={wrap || undefined}
            style={{ fontSize: `${((compactDraft ? 16 : 13) * zoom) / 100}px` }}
          >
            {model.text.lines.slice(start, end).map((line, index) => (
              <li key={start + index}>
                <span className="typed-file-line-number" aria-hidden="true">
                  {start + index + 1}
                </span>
                <code>{line || " "}</code>
              </li>
            ))}
          </ol>
        ) : (
          <div className="typed-file-empty">
            <FileText aria-hidden="true" />
            <p>
              {model.image
                ? "This image could not be loaded."
                : "A preview is not available for this file."}
            </p>
            {onDownload && <p>Download the original file to open it in its application.</p>}
          </div>
        )}
      </div>
      {isDrawing && model.drawing!.omitted > 0 && (
        <p className="typed-file-notice">
          {model.drawing!.omitted} embedded or unsupported drawing{" "}
          {model.drawing!.omitted === 1 ? "element is" : "elements are"} not included in this
          preview.
        </p>
      )}
      {table?.malformed && (
        <p className="typed-file-notice">
          Some rows have inconsistent columns or incomplete quoting. Cell text is shown as provided.
        </p>
      )}
      {model.kind === "workbook" && table && (
        <p className="typed-file-notice">
          Extracted cell values only. Formulas use saved values; workbook formatting and charts are
          not included.
        </p>
      )}
      {(table?.truncated || (!table && model.text?.truncated)) && (
        <p className="typed-file-notice">
          This preview is limited for large files. Download the file to read the remaining content.
        </p>
      )}
      {!isImage && !isDrawing && count > 0 && (
        <footer
          className="typed-file-pagination"
          hidden={(compactDraft || referenceLayout) && !table && count <= pageSize}
        >
          <span>
            {table ? "Rows" : "Lines"} {start + 1}–{end} of {count.toLocaleString()}
            {table?.truncated || model.text?.truncated ? "+" : ""}
          </span>
          {count > pageSize && (
            <div role="group" aria-label={table ? "Table preview pages" : "Text preview pages"}>
              <button
                type="button"
                aria-label={table ? "Previous rows" : "Previous text"}
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                type="button"
                aria-label={table ? "Next rows" : "Next text"}
                disabled={end >= count}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </footer>
      )}
    </section>
  );
}

/** A real excerpt, never an interactive child inside the file-card button. */
export function FileAttachmentThumbnail({
  source,
  className = "",
}: {
  source: FilePreviewSource;
  className?: string;
}) {
  const model = useFilePreviewModel(source, true);
  const first = model.tables?.[0];
  return (
    <span
      className={`file-attachment-thumbnail ${className}`}
      aria-hidden="true"
      data-thumbnail-kind={
        model.image ? "image" : model.drawing ? "drawing" : first ? "table" : "text"
      }
    >
      {model.image ? (
        <img src={model.image} alt="" referrerPolicy="no-referrer" />
      ) : model.drawing ? (
        <DrawingPreview drawing={model.drawing} label="" thumbnail />
      ) : first ? (
        <span className="file-thumbnail-grid">
          <span className="file-thumbnail-type">
            <Table2 />
            {model.kind === "workbook" ? "XLSX" : "CSV"}
          </span>
          <span className="file-thumbnail-row file-thumbnail-head">
            {first.headers.slice(0, 3).map((value, index) => (
              <span key={index}>{value || `Column ${index + 1}`}</span>
            ))}
          </span>
          {first.rows.slice(0, 3).map((row, index) => (
            <span className="file-thumbnail-row" key={index}>
              {row.slice(0, 3).map((value, column) => (
                <span key={column}>{value}</span>
              ))}
            </span>
          ))}
        </span>
      ) : (
        <span className="file-thumbnail-text">
          <FileText />
          {model.text && (
            <span>
              {model.text.lines
                .filter((line) => line.trim())
                .slice(0, 4)
                .join("\n")}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
