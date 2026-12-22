import { useEffect, useState } from "react";
import { listLibraryPage } from "@/lib/library-items-client";
import type { LibraryItem } from "@/lib/library.functions";
import { useLibraryFilePreview } from "@/hooks/use-library-file-preview";
import { TypedFilePreview } from "@/components/TypedFilePreview";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function SettingsFiles({ owner }: { owner: string }) {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [cursor, setCursor] = useState<Record<string, unknown> | null>(null);
  const [page, setPage] = useState<{ after: Record<string, unknown> | null }>({ after: null });
  const [status, setStatus] = useState("loading");
  const [selected, select] = useState<LibraryItem | null>(null);
  const preview = useLibraryFilePreview({
    ownerId: owner,
    itemId: selected?.id ?? null,
    contentGeneration: selected?.content_generation,
    enabled: !!selected,
  });
  useEffect(() => {
    const request = new AbortController();
    setStatus("loading");
    void listLibraryPage(
      owner,
      {
        query: "",
        sort: "newest",
        filter: "all",
        folder: "all",
        favorites: "",
        cursor: page.after,
      },
      request.signal,
    )
      .then((result) => {
        if (request.signal.aborted) return;
        setItems((previous) =>
          page.after
            ? [...new Map([...previous, ...result.items].map((item) => [item.id, item])).values()]
            : result.items,
        );
        setCursor(result.cursor);
        setStatus("ready");
      })
      .catch(() => {
        if (!request.signal.aborted) setStatus("error");
      });
    return () => request.abort();
  }, [owner, page]);
  return (
    <section className="mt-5 min-w-0" aria-label="Saved files">
      <h3 className="mb-2 font-medium">Saved files</h3>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="block w-full truncate rounded-lg px-3 py-2 text-left hover:bg-muted"
          onClick={() => select(item)}
        >
          {item.title || item.file_name || "Untitled"}
        </button>
      ))}
      {status === "loading" ? (
        <p role="status">Loading files…</p>
      ) : status === "error" ? (
        <button type="button" onClick={() => setPage({ ...page })}>
          Couldn’t load files. Retry
        </button>
      ) : cursor ? (
        <button type="button" onClick={() => setPage({ after: cursor })}>
          Show more files
        </button>
      ) : !items.length ? (
        <p>No saved files yet.</p>
      ) : null}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) select(null);
        }}
      >
        <DialogContent data-attachment-preview="library" closeLabel="Close preview">
          <DialogTitle className="sr-only">{selected?.title || "File preview"}</DialogTitle>
          {preview.source ? (
            <TypedFilePreview
              scope={preview.scope}
              source={preview.source}
              onDownload={preview.download}
              onClose={() => select(null)}
            />
          ) : (
            <div className="p-6">
              <p role="status">
                {preview.status === "error" ? "This file could not be opened." : "Loading preview…"}
              </p>
              <button type="button" onClick={() => select(null)}>
                Back to files
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
