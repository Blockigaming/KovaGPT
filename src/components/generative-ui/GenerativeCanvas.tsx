import { GeneratedPdfPreview } from "./GeneratedPdfPreview";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useId, useRef, useState } from "react";
import {
  validateGenerativeWidget,
  type GenerativeWidget,
  type TimelineWidget,
} from "@/lib/generative-ui.mjs";
import type { DocumentExportFormat } from "@/lib/writing-export/export";
import { resultRevisionDiff } from "@/lib/result-revision-diff.mjs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import "./generative-canvas.css";

const documentFormats = ["pdf", "docx", "xlsx", "pptx"] as const;

function ScheduleBars({ items }: { items: TimelineWidget["items"] }) {
  const day = 86_400_000;
  const rows = items.map((item) => ({
    ...item,
    first: Date.parse(item.start + "T00:00:00Z") / day,
    last: Date.parse(item.end + "T00:00:00Z") / day,
  }));
  const first = Math.min(...rows.map((row) => row.first));
  const last = Math.max(...rows.map((row) => row.last));
  const span = last - first + 1;
  return (
    <figure className="mb-3 grid min-w-0 gap-2">
      <figcaption className="text-sm font-medium">Schedule chart</figcaption>
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <time dateTime={new Date(first * day).toISOString().slice(0, 10)}>
          {new Date(first * day).toISOString().slice(0, 10)}
        </time>
        <time dateTime={new Date(last * day).toISOString().slice(0, 10)}>
          {new Date(last * day).toISOString().slice(0, 10)}
        </time>
      </div>
      <ul className="grid min-w-0 gap-2">
        {rows.map((row) => (
          <li key={row.id} className="grid gap-1 text-sm">
            <span className="break-words">
              {row.title}{" "}
              <span className="sr-only">
                ({row.start} to {row.end}, {row.status})
              </span>
            </span>
            <div className="h-3 rounded-full bg-muted" aria-hidden="true">
              <div
                className={`h-full rounded-full ${row.status === "done" ? "bg-emerald-600 dark:bg-emerald-400" : row.status === "doing" ? "bg-primary" : "bg-muted-foreground"}`}
                style={{
                  marginInlineStart: `${(100 * (row.first - first)) / span}%`,
                  width: `${(100 * (row.last - row.first + 1)) / span}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export type GenerativeCanvasProps = {
  widget: GenerativeWidget;
  expanded?: boolean;
  /** Public interactive examples can keep all edits local without export tooling. */
  allowDocumentExport?: boolean;
  onOpenEditor?: (content: string, kind: "writing" | "code", title: string) => void;
  onOpenCanvas?: (widget: GenerativeWidget, trigger?: HTMLElement) => void;
  onDraftChange?: (widget: GenerativeWidget) => void;
};

/** A bounded, local working draft. Rendering this component never writes to a service. */
export function GenerativeCanvas({
  widget,
  expanded = false,
  allowDocumentExport = true,
  onOpenEditor,
  onOpenCanvas,
  onDraftChange,
}: GenerativeCanvasProps) {
  const [draft, setDraft] = useState<GenerativeWidget>(widget);
  const [applied, setApplied] = useState<GenerativeWidget>(widget);
  const [comparing, setComparing] = useState(false);
  const [notice, setNotice] = useState("");
  const [exportFormat, setExportFormat] = useState<DocumentExportFormat>("pdf");
  const [exporting, setExporting] = useState(false);
  const [pdfPreview, setPdfPreview] = useState(false);
  const exportInProgress = useRef(false);
  const original = useRef(widget);
  const sequence = useRef(0);
  const fieldId = useId();
  const changed = JSON.stringify(draft) !== JSON.stringify(applied);
  const differsFromOriginal = JSON.stringify(draft) !== JSON.stringify(original.current);
  const validated = validateGenerativeWidget(draft);
  const isText = draft.type === "document" || draft.type === "code";
  const originalText =
    original.current.type === "document" || original.current.type === "code"
      ? original.current.content
      : JSON.stringify(original.current, null, 2);
  const currentText = isText ? draft.content : JSON.stringify(draft, null, 2);
  const comparison = comparing ? resultRevisionDiff(originalText, currentText) : [];
  const update = (next: GenerativeWidget) => {
    setDraft(next);
    setPdfPreview(false);
    setNotice("");
  };
  const apply = () => {
    if (!validated) return;
    setDraft(validated);
    setApplied(validated);
    setNotice("Draft applied in this tab.");
    onDraftChange?.(validated);
  };
  const exportDocument = async () => {
    if (!allowDocumentExport || draft.type !== "document" || !validated || exportInProgress.current)
      return;
    exportInProgress.current = true;
    setExporting(true);
    setNotice("");
    try {
      const { downloadDocument } = await import("@/lib/writing-export/export");
      await downloadDocument(exportFormat, draft.title, draft.content);
      setNotice(`${exportFormat.toUpperCase()} download started.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create the download.");
    } finally {
      exportInProgress.current = false;
      setExporting(false);
    }
  };
  const nextId = (prefix: string, used: string[]) => {
    let id;
    do id = `${prefix}-${++sequence.current}`;
    while (used.includes(id));
    return id;
  };

  return (
    <section
      className={`kova-generative-canvas${expanded ? " kova-generative-canvas-expanded" : ""}`}
      data-canvas-type={draft.type}
      data-ui-reference="gemini.canvas.workspace"
      aria-label={`${draft.title} workspace`}
    >
      <header className="kova-generative-heading">
        <div className="kova-generative-title">
          <span className="kova-generative-eyebrow">
            {draft.type === "code"
              ? "Code workspace"
              : draft.type === "timeline"
                ? "Project timeline"
                : draft.type === "board"
                  ? "Idea board"
                  : draft.type === "date"
                    ? "Date picker"
                    : "Writing workspace"}
          </span>
          <h3>{draft.title}</h3>
        </div>
        {!expanded && onOpenCanvas && !isText ? (
          <Button
            variant="ghost"
            type="button"
            disabled={!validated}
            onClick={(event) => validated && onOpenCanvas(validated, event.currentTarget)}
          >
            Open workspace
          </Button>
        ) : isText && onOpenEditor ? (
          <Button
            variant="ghost"
            type="button"
            disabled={!validated}
            onClick={() =>
              onOpenEditor(draft.content, draft.type === "code" ? "code" : "writing", draft.title)
            }
          >
            Open in Canvas
          </Button>
        ) : null}
      </header>

      <div className="kova-generative-body">
        {isText ? (
          <div className="kova-generative-text-editor">
            <label htmlFor={`${fieldId}-content`}>
              {draft.type === "code" ? `${draft.language} code` : "Editable draft"}
            </label>
            <Textarea
              id={`${fieldId}-content`}
              className={draft.type === "code" ? "kova-generative-code" : ""}
              value={draft.content}
              maxLength={64000}
              spellCheck={draft.type !== "code"}
              onChange={(event) => update({ ...draft, content: event.target.value })}
            />
          </div>
        ) : draft.type === "date" ? (
          <div className="kova-generative-date">
            <label htmlFor={`${fieldId}-date`}>Selected date</label>
            <Input
              id={`${fieldId}-date`}
              type="date"
              value={draft.value}
              min={draft.min}
              max={draft.max}
              aria-invalid={!validated}
              onChange={(event) => update({ ...draft, value: event.target.value })}
            />
            <p>{draft.value ? `Selected: ${draft.value}` : "Choose a date to start this draft."}</p>
          </div>
        ) : draft.type === "timeline" ? (
          <div className="kova-generative-timeline">
            <p className="kova-generative-summary">
              {draft.items.filter((item) => item.status === "done").length} of {draft.items.length}{" "}
              milestones complete
            </p>
            {validated?.type === "timeline" && <ScheduleBars items={validated.items} />}
            <ol>
              {draft.items.map((item, index) => (
                <li key={item.id}>
                  <span className="kova-generative-step" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className="kova-generative-milestone">
                    <label htmlFor={`${fieldId}-${item.id}-title`}>Milestone {index + 1}</label>
                    <Input
                      id={`${fieldId}-${item.id}-title`}
                      value={item.title}
                      maxLength={200}
                      onChange={(event) =>
                        update({
                          ...draft,
                          items: draft.items.map((entry) =>
                            entry.id === item.id ? { ...entry, title: event.target.value } : entry,
                          ),
                        })
                      }
                    />
                    <div className="kova-generative-dates">
                      <label>
                        Start
                        <Input
                          type="date"
                          value={item.start}
                          max={item.end}
                          aria-label={`Start date for milestone ${index + 1}`}
                          onChange={(event) =>
                            update({
                              ...draft,
                              items: draft.items.map((entry) =>
                                entry.id === item.id
                                  ? { ...entry, start: event.target.value }
                                  : entry,
                              ),
                            })
                          }
                        />
                      </label>
                      <label>
                        End
                        <Input
                          type="date"
                          value={item.end}
                          min={item.start}
                          aria-label={`End date for milestone ${index + 1}`}
                          onChange={(event) =>
                            update({
                              ...draft,
                              items: draft.items.map((entry) =>
                                entry.id === item.id
                                  ? { ...entry, end: event.target.value }
                                  : entry,
                              ),
                            })
                          }
                        />
                      </label>
                      <label>
                        Status
                        <Select
                          value={item.status}
                          onValueChange={(value) => {
                            if (value !== "planned" && value !== "doing" && value !== "done")
                              return;
                            update({
                              ...draft,
                              items: draft.items.map((entry) =>
                                entry.id === item.id ? { ...entry, status: value } : entry,
                              ),
                            });
                          }}
                        >
                          <SelectTrigger aria-label={`Status for milestone ${index + 1}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="planned">Planned</SelectItem>
                            <SelectItem value="doing">In progress</SelectItem>
                            <SelectItem value="done">Done</SelectItem>
                          </SelectContent>
                        </Select>
                      </label>
                    </div>
                    <Button
                      variant="ghost"
                      type="button"
                      disabled={draft.items.length === 1}
                      aria-label={`Remove milestone ${index + 1}`}
                      onClick={() =>
                        update({
                          ...draft,
                          items: draft.items.filter((entry) => entry.id !== item.id),
                        })
                      }
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <Button
              variant="ghost"
              type="button"
              disabled={draft.items.length >= 64}
              onClick={() => {
                const last = draft.items[draft.items.length - 1];
                update({
                  ...draft,
                  items: [
                    ...draft.items,
                    {
                      id: nextId(
                        "milestone",
                        draft.items.map((item) => item.id),
                      ),
                      title: "New milestone",
                      start: last.end,
                      end: last.end,
                      status: "planned",
                    },
                  ],
                });
              }}
            >
              Add milestone
            </Button>
          </div>
        ) : (
          <div className="kova-generative-board">
            {draft.columns.map((column) => {
              const cards = draft.cards.filter((card) => card.columnId === column.id);
              return (
                <section key={column.id} aria-label={`${column.title} column`}>
                  <h4>
                    {column.title}
                    <span>{cards.length}</span>
                  </h4>
                  <ol>
                    {cards.map((card, index) => (
                      <li key={card.id}>
                        <label htmlFor={`${fieldId}-${card.id}-title`}>Idea {index + 1}</label>
                        <Input
                          id={`${fieldId}-${card.id}-title`}
                          value={card.title}
                          maxLength={200}
                          onChange={(event) =>
                            update({
                              ...draft,
                              cards: draft.cards.map((entry) =>
                                entry.id === card.id
                                  ? { ...entry, title: event.target.value }
                                  : entry,
                              ),
                            })
                          }
                        />
                        <label htmlFor={`${fieldId}-${card.id}-body`}>Notes</label>
                        <Textarea
                          id={`${fieldId}-${card.id}-body`}
                          value={card.body ?? ""}
                          maxLength={4000}
                          onChange={(event) =>
                            update({
                              ...draft,
                              cards: draft.cards.map((entry) =>
                                entry.id === card.id
                                  ? { ...entry, body: event.target.value }
                                  : entry,
                              ),
                            })
                          }
                        />
                        <label htmlFor={`${fieldId}-${card.id}-column`}>Move to</label>
                        <Select
                          value={card.columnId}
                          onValueChange={(columnId) => {
                            if (draft.columns.some((entry) => entry.id === columnId))
                              update({
                                ...draft,
                                cards: draft.cards.map((entry) =>
                                  entry.id === card.id ? { ...entry, columnId } : entry,
                                ),
                              });
                          }}
                        >
                          <SelectTrigger id={`${fieldId}-${card.id}-column`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {draft.columns.map((entry) => (
                              <SelectItem key={entry.id} value={entry.id}>
                                {entry.title}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="kova-generative-card-actions">
                          {([-1, 1] as const).map((direction) => (
                            <Button
                              variant="ghost"
                              key={direction}
                              type="button"
                              aria-label={`Move ${card.title} ${direction === -1 ? "up" : "down"}`}
                              disabled={index + direction < 0 || index + direction >= cards.length}
                              onClick={() => {
                                const other = cards[index + direction];
                                const next = [...draft.cards];
                                const from = next.findIndex((entry) => entry.id === card.id);
                                const to = next.findIndex((entry) => entry.id === other.id);
                                [next[from], next[to]] = [next[to], next[from]];
                                update({ ...draft, cards: next });
                              }}
                            >
                              {direction === -1 ? "Move up" : "Move down"}
                            </Button>
                          ))}
                          <Button
                            variant="ghost"
                            type="button"
                            aria-label={`Remove ${card.title}`}
                            onClick={() =>
                              update({
                                ...draft,
                                cards: draft.cards.filter((entry) => entry.id !== card.id),
                              })
                            }
                          >
                            Remove
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {!cards.length && <p className="kova-generative-empty">No ideas here yet.</p>}
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={draft.cards.length >= 64}
                    aria-label={`Add idea to ${column.title}`}
                    onClick={() =>
                      update({
                        ...draft,
                        cards: [
                          ...draft.cards,
                          {
                            id: nextId(
                              "idea",
                              draft.cards.map((card) => card.id),
                            ),
                            title: "New idea",
                            columnId: column.id,
                          },
                        ],
                      })
                    }
                  >
                    Add idea
                  </Button>
                </section>
              );
            })}
          </div>
        )}

        {allowDocumentExport && pdfPreview && draft.type === "document" && (
          <GeneratedPdfPreview key={draft.content} title={draft.title} content={draft.content} />
        )}
        {comparing && (
          <section className="kova-generative-comparison" aria-label="Changes from original">
            <h4>Changes from original</h4>
            {comparison.map((chunk, index) =>
              chunk.kind === "unchanged" ? (
                <pre key={index}>{chunk.after}</pre>
              ) : (
                <div key={index} className="kova-generative-change">
                  {chunk.before && (
                    <div>
                      <span>Before</span>
                      <pre>
                        <del>{chunk.before}</del>
                      </pre>
                    </div>
                  )}
                  {chunk.after && (
                    <div>
                      <span>After</span>
                      <pre>
                        <ins>{chunk.after}</ins>
                      </pre>
                    </div>
                  )}
                </div>
              ),
            )}
          </section>
        )}
      </div>

      <footer className="kova-generative-footer">
        {allowDocumentExport && draft.type === "document" && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${fieldId}-export`} className="text-sm">
              Download format
            </label>
            <select
              id={`${fieldId}-export`}
              value={exportFormat}
              disabled={exporting}
              className="min-h-11 rounded-lg border border-border bg-background px-2 text-sm"
              onChange={(event) =>
                setExportFormat(event.currentTarget.value as DocumentExportFormat)
              }
            >
              {documentFormats.map((format) => (
                <option key={format} value={format}>
                  {format.toUpperCase()}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={exporting || !validated}
              onClick={() => void exportDocument()}
            >
              {exporting ? "Preparing download…" : "Download document"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={!validated}
              aria-expanded={pdfPreview}
              onClick={() => setPdfPreview((open) => !open)}
            >
              {pdfPreview ? "Close PDF preview" : "Preview PDF"}
            </Button>
          </div>
        )}
        <div className="kova-generative-actions">
          <Button
            variant="ghost"
            type="button"
            className="kova-generative-apply"
            disabled={!changed || !validated}
            onClick={apply}
          >
            Apply draft
          </Button>
          <Button
            variant="ghost"
            type="button"
            disabled={!changed}
            onClick={() => {
              setDraft(applied);
              setPdfPreview(false);
              setNotice("Unapplied changes discarded.");
            }}
          >
            Discard changes
          </Button>
          <Button
            variant="ghost"
            type="button"
            disabled={!differsFromOriginal && !comparing}
            aria-pressed={comparing}
            onClick={() => setComparing((value) => !value)}
          >
            {comparing ? "Hide comparison" : "Compare versions"}
          </Button>
        </div>
        <p role="status" aria-live="polite">
          {!validated
            ? "Check required text and date ranges before applying."
            : notice ||
              (changed
                ? "Draft changes — apply to keep them in this tab."
                : "Draft — changes stay in this tab.")}
        </p>
      </footer>
    </section>
  );
}
