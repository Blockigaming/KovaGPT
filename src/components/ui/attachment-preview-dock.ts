import { useSyncExternalStore } from "react";

const desktopPreview = "(min-width: 1024px)";

function subscribe(callback: () => void) {
  const media = window.matchMedia(desktopPreview);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

const noDock = () => null;
const noSubscription = () => () => {};

export function useAttachmentPreviewDock(enabled: boolean, library = false, sources = false) {
  return useSyncExternalStore(
    enabled ? subscribe : noSubscription,
    enabled
      ? () =>
          window.matchMedia(desktopPreview).matches
            ? document.getElementById(
                sources
                  ? "chat-sources-preview-dock"
                  : library
                    ? "library-attachment-preview-dock"
                    : "chat-attachment-preview-dock",
              )
            : null
      : noDock,
    noDock,
  );
}
