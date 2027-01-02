import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  ImagePlus,
  Image,
  PanelRightOpen,
  Maximize2,
} from "lucide-react";
import { AttachmentPreviewMobileHeader } from "./AttachmentPreviewMobile";
import {
  DialogClose,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { useMobileImageGestures } from "@/hooks/use-mobile-image-gestures";
import { useLayout } from "@/hooks/use-mobile";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "./ui/context-menu";
import {
  chatImageFile,
  chatImageFingerprint,
  copyChatImage,
  downloadChatImage,
  openChatImage,
  shareChatImage,
  type ChatImageAttachmentHandler,
} from "@/lib/chat-image-actions";
import {
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
  principalScopedStorageKey,
  safeBrowserStorage,
} from "@/lib/principal-browser-storage.mjs";

export type ChatImageActions = {
  ownerId: string | null;
  scope: string;
  temporary: boolean;
  prepareAdd: () => ChatImageAttachmentHandler;
  prepareComment?: () => { attach: ChatImageAttachmentHandler; appendText: (text: string) => void };
};
const ImageAnnotation = lazy(() =>
  import("./ImageAnnotation").then(({ ImageAnnotation }) => ({ default: ImageAnnotation })),
);
const HIDDEN_CHANGED = "kova:hidden-chat-images-changed";
const HIDDEN_BASE = "kova-hidden-chat-images";
function hiddenMarkers(key: string | null): string[] {
  if (!key) return [];
  try {
    const parsed: unknown = JSON.parse(safeBrowserStorage("localStorage")?.getItem(key) ?? "[]");
    return Array.isArray(parsed)
      ? parsed
          .filter((value): value is string => typeof value === "string" && value.length <= 2048)
          .slice(-1000)
      : [];
  } catch {
    return [];
  }
}

/** Desktop image actions and a single Copy action on touch devices. */
export function ChatImage({
  src,
  alt,
  actions,
  className,
  imageClassName,
  children,
  onHide,
  enablePreview = true,
}: {
  src: string;
  alt: string;
  actions?: ChatImageActions;
  className?: string;
  imageClassName?: string;
  children?: ReactNode;
  onHide?: () => void;
  enablePreview?: boolean;
}) {
  const [annotating, setAnnotating] = useState(false);
  const fingerprint = useMemo(() => chatImageFingerprint(src), [src]);
  const marker = `${chatImageFingerprint(JSON.stringify([actions?.ownerId, actions?.scope ?? "preview"]))}:${fingerprint}`;
  const key =
    actions?.ownerId && !actions.temporary
      ? principalScopedStorageKey(HIDDEN_BASE, actions.ownerId)
      : null;
  const [visibility, setVisibility] = useState({ marker, hidden: false });
  const [busy, setBusy] = useState(false);
  const [previewMarker, setPreviewMarker] = useState<string | null>(null);
  const previewOpenRef = useRef(false);
  const [sidePanel, setSidePanel] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [actualSize, setActualSize] = useState(false);
  previewOpenRef.current = previewMarker === marker;
  const { isMobile } = useLayout();
  const gestures = useMobileImageGestures(zoom ?? 100, (next) => {
    setActualSize(false);
    setZoom(next > 100 ? next : null);
  });
  const [touchMenu, setTouchMenu] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuOpenRef = useRef(false);
  const onMenuOpenChange = (open: boolean) => {
    menuOpenRef.current = open;
    setMenuOpen(open);
  };
  const copyOnly = isMobile || touchMenu;
  const imageRef = useRef<HTMLImageElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const touchHoldRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const cancelTouchHold = () => {
    if (touchHoldRef.current !== null) clearTimeout(touchHoldRef.current);
    touchHoldRef.current = null;
    touchStartRef.current = null;
  };
  // A stationary pointer/touch hold is a real user gesture. Use the recorded
  // coordinates to position Radix's menu, then confirm the controlled state
  // if the browser swallowed its usual synthetic contextmenu event.
  const armTouchHold = (x: number, y: number) => {
    if (touchHoldRef.current !== null) return;
    touchStartRef.current = { x, y };
    touchHoldRef.current = setTimeout(() => {
      touchHoldRef.current = null;
      touchStartRef.current = null;
      if (menuOpenRef.current) return;
      const target = imageRef.current;
      if (!target) return;
      target.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y }),
      );
      onMenuOpenChange(true);
    }, 850);
  };
  const startTouchHold = (event: React.TouchEvent<HTMLImageElement>) => {
    if (event.touches.length !== 1) return cancelTouchHold();
    setTouchMenu(true);
    const { clientX, clientY } = event.touches[0];
    armTouchHold(clientX, clientY);
  };
  const startPointerHold = (event: React.PointerEvent<HTMLImageElement>) => {
    const touch = event.pointerType !== "mouse";
    setTouchMenu(touch);
    if (touch) armTouchHold(event.clientX, event.clientY);
  };
  const moveHold = (x: number, y: number) => {
    const start = touchStartRef.current;
    if (start && Math.hypot(x - start.x, y - start.y) > 12) cancelTouchHold();
  };
  const moveTouchHold = (event: React.TouchEvent<HTMLImageElement>) => {
    if (event.touches.length !== 1) return cancelTouchHold();
    const { clientX, clientY } = event.touches[0];
    moveHold(clientX, clientY);
  };
  const movePointerHold = (event: React.PointerEvent<HTMLImageElement>) => {
    if (event.pointerType !== "mouse") moveHold(event.clientX, event.clientY);
  };
  const lifetime = useRef({ marker, generation: 0, mounted: true });
  if (lifetime.current.marker !== marker) {
    lifetime.current.marker = marker;
    lifetime.current.generation++;
  }
  useEffect(() => {
    const state = lifetime.current;
    state.mounted = true;
    return () => {
      cancelTouchHold();
      state.mounted = false;
      state.generation++;
    };
  }, []);
  useEffect(() => {
    const refresh = () => {
      if (key) setVisibility({ marker, hidden: hiddenMarkers(key).includes(marker) });
    };
    setVisibility({ marker, hidden: hiddenMarkers(key).includes(marker) });
    setBusy(false);
    const reset = (event: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(event, actions?.ownerId ?? null)) return;
      lifetime.current.generation++;
      setVisibility({ marker, hidden: false });
      setBusy(false);
    };
    window.addEventListener("storage", refresh);
    window.addEventListener(HIDDEN_CHANGED, refresh);
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(HIDDEN_CHANGED, refresh);
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    };
  }, [key, marker, actions?.ownerId]);
  const hide = (hidden: boolean) => {
    setVisibility({ marker, hidden });
    setBusy(false);
    lifetime.current.generation++;
    if (key) {
      const next = hiddenMarkers(key).filter((value) => value !== marker);
      if (hidden) next.push(marker);
      try {
        const storage = safeBrowserStorage("localStorage");
        if (storage) {
          storage.setItem(key, JSON.stringify(next.slice(-1000)));
          window.dispatchEvent(new Event(HIDDEN_CHANGED));
        }
      } catch {
        // Hiding still works in this view when browser storage is full or disabled.
      }
    }
    if (hidden) onHide?.();
    const generation = lifetime.current.generation;
    window.requestAnimationFrame(() => {
      if (
        !lifetime.current.mounted ||
        lifetime.current.marker !== marker ||
        lifetime.current.generation !== generation
      )
        return;
      (hidden ? showRef.current : imageRef.current)?.focus({ preventScroll: true });
    });
  };
  const run = async (operation: (allowed: () => boolean) => Promise<void>) => {
    if (busy) return;
    const generation = lifetime.current.generation;
    const allowed = () =>
      lifetime.current.mounted &&
      lifetime.current.marker === marker &&
      lifetime.current.generation === generation;
    setBusy(true);
    try {
      await operation(allowed);
    } catch (error) {
      if (allowed())
        toast.error(
          error instanceof Error ? error.message : "Could not complete the image action.",
        );
    } finally {
      if (allowed()) setBusy(false);
    }
  };
  const copyImage = () =>
    void run(async (allowed) => {
      await copyChatImage(src, allowed);
      if (allowed()) toast.success("Image copied");
    });
  const downloadImage = () => void run((allowed) => downloadChatImage(src, allowed));
  const addToChat = () =>
    void run(async (allowed) => {
      if (!actions || !allowed()) return;
      const add = actions.prepareAdd();
      const file = await chatImageFile(src, allowed);
      if (!allowed()) return;
      await add(file, allowed);
      if (allowed()) setPreviewMarker(null);
    });
  const shareImage = () =>
    void run(async (allowed) => {
      if ((await shareChatImage(src, allowed)) === "copied" && allowed())
        toast.success("Image copied for sharing");
    });
  if (visibility.marker === marker && visibility.hidden)
    return (
      <span className="my-2 inline-flex max-w-full items-center gap-3 rounded-2xl border border-border/60 bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
        <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" /> Image hidden
        <button
          ref={showRef}
          type="button"
          className="min-h-11 rounded-full px-3 font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => hide(false)}
        >
          Show image
        </button>
      </span>
    );
  return (
    <ContextMenu open={menuOpen} onOpenChange={onMenuOpenChange}>
      <span
        className={`inline-block min-w-0 max-w-full ${className ?? ""}`}
        data-chat-image="true"
        aria-busy={busy || undefined}
      >
        <ContextMenuTrigger asChild>
          <img
            ref={imageRef}
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            tabIndex={0}
            aria-haspopup={enablePreview ? "dialog" : "menu"}
            data-attachment-preview-trigger={enablePreview ? "" : undefined}
            role={enablePreview ? "button" : undefined}
            draggable={false}
            style={{ WebkitTouchCallout: "none", touchAction: "manipulation" }}
            className={enablePreview ? `cursor-zoom-in ${imageClassName ?? ""}` : imageClassName}
            onClick={() => {
              if (enablePreview && !menuOpenRef.current) setPreviewMarker(marker);
            }}
            onPointerDown={startPointerHold}
            onPointerMove={movePointerHold}
            onPointerUp={cancelTouchHold}
            onPointerCancel={cancelTouchHold}
            onTouchStart={startTouchHold}
            onTouchMove={moveTouchHold}
            onTouchEnd={cancelTouchHold}
            onTouchCancel={cancelTouchHold}
            onKeyDown={(event) => {
              if (enablePreview && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                setPreviewMarker(marker);
                return;
              }
              if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
              event.preventDefault();
              const box = event.currentTarget.getBoundingClientRect();
              event.currentTarget.dispatchEvent(
                new MouseEvent("contextmenu", {
                  bubbles: true,
                  cancelable: true,
                  clientX: box.left + Math.min(box.width / 2, 40),
                  clientY: box.top + Math.min(box.height / 2, 40),
                }),
              );
            }}
          />
        </ContextMenuTrigger>
        {children}
      </span>
      <Dialog
        attachmentPreview={sidePanel ? true : "fullscreen"}
        open={enablePreview && previewMarker === marker}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewMarker(null);
            setAnnotating(false);
            setActualSize(false);
            setSidePanel(false);
            setZoom(null);
          }
        }}
      >
        <DialogContent
          attachmentPreview={sidePanel ? true : "fullscreen"}
          className="spec400-attachment-preview kova-preview-mobile-image"
          closeLabel="Close image preview"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!previewOpenRef.current) imageRef.current?.focus({ preventScroll: true });
          }}
        >
          <DialogHeader className="kova-preview-mobile-description">
            <DialogTitle>Image preview</DialogTitle>
            <DialogDescription>{alt}</DialogDescription>
          </DialogHeader>
          <AttachmentPreviewMobileHeader
            busy={busy}
            onDownload={downloadImage}
            onShare={shareImage}
            actions={
              <button
                type="button"
                className="kova-preview-action"
                disabled={busy}
                onClick={copyImage}
              >
                Copy image
              </button>
            }
          />
          <div className="kova-image-viewer-toolbar">
            <span className="kova-preview-action kova-image-viewer-badge">
              <Image aria-hidden="true" /> Image
            </span>
            <div className="kova-image-viewer-tools">
              <select
                className="kova-preview-action"
                aria-label="Download resized image"
                disabled={busy}
                value=""
                onChange={(event) => {
                  const ratio = Number(event.target.value);
                  if (ratio > 0 && ratio < 1)
                    void run((allowed) => downloadChatImage(src, allowed, ratio));
                }}
              >
                <option value="">Resize</option>
                <option value="0.75">Download at 75%</option>
                <option value="0.5">Download at 50%</option>
                <option value="0.25">Download at 25%</option>
              </select>

              <select
                className="kova-preview-action"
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
              <button
                type="button"
                className="kova-preview-action"
                aria-label="Download image"
                disabled={busy}
                onClick={downloadImage}
              >
                <Download aria-hidden="true" />
              </button>
              <button
                type="button"
                className="kova-preview-action"
                onClick={() => setSidePanel((value) => !value)}
              >
                <PanelRightOpen aria-hidden="true" />
                {sidePanel ? "Full screen" : "Open in side panel"}
              </button>
              <DialogClose className="kova-preview-action" aria-label="Close image preview">
                ✕
              </DialogClose>
            </div>
          </div>
          <div className="kova-preview-desktop-actions kova-image-viewer-footer">
            <button
              type="button"
              className="kova-preview-action"
              disabled={busy}
              onClick={copyImage}
            >
              Copy image
            </button>
          </div>
          <button
            type="button"
            className="kova-preview-action self-center"
            aria-pressed={annotating}
            onClick={() => setAnnotating((value) => !value)}
          >
            {annotating ? "Back to preview" : "Annotate image"}
          </button>
          {annotating && (
            <Suspense fallback={<p role="status">Loading annotation tools…</p>}>
              <ImageAnnotation
                key={marker}
                src={src}
                alt={alt}
                prepareComment={actions?.prepareComment}
                onCommentAdded={() => setPreviewMarker(null)}
              />
            </Suspense>
          )}
          <div
            className={annotating ? "hidden" : "kova-preview-image-stage"}
            hidden={annotating}
            {...(isMobile ? gestures : {})}
            data-touch-image-viewer={isMobile || undefined}
            data-actual-size={actualSize || undefined}
            data-zoomed={zoom !== null || undefined}
          >
            <img
              src={src}
              alt={alt}
              referrerPolicy="no-referrer"
              style={zoom === null ? undefined : { zoom: zoom / 100 }}
              className="max-w-full self-center object-contain"
            />
          </div>
          <div className="kova-preview-image-actions">
            {actions && (
              <button type="button" onClick={addToChat} disabled={busy}>
                <span className="kova-preview-circle">
                  <ImagePlus aria-hidden="true" />
                </span>
                Add to chat
              </button>
            )}
            <button type="button" onClick={() => setActualSize((value) => !value)}>
              <span className="kova-preview-circle">
                {actualSize ? <Maximize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
              </span>
              {actualSize ? "Fit to screen" : "Actual size"}
            </button>
            {actions && (
              <button
                type="button"
                onClick={() => {
                  setPreviewMarker(null);
                  setActualSize(false);
                  hide(true);
                }}
              >
                <span className="kova-preview-circle">
                  <EyeOff aria-hidden="true" />
                </span>
                Hide
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <ContextMenuContent className="w-60" aria-label="Image actions">
        {!copyOnly ? (
          <>
            <ContextMenuItem
              onSelect={() => {
                try {
                  openChatImage(src);
                } catch {
                  toast.error("Could not open the image.");
                }
              }}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Open image in new tab
            </ContextMenuItem>
            <ContextMenuItem
              disabled={busy || !actions}
              onSelect={() =>
                void run(async (allowed) => {
                  if (!actions || !allowed()) return;
                  const add = actions.prepareAdd();
                  const file = await chatImageFile(src, allowed);
                  if (allowed()) await add(file, allowed);
                })
              }
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              Add to chat
            </ContextMenuItem>
          </>
        ) : null}
        <ContextMenuItem
          disabled={busy}
          onSelect={() =>
            void run(async (allowed) => {
              await copyChatImage(src, allowed);
              if (allowed()) toast.success("Image copied");
            })
          }
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
          {copyOnly ? "Copy" : "Copy image"}
        </ContextMenuItem>
        {!copyOnly ? (
          <ContextMenuItem
            disabled={busy}
            onSelect={() => void run((allowed) => downloadChatImage(src, allowed))}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download a copy
          </ContextMenuItem>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}
