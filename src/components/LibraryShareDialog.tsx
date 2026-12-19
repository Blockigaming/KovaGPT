import { useEffect, useRef, useState } from "react";
import { Link, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { libraryItemDetailPath } from "@/lib/library-detail";
import type { LibraryItem } from "@/lib/library.functions";

/** Shares an authenticated item link, never a signed file URL or access grant. */
export function LibraryShareDialog({
  item,
  isCurrent,
  onClose,
  onCloseAutoFocus,
}: {
  item: LibraryItem;
  isCurrent: () => boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const currentRef = useRef(isCurrent);
  currentRef.current = isCurrent;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = () => mounted.current && currentRef.current();
  const path = libraryItemDetailPath(item);
  const url =
    path && typeof window !== "undefined" ? new URL(path, window.location.origin).href : "";

  async function share(native: boolean) {
    if (!current() || !url || busy) return;
    setBusy(true);
    setStatus("");
    try {
      if (native && navigator.share) await navigator.share({ title: item.title, url });
      else await navigator.clipboard.writeText(url);
      if (current())
        setStatus(
          native
            ? "Link shared. Access is still required."
            : "Link copied. Access is still required.",
        );
    } catch (error) {
      if (current() && !(error instanceof Error && error.name === "AbortError"))
        setStatus("The link could not be shared. Try again.");
    } finally {
      if (current()) setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && current()) onClose();
      }}
    >
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle>Share {item.title}</DialogTitle>
        <DialogDescription>
          This private Library link requires sign-in and existing access. Sharing it does not make
          the item public or give another account permission to open it.
        </DialogDescription>
        <Input
          aria-label="Private Library link"
          value={url}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy || !url} onClick={() => void share(false)}>
            <Link aria-hidden="true" /> Copy link
          </Button>
          {typeof navigator !== "undefined" && typeof navigator.share === "function" ? (
            <Button disabled={busy || !url} onClick={() => void share(true)}>
              <Share2 aria-hidden="true" /> Share link
            </Button>
          ) : null}
        </div>
        <p role="status" className="min-h-5 text-sm text-muted-foreground">
          {status}
        </p>
      </DialogContent>
    </Dialog>
  );
}
