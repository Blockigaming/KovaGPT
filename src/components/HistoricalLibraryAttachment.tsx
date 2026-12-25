import { useRef, useState } from "react";
import { AttachmentPreviewAsk } from "./AttachmentPreviewMobile";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Loader2 } from "lucide-react";
import type { Attachment } from "@/lib/chat-store";
import { useHistoricalLibraryAvailability } from "@/hooks/use-historical-library-availability";
import { useLibraryFilePreview } from "@/hooks/use-library-file-preview";
import { FileAttachmentThumbnail, TypedFilePreview } from "./TypedFilePreview";

export function HistoricalLibraryAttachment({
  attachment,
  ownerId,
  onAsk,
  onOpenPane,
}: {
  attachment: Extract<Attachment, { kind: "library_file" }>;
  ownerId: string | null;
  onOpenPane?: () => void;
  onAsk?: (prompt: string) => boolean;
}) {
  const { elementRef, status, retry } = useHistoricalLibraryAvailability(
    ownerId,
    attachment.libraryItemId,
  );
  const identity = JSON.stringify([
    ownerId,
    attachment.libraryItemId,
    attachment.libraryContentGeneration ?? null,
  ]);
  const [opened, setOpened] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const open = opened === identity;
  const trigger = useRef<HTMLButtonElement>(null);
  const previewOpen = useRef(open);
  previewOpen.current = open;
  const preview = useLibraryFilePreview({
    ownerId,
    itemId: attachment.libraryItemId,
    contentGeneration: attachment.libraryContentGeneration,
    enabled: open,
  });
  const label =
    status === "loading"
      ? "Loading…"
      : status === "unavailable"
        ? "File unavailable"
        : status === "unknown"
          ? "Availability unknown"
          : "Library";
  return (
    <span
      ref={elementRef}
      className="inline-flex min-h-10 max-w-full flex-wrap items-center gap-2 rounded-xl bg-muted/55 p-2 text-xs text-foreground"
      title={attachment.name}
      data-library-availability={status}
    >
      <button
        ref={trigger}
        type="button"
        className="inline-flex min-h-11 min-w-0 flex-col items-start gap-2"
        aria-haspopup="dialog"
        data-attachment-preview-trigger=""
        onClick={() => {
          onOpenPane?.();
          setFullscreen(false);
          setAskOpen(false);
          setOpened(identity);
        }}
      >
        <FileAttachmentThumbnail
          source={{ name: attachment.name, mimeType: attachment.fileType, size: attachment.size }}
        />
        <span className="max-w-48 truncate px-1">{attachment.name}</span>
      </button>
      {open && (
        <Dialog
          open={open}
          onOpenChange={(next) => setOpened(next ? identity : null)}
          attachmentPreview={
            preview.source?.imageUrl ? "fullscreen" : fullscreen ? "workspace-full" : true
          }
        >
          <DialogContent
            attachmentPreview={
              preview.source?.imageUrl ? "fullscreen" : fullscreen ? "workspace-full" : true
            }
            className={`spec400-attachment-preview ${preview.source?.imageUrl ? "kova-reference-image-dialog" : "kova-typed-attachment-preview"}`}
            closeLabel="Close preview"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (!previewOpen.current) trigger.current?.focus({ preventScroll: true });
            }}
          >
            <DialogHeader className="sr-only">
              <DialogTitle>{attachment.name}</DialogTitle>
              <DialogDescription>Library file preview</DialogDescription>
            </DialogHeader>
            {preview.source ? (
              <TypedFilePreview
                source={preview.source}
                referenceLayout
                onAskDraftFile={onAsk ? () => setAskOpen(true) : undefined}
                libraryReference={
                  preview.item && ownerId
                    ? {
                        owner: ownerId,
                        id: preview.item.id,
                        generation: preview.item.content_generation ?? undefined,
                      }
                    : undefined
                }
                scope={preview.scope}
                onDownload={preview.download}
                onClose={() => setOpened(null)}
                fullscreen={fullscreen}
                onToggleFullscreen={() => setFullscreen((value) => !value)}
              />
            ) : (
              <div className="flex min-h-64 flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center text-sm">
                {ownerId && preview.status !== "error" ? (
                  <>
                    <Loader2
                      className="h-6 w-6 animate-spin text-muted-foreground"
                      aria-hidden="true"
                    />
                    <p role="status">Loading {attachment.name}…</p>
                  </>
                ) : (
                  <>
                    <p role="alert">
                      {ownerId ? preview.error : "Sign in to open this Library file."}
                    </p>
                    {ownerId && (
                      <button type="button" className="kova-preview-action" onClick={preview.retry}>
                        Try again
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
            {preview.status === "ready" && onAsk && askOpen && !preview.source?.imageUrl && (
              <AttachmentPreviewAsk
                autoFocus
                onAsk={(prompt) => {
                  if (!onAsk(prompt)) return false;
                  setOpened(null);
                  return true;
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status">
        {status === "loading" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {label}
      </span>
      {ownerId && (status === "unknown" || status === "unavailable") && (
        <button
          type="button"
          className="min-h-11 min-w-11 rounded-lg px-2 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={retry}
          aria-label={`Check availability of ${attachment.name}`}
        >
          Check again
        </button>
      )}
    </span>
  );
}
