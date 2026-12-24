import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  chatKeyFromScope,
  registerConversationImage,
  conversationImages,
  subscribeConversationImages,
} from "@/lib/conversation-images";

const ImageCanvasView = lazy(() =>
  import("./ImageCanvasView").then((module) => ({ default: module.ImageCanvasView })),
);
import { Bookmark, Download, Check } from "lucide-react";
import { ExpandViewIcon } from "./ui/ExpandViewIcon";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { ChatImage, type ChatImageActions } from "./ChatImage";
import { ResponseSpriteExport } from "./ResponseSpriteExport";
import { ReferenceImageViewer } from "./ReferenceImageViewer";
import { downloadChatImage } from "@/lib/chat-image-actions";

export function ResponseImage({
  src,
  alt,
  onSave,
  imageActions,
}: {
  src: string;
  alt: string;
  onSave?: (src: string, title: string) => Promise<void>;
  imageActions?: ChatImageActions;
}) {
  const [full, setFull] = useState(false);
  const [spriteOpen, setSpriteOpen] = useState(false);
  const [canvas, setCanvas] = useState(false);
  const chat = imageActions ? chatKeyFromScope(imageActions.scope) : null;
  useEffect(() => (chat ? registerConversationImage(chat, src, alt) : undefined), [chat, src, alt]);
  const gallery = useSyncExternalStore(
    subscribeConversationImages,
    () => conversationImages(chat ?? ""),
    () => conversationImages(""),
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const spriteButton = useRef<HTMLButtonElement>(null);
  const viewButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    try {
      await downloadChatImage(src, () => alive.current);
    } catch (error) {
      if (alive.current)
        setError(error instanceof Error ? error.message : "Couldn’t download the image.");
    } finally {
      if (alive.current) setDownloading(false);
    }
  };
  return (
    <ChatImage
      src={src}
      alt={alt}
      actions={imageActions}
      gallery={
        gallery.length ? gallery.map((entry) => ({ src: entry.src, name: entry.alt })) : undefined
      }
      className="kova-response-image"
      onHide={() => setFull(false)}
    >
      {alt && (
        <span className="kova-image-hover-detail" aria-hidden="true">
          {alt}
        </span>
      )}
      <span className="kova-image-actions">
        {onSave && (
          <button
            type="button"
            disabled={saving || saved}
            aria-busy={saving}
            onClick={async () => {
              if (saving) return;
              setSaving(true);
              setError(null);
              try {
                await onSave(src, alt);
                if (alive.current) setSaved(true);
              } catch (error) {
                if (alive.current)
                  setError(error instanceof Error ? error.message : "Couldn’t save the image.");
              } finally {
                if (alive.current) setSaving(false);
              }
            }}
          >
            {!saving && (saved ? <Check /> : <Bookmark />)}
            {saved ? (
              "Saved to Library"
            ) : saving ? (
              <span className="spec400-loading-label">
                <span className="spec400-loading-spinner" aria-hidden="true" />
                <span className="kova-image-busy-label">Saving…</span>
              </span>
            ) : (
              "Save to Library"
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => void download()}
          disabled={downloading}
          aria-busy={downloading}
        >
          {downloading ? (
            <span className="spec400-loading-label">
              <span className="spec400-loading-spinner" aria-hidden="true" />
              <span className="kova-image-busy-label">Downloading…</span>
            </span>
          ) : (
            <>
              <Download />
              Download
            </>
          )}
        </button>
        <button ref={viewButton} type="button" onClick={() => setFull(true)}>
          <ExpandViewIcon />
          View full size
        </button>
        <button ref={spriteButton} type="button" onClick={() => setSpriteOpen(true)}>
          GIF or sticker pack
        </button>
      </span>
      {error && (
        <span role="alert" className="block text-sm text-destructive">
          {error}
        </span>
      )}
      {spriteOpen && (
        <Dialog open onOpenChange={setSpriteOpen}>
          <DialogContent
            className="max-h-[85dvh] overflow-auto"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              spriteButton.current?.focus({ preventScroll: true });
            }}
          >
            <DialogTitle>GIF or sticker pack</DialogTitle>
            <ResponseSpriteExport key={src} src={src} title={alt} />
          </DialogContent>
        </Dialog>
      )}
      {full && (
        <Dialog
          open
          attachmentPreview="fullscreen"
          onOpenChange={(open) => {
            setFull(open);
            if (!open) {
              setCanvas(false);
            }
          }}
        >
          <DialogContent
            attachmentPreview="fullscreen"
            data-kova-response-image-view=""
            className={
              canvas
                ? "spec400-attachment-preview"
                : "spec400-attachment-preview kova-reference-image-dialog"
            }
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (viewButton.current?.isConnected)
                viewButton.current.focus({ preventScroll: true });
            }}
          >
            <DialogTitle className="sr-only">{alt}</DialogTitle>
            {canvas && chat ? (
              <>
                <button type="button" onClick={() => setCanvas(false)}>
                  Back to image
                </button>
                <Suspense fallback={<p role="status">Loading images…</p>}>
                  <ImageCanvasView chat={chat} current={src} />
                </Suspense>
              </>
            ) : (
              <ReferenceImageViewer
                images={
                  gallery.length
                    ? gallery.map((entry) => ({ src: entry.src, name: entry.alt }))
                    : [{ src, name: alt }]
                }
                initial={src}
                temporary={imageActions?.temporary ?? !imageActions?.ownerId}
                onClose={() => setFull(false)}
                onCanvas={chat ? () => setCanvas(true) : undefined}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </ChatImage>
  );
}
