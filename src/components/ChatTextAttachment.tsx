import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Attachment } from "@/lib/chat-store";
import { summarizeLocalPaste } from "@/lib/composer-local-attachments.mjs";
import { AttachmentPreviewAsk } from "./AttachmentPreviewMobile";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { PastedTextCard } from "./PastedTextCard";
import {
  FileAttachmentThumbnail,
  TypedFilePreview,
  type FilePreviewSource,
} from "./TypedFilePreview";

export function ChatTextAttachment({
  attachment,
  onAsk,
  onOpenPane,
}: {
  attachment: Extract<Attachment, { kind: "text_file" }>;
  onOpenPane?: () => void;
  onAsk?: (prompt: string) => boolean;
}) {
  const source = useMemo<FilePreviewSource>(
    () => ({
      name: attachment.name,
      mimeType: attachment.fileType,
      size: attachment.size,
      text: attachment.content,
      textKind:
        /\.extracted\.txt$/iu.test(attachment.name) ||
        (attachment.fileType &&
          !attachment.fileType.startsWith("text/") &&
          !/json|javascript|xml|csv/iu.test(attachment.fileType))
          ? "extracted"
          : "original",
    }),
    [attachment.name, attachment.fileType, attachment.size, attachment.content],
  );
  const [opened, setOpened] = useState<FilePreviewSource | null>(null);
  const open = opened === source;
  const [fullscreen, setFullscreen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const previewOpen = useRef(open);
  previewOpen.current = open;
  const current = useRef(source);
  current.current = source;
  const title = useMemo(
    () =>
      attachment.name === "pasted-text.txt"
        ? summarizeLocalPaste(attachment.content)
        : attachment.name,
    [attachment.name, attachment.content],
  );
  const downloadText = (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (current.current !== source) return;
    const url = URL.createObjectURL(
      new Blob([attachment.content], {
        type: attachment.fileType?.startsWith("text/") ? attachment.fileType : "text/plain",
      }),
    );
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.name.replace(/[\\/\p{Cc}]/gu, "_").slice(0, 240) || "text.txt";
      signal.throwIfAborted();
      if (current.current === source) link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    }
  };
  const copyText = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (current.current !== source) return;
    await navigator.clipboard.writeText(attachment.content);
    if (!signal.aborted && current.current === source) toast.success("Text copied");
  };
  const pasted = attachment.pasted === true || attachment.name === "pasted-text.txt";
  const openPreview = () => {
    onOpenPane?.();
    setFullscreen(false);
    setAskOpen(false);
    setOpened(source);
  };
  return (
    <>
      {pasted ? (
        <PastedTextCard
          variant="message"
          text={attachment.content}
          summary={title}
          inspectLabel={`Open pasted text: ${title}`}
          onOpen={(button) => {
            trigger.current = button;
            openPreview();
          }}
        />
      ) : (
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          data-attachment-preview-trigger=""
          className="inline-flex min-h-11 max-w-full flex-col items-start gap-2 rounded-xl bg-muted/55 p-2 text-xs text-foreground hover:bg-muted"
          onClick={openPreview}
        >
          <FileAttachmentThumbnail source={source} />
          <span className="max-w-48 truncate px-1">{title}</span>
        </button>
      )}
      <Dialog
        attachmentPreview={fullscreen ? "workspace-full" : true}
        open={open}
        onOpenChange={(next) => setOpened(next ? source : null)}
      >
        <DialogContent
          attachmentPreview={fullscreen ? "workspace-full" : true}
          className="spec400-attachment-preview kova-typed-attachment-preview"
          closeLabel="Close preview"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!previewOpen.current) trigger.current?.focus({ preventScroll: true });
          }}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{pasted ? "Pasted text" : "File preview"}</DialogDescription>
          </DialogHeader>
          <TypedFilePreview
            source={source}
            referenceLayout
            onAskDraftFile={onAsk ? () => setAskOpen(true) : undefined}
            scope={attachment.name}
            onDownload={downloadText}
            onCopy={copyText}
            onClose={() => setOpened(null)}
            fullscreen={fullscreen}
            onToggleFullscreen={() => setFullscreen((value) => !value)}
          />
          {onAsk && askOpen && (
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
    </>
  );
}
