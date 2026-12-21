import { useEffect, useMemo, useRef, useState } from "react";
import {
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
}: TypedFilePreviewProps) {
  const model = useFilePreviewModel(source);
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(0);
  const [sheet, setSheet] = useState(0);
  const [wrap, setWrap] = useState(false);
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
  const pageSize = table ? 50 : 100;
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
  return (
    <section
      className="typed-file-preview"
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
          {onToggleFullscreen && (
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
          {(onCopy || onShare || onDownload) && (
            <details className="typed-file-more">
              <summary aria-label="More options" title="More options">
                <MoreHorizontal aria-hidden="true" />
              </summary>
              <div className="typed-file-action-menu">{actions}</div>
            </details>
          )}
          {onClose && (
            <button
              type="button"
              data-file-preview-close=""
              aria-label="Close preview"
              onClick={onClose}
            >
              <X />
            </button>
          )}
        </div>
      </header>
      <div className="typed-file-toolbar">
        {hasPreview && (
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
              disabled={zoom === 100}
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
        )}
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
        {!table && !isImage && !isDrawing && model.text && (
          <label className="typed-file-wrap">
            <input
              type="checkbox"
              checked={wrap}
              onChange={(event) => setWrap(event.target.checked)}
            />
            Wrap lines
          </label>
        )}
        <div className="typed-file-desktop-actions">{actions}</div>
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
          <div className="typed-file-image-size" style={{ width: `${zoom}%` }}>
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
        ) : model.text ? (
          <ol
            className="typed-file-lines"
            start={start + 1}
            data-wrap={wrap || undefined}
            style={{ fontSize: `${(13 * zoom) / 100}px` }}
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
        <footer className="typed-file-pagination">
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
