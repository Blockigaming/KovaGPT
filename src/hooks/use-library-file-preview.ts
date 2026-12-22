import { useCallback, useEffect, useRef, useState } from "react";
import {
  downloadLibraryFilePreview,
  readLibraryFilePreview,
  type LibraryFilePreviewResource,
} from "@/lib/library-file-preview-client";
import {
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
} from "@/lib/principal-browser-storage.mjs";

type Options = {
  ownerId: string | null;
  itemId: string | null;
  contentGeneration?: string;
  enabled: boolean;
};
type PreviewState = {
  identity: string;
  status: "idle" | "loading" | "ready" | "error";
  resource?: LibraryFilePreviewResource;
  error?: string;
  signal?: AbortSignal;
};

/** Source identity is checked during render, so another owner's previous result never paints. */
export function useLibraryFilePreview({ ownerId, itemId, contentGeneration, enabled }: Options) {
  const [attempt, setAttempt] = useState(0);
  const identity = JSON.stringify([ownerId, itemId, contentGeneration ?? null, attempt]);
  const latest = useRef({ identity, enabled });
  latest.current = { identity, enabled };
  const [state, setState] = useState<PreviewState>({ identity, status: "idle" });
  useEffect(() => {
    if (!enabled || !ownerId || !itemId) {
      setState({ identity, status: "idle" });
      return;
    }
    const controller = new AbortController();
    let resource: LibraryFilePreviewResource | undefined;
    const current = () =>
      latest.current.identity === identity && latest.current.enabled && !controller.signal.aborted;
    setState({ identity, status: "loading", signal: controller.signal });
    void readLibraryFilePreview(
      ownerId,
      { id: itemId, contentGeneration },
      controller.signal,
      current,
    )
      .then((loaded) => {
        if (!current()) {
          loaded.dispose();
          return;
        }
        resource = loaded;
        setState({ identity, status: "ready", resource, signal: controller.signal });
      })
      .catch((error) => {
        if (current())
          setState({
            identity,
            status: "error",
            error:
              error instanceof Error ? error.message : "This file could not be loaded. Try again.",
            signal: controller.signal,
          });
      });
    const clear = (event: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(event, ownerId)) return;
      controller.abort();
      resource?.dispose();
      setState({
        identity,
        status: "error",
        error: "This preview was cleared. Open the file again to reload it.",
      });
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, clear);
    return () => {
      controller.abort();
      resource?.dispose();
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, clear);
    };
  }, [identity, ownerId, itemId, contentGeneration, enabled]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const visible: PreviewState =
    enabled && ownerId && itemId && state.identity === identity && !state.signal?.aborted
      ? state
      : { identity, status: enabled && ownerId && itemId ? "loading" : "idle" };
  return {
    status: visible.status,
    item: visible.resource?.item ?? null,
    source: visible.resource?.source ?? null,
    error: visible.error ?? null,
    scope: JSON.stringify([
      ownerId,
      itemId,
      visible.resource?.item.content_generation ?? contentGeneration ?? null,
      visible.resource?.item.content_revision ?? null,
      attempt,
    ]),
    download:
      ownerId &&
      visible.status === "ready" &&
      visible.resource &&
      (visible.resource.item.original_generation ||
        visible.resource.item.file_url ||
        typeof visible.resource.item.content_text === "string")
        ? (signal: AbortSignal) =>
            downloadLibraryFilePreview(
              ownerId,
              visible.resource!.item,
              signal,
              () =>
                latest.current.identity === identity &&
                latest.current.enabled &&
                !visible.signal?.aborted,
            )
        : undefined,
    retry,
  };
}
