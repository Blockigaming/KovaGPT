import { createFileRoute, useNavigate } from "@tanstack/react-router";
import "@/styles/images-collection.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { saveImageToLibrary } from "@/lib/library-images.functions";
import {
  deleteImageHistoryItem,
  loadImageHistory,
  persistImageHistoryItem,
  type ImageHistoryItem,
} from "@/lib/image-history";
import { safeImageUrl } from "@/lib/safe-image-url";
import { createImageHistoryLoadGuard } from "@/lib/image-history-load";
import {
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
} from "@/lib/principal-browser-storage.mjs";
import { PanelLeft, Download, Trash2, Image as ImageIcon, Bookmark, Copy } from "lucide-react";
import { useSidebarPreference } from "@/hooks/use-sidebar-preference";
import { Sidebar } from "@/components/Sidebar";
import { SettingsDialog } from "@/components/SettingsDialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LoginPromptDialog } from "@/components/LoginPromptDialog";
import { useNovaSettings } from "@/lib/use-nova-settings";
import { SignInButton, SignUpButton, useUser } from "@/components/auth/ClerkSafe";
import { MAPS_RELEASE_APPROVED } from "@/lib/maps-release-gate";
import { toast } from "sonner";

export const Route = createFileRoute("/images")({
  component: ImagesPage,
  head: () => ({
    meta: [
      { title: "Image History | KovaGPT" },
      {
        name: "description",
        content: "View images previously generated in this browser. Create new images in chat.",
      },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
});

const HISTORY_KEY_PREFIX = "kovagpt:v2:image-history:";
const LEGACY_HISTORY_KEY_PREFIX = "novagpt-image-history-";
const HISTORY_LIMIT = 60;

function takeLegacyHistory(userKey: string): ImageHistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    let raw = localStorage.getItem(HISTORY_KEY_PREFIX + userKey);
    if (!raw) {
      raw = localStorage.getItem(LEGACY_HISTORY_KEY_PREFIX + userKey);
    }
    // Image bytes now live in IndexedDB. Remove both old payloads before
    // attempting migration so a quota failure cannot leave base64 in localStorage.
    localStorage.removeItem(HISTORY_KEY_PREFIX + userKey);
    localStorage.removeItem(LEGACY_HISTORY_KEY_PREFIX + userKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, HISTORY_LIMIT).flatMap((value): ImageHistoryItem[] => {
      if (!value || typeof value !== "object") return [];
      const candidate = value as Partial<ImageHistoryItem>;
      const imageUrl = safeImageUrl(candidate.imageUrl);
      if (!imageUrl || typeof candidate.prompt !== "string") return [];
      return [
        {
          id:
            typeof candidate.id === "string" && candidate.id.length <= 200
              ? candidate.id
              : crypto.randomUUID(),
          prompt: candidate.prompt.slice(0, 2000),
          imageUrl,
          createdAt:
            typeof candidate.createdAt === "number" && Number.isFinite(candidate.createdAt)
              ? candidate.createdAt
              : Date.now(),
        },
      ];
    });
  } catch {
    return [];
  }
}

async function loadHistory(userKey: string): Promise<ImageHistoryItem[]> {
  const legacy = takeLegacyHistory(userKey);
  const migrationResults = await Promise.allSettled(
    legacy.map((item) => persistImageHistoryItem(userKey, item, HISTORY_LIMIT)),
  );
  try {
    const persisted = await loadImageHistory(userKey, HISTORY_LIMIT);
    const persistedIds = new Set(persisted.map((item) => item.id));
    const transientLegacy = legacy.filter(
      (item, index) => migrationResults[index]?.status === "rejected" && !persistedIds.has(item.id),
    );
    return [...persisted, ...transientLegacy]
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, HISTORY_LIMIT);
  } catch {
    return legacy;
  }
}

async function imageUrlForLibrary(imageUrl: string): Promise<string> {
  if (!imageUrl.startsWith("blob:")) return imageUrl;
  const response = await fetch(imageUrl);
  if (!response.ok) throw new Error("Could not read this image from browser history");
  const image = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not prepare this image for the Library"));
    reader.onerror = () => reject(new Error("Could not prepare this image for the Library"));
    reader.readAsDataURL(image);
  });
}

function ImagesPage() {
  const navigate = useNavigate();
  const { isLoaded, isSignedIn, user } = useUser();
  const userKey = (user as { id?: string } | null)?.id ?? null;
  const [settings, setSettings] = useNovaSettings(userKey, isLoaded);
  const [sidebarOpen, setSidebarOpen, , sidebarIsDrawer] = useSidebarPreference();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<string | undefined>(undefined);
  const settingsReturnFocusRef = useRef<HTMLElement | null>(null);
  const openHelp = () => navigate({ to: "/help" as never });

  const [loginOpen, setLoginOpen] = useState(false);
  const [history, setHistory] = useState<ImageHistoryItem[]>([]);
  const [lightbox, setLightbox] = useState<ImageHistoryItem | null>(null);
  const [savingImage, setSavingImage] = useState(false);
  const openSettings = useCallback((tab?: string) => {
    settingsReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);
  useEffect(() => {
    const h = (e: Event) => openSettings((e as CustomEvent<{ tab?: string }>).detail?.tab);
    window.addEventListener("kova-open-settings", h);
    return () => window.removeEventListener("kova-open-settings", h);
  }, [openSettings]);
  const saveImage = useServerFn(saveImageToLibrary);
  const saveGenerationRef = useRef(0);
  const savePendingRef = useRef(false);
  const generationRef = useRef(0);
  const createImageRef = useRef<HTMLButtonElement>(null);
  const lightboxInitialFocusRef = useRef<HTMLButtonElement>(null);
  const lightboxReturnFocusRef = useRef<HTMLElement | null>(null);
  const historyObjectUrlsRef = useRef(new Set<string>());
  const historyLoadGuardRef = useRef(createImageHistoryLoadGuard());

  const resetVisibleImageData = useCallback(() => {
    historyLoadGuardRef.current.invalidate();
    generationRef.current += 1;
    for (const objectUrl of historyObjectUrlsRef.current) URL.revokeObjectURL(objectUrl);
    historyObjectUrlsRef.current.clear();
    setSavingImage(false);
    saveGenerationRef.current += 1;
    savePendingRef.current = false;
    setHistory([]);
    setLightbox(null);
  }, []);
  useEffect(() => {
    const onReset = (event: Event) => {
      if (isLoaded && isPrincipalBrowserStorageClearedEvent(event, userKey))
        resetVisibleImageData();
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, onReset);
    return () => window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, onReset);
  }, [isLoaded, userKey, resetVisibleImageData]);

  useEffect(() => {
    const historyLoadGuard = historyLoadGuardRef.current;
    historyLoadGuard.invalidate();
    const historyObjectUrls = historyObjectUrlsRef.current;
    for (const objectUrl of historyObjectUrls) URL.revokeObjectURL(objectUrl);
    historyObjectUrls.clear();
    generationRef.current += 1;
    setSavingImage(false);
    saveGenerationRef.current += 1;
    savePendingRef.current = false;
    setLightbox(null);
    setLoginOpen(false);
    setHistory([]);
    if (isLoaded && isSignedIn && userKey) {
      void historyLoadGuard.load(
        () => loadHistory(userKey),
        (items) => {
          const objectUrls = items.filter((item) => item.objectUrl).map((item) => item.imageUrl);
          for (const objectUrl of objectUrls) historyObjectUrls.add(objectUrl);
          setHistory(items);
        },
      );
    }
    return () => {
      generationRef.current += 1;
      saveGenerationRef.current += 1;
      savePendingRef.current = false;
      historyLoadGuard.invalidate();
      for (const objectUrl of historyObjectUrls) URL.revokeObjectURL(objectUrl);
      historyObjectUrls.clear();
    };
  }, [isLoaded, isSignedIn, userKey]);

  function removeFromHistory(id: string) {
    const removed = history.find((item) => item.id === id);
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (removed?.objectUrl) {
      URL.revokeObjectURL(removed.imageUrl);
      historyObjectUrlsRef.current.delete(removed.imageUrl);
    }
    if (userKey) {
      const generation = generationRef.current;
      void deleteImageHistoryItem(userKey, id).catch(() => {
        if (generation !== generationRef.current) return;
        toast.error("This image could not be removed from browser history.");
      });
    }
  }

  async function saveGeneratedImage(item: { prompt: string; imageUrl: string }) {
    if (!isSignedIn || !userKey) {
      setLoginOpen(true);
      return;
    }
    if (savePendingRef.current) return;
    savePendingRef.current = true;
    const ownerId = userKey;
    const generation = saveGenerationRef.current;
    setSavingImage(true);
    try {
      const imageUrl = await imageUrlForLibrary(item.imageUrl);
      if (generation !== saveGenerationRef.current) return;
      await saveImage({
        data: {
          expectedOwnerId: ownerId,
          title: item.prompt.slice(0, 100) || "Generated image",
          prompt: item.prompt,
          imageUrl,
        },
      });
      if (generation === saveGenerationRef.current) toast.success("Saved to Library");
    } catch (error) {
      if (generation === saveGenerationRef.current)
        toast.error(error instanceof Error ? error.message : "Could not save image");
    } finally {
      if (generation === saveGenerationRef.current) {
        savePendingRef.current = false;
        setSavingImage(false);
      }
    }
  }

  async function copyGeneratedImage(imageUrl: string) {
    const generation = generationRef.current;
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        throw new Error("Image copying is not supported by this browser");
      }
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error("Could not read the generated image");
      const source = await response.blob();
      if (generation !== generationRef.current) return;
      const blob =
        source.type === "image/png"
          ? source
          : await new Promise<Blob>((resolve, reject) => {
              const image = new Image();
              const objectUrl = URL.createObjectURL(source);
              image.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                canvas.getContext("2d")?.drawImage(image, 0, 0);
                URL.revokeObjectURL(objectUrl);
                canvas.toBlob(
                  (converted) =>
                    converted ? resolve(converted) : reject(new Error("Could not convert image")),
                  "image/png",
                );
              };
              image.onerror = () => {
                URL.revokeObjectURL(objectUrl);
                reject(new Error("Could not decode image"));
              };
              image.src = objectUrl;
            });
      if (generation !== generationRef.current) return;
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      if (generation === generationRef.current) toast.success("Image copied");
    } catch (error) {
      if (generation === generationRef.current)
        toast.error(error instanceof Error ? error.message : "Could not copy image");
    }
  }

  async function copyImagePrompt(prompt: string) {
    try {
      await navigator.clipboard.writeText(prompt);
      toast.success("Prompt copied");
    } catch {
      toast.error("Could not copy prompt");
    }
  }

  return (
    <div
      className="kova-app-shell kova-images-workspace flex h-dvh w-full bg-background text-foreground"
      data-ui="modern"
    >
      <Sidebar
        conversations={[]}
        activeId={null}
        onSelect={() => {}}
        onNew={() => navigate({ to: "/" })}
        onDelete={() => {}}
        open={sidebarOpen && !(sidebarIsDrawer && settingsOpen)}
        onExpand={() => setSidebarOpen(true)}
        onToggle={() => setSidebarOpen((v) => !v)}
        onOpenSettings={openSettings}
        onOpenHelp={openHelp}
        mapsReleaseApproved={MAPS_RELEASE_APPROVED}
      />

      <main
        id="main-content"
        tabIndex={-1}
        aria-labelledby="images-title"
        className="spec400-images flex min-w-0 flex-1 flex-col"
        data-ui-reference="chatgpt.images.gallery"
      >
        <header className="h-14 flex items-center px-3 shrink-0">
          {!sidebarOpen && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen(true)}
              className="mr-1 flex items-center justify-center transition hover:bg-accent"
              aria-label="Toggle sidebar"
            >
              <PanelLeft className="w-5 h-5" />
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!isLoaded ? (
              <div
                aria-hidden="true"
                className="h-11 w-36 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
              />
            ) : isSignedIn ? null : (
              <>
                <SignInButton mode="modal">
                  <Button variant="outline">Log in</Button>
                </SignInButton>
                <SignUpButton mode="modal">
                  <Button className="whitespace-nowrap bg-black text-white hover:bg-black/90 dark:bg-black dark:text-white">
                    Sign up for free
                  </Button>
                </SignUpButton>
              </>
            )}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="kova-images-content max-w-6xl mx-auto px-4 sm:px-6 pt-2 pb-24">
            <h1
              id="images-title"
              className="kova-page-title text-[30px] leading-tight font-normal sm:text-[36px]"
            >
              Image history
            </h1>

            <p className="mt-3 text-sm text-muted-foreground">
              Create and edit new images in chat. Previous images from this browser stay here.
            </p>
            <Button
              ref={createImageRef}
              type="button"
              className="mt-4"
              onClick={() => navigate({ to: "/", search: { compose: "image" } })}
            >
              <ImageIcon aria-hidden="true" className="mr-2 h-4 w-4" />
              Create an image in chat
            </Button>

            {/* My images */}
            <section className="mt-10" aria-labelledby="image-history-title">
              <h2
                id="image-history-title"
                className="mb-3 text-xl leading-7 font-semibold tracking-normal"
              >
                Previous images
              </h2>
              {isLoaded && isSignedIn && (
                <p className="mb-3 text-sm text-muted-foreground">
                  This browser keeps your image history across sessions. Save an image to Library to
                  use it on other devices.
                </p>
              )}
              {!isLoaded ? (
                <div
                  role="status"
                  className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground"
                >
                  Loading image history…
                </div>
              ) : !isSignedIn ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center sm:p-10">
                  <ImageIcon className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
                    Sign in to view your image history in this browser. Save images to Library
                    to use them on other devices.
                  </p>
                  <SignInButton mode="modal">
                    <Button className="mt-5">Sign in</Button>
                  </SignInButton>
                </div>
              ) : history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-10 text-center">
                  <div className="mx-auto w-10 h-10 rounded-lg bg-foreground/5 flex items-center justify-center mb-3">
                    <ImageIcon className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    No previous images in this browser.
                  </p>
                </div>
              ) : (
                <div className="kova-image-history-grid" data-ui-reference="chatgpt.images.history">
                  {history.map((h) => (
                    <article
                      key={h.id}
                      className="group relative aspect-square overflow-hidden rounded-xl bg-muted ring-1 ring-border"
                    >
                      <button
                        type="button"
                        data-kova-button-shape="preserve"
                        data-ui-reference="chatgpt.images.image-tile"
                        onClick={(event) => {
                          lightboxReturnFocusRef.current = event.currentTarget;
                          setLightbox(h);
                        }}
                        className="absolute inset-0 w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/60"
                        aria-label={`Open image: ${h.prompt}`}
                      >
                        <img
                          src={h.imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      </button>
                      <div className="pointer-events-none absolute inset-0 flex flex-col justify-end gap-1.5 bg-gradient-to-t from-black/85 via-black/25 to-transparent p-2 opacity-100 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        <p className="line-clamp-2 text-[11px] text-white" title={h.prompt}>
                          {h.prompt}
                        </p>
                        <div className="pointer-events-auto relative z-10 flex items-center gap-1">
                          <Button
                            variant="default"
                            type="button"
                            onClick={() => void copyImagePrompt(h.prompt)}
                            className="flex-1 bg-white px-2 text-[11px] font-medium text-black hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            aria-label={`Copy prompt: ${h.prompt}`}
                          >
                            Copy prompt
                          </Button>
                          <a
                            href={h.imageUrl}
                            download={`kovagpt-${h.id}.png`}
                            className="kova-button flex h-11 w-11 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            aria-label={`Download image: ${h.prompt}`}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          <Button
                            variant="ghost"
                            size="icon"
                            type="button"
                            onClick={() => removeFromHistory(h.id)}
                            className="flex items-center justify-center bg-white/15 text-white hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            aria-label={`Remove image: ${h.prompt}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        onChange={setSettings}
        initialTab={settingsTab}
        returnFocusTarget={settingsReturnFocusRef.current}
        onClearAll={resetVisibleImageData}
      />

      <LoginPromptDialog
        open={loginOpen}
        onOpenChange={setLoginOpen}
        title="Log in to continue"
        description="Sign in or create a free KovaGPT account to save images to your library."
      />

      <Dialog
        open={Boolean(lightbox)}
        onOpenChange={(open) => {
          if (!open) setLightbox(null);
        }}
      >
        {lightbox && (
          <DialogContent
            constrainToViewport={false}
            data-image-lightbox
            className="image-lightbox left-0 right-0 top-0 bottom-0 h-dvh w-screen max-h-none max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none border-0 bg-black/85 p-4 pb-4 text-white shadow-none sm:inset-0 sm:h-dvh sm:w-screen sm:max-h-none sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-0 sm:p-8 sm:pb-8"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              lightboxInitialFocusRef.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const prior = lightboxReturnFocusRef.current;
              const target = prior?.isConnected ? prior : createImageRef.current;
              lightboxReturnFocusRef.current = null;
              target?.focus();
            }}
          >
            <DialogTitle className="sr-only">Image preview</DialogTitle>
            <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col items-center justify-center gap-4">
              <img
                src={lightbox.imageUrl}
                alt={lightbox.prompt}
                decoding="async"
                className="max-h-[75dvh] w-auto max-w-full rounded-xl shadow-lg object-contain"
              />
              <DialogDescription className="max-w-2xl px-4 text-center text-sm text-white/85 line-clamp-3">
                {lightbox.prompt}
              </DialogDescription>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="default"
                  ref={lightboxInitialFocusRef}
                  onClick={() => void copyImagePrompt(lightbox.prompt)}
                  className="kova-image-lightbox-primary inline-flex items-center gap-2 bg-white px-4 text-sm font-medium text-black transition hover:opacity-90"
                >
                  <Copy className="h-4 w-4" /> Copy prompt
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => void copyGeneratedImage(lightbox.imageUrl)}
                  className="inline-flex items-center gap-2 bg-white/10 px-4 text-sm text-white transition hover:bg-white/20"
                >
                  <Copy className="h-4 w-4" /> Copy image
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => saveGeneratedImage(lightbox)}
                  disabled={savingImage}
                  className="inline-flex items-center gap-2 bg-white/10 px-4 text-sm text-white transition hover:bg-white/20 disabled:opacity-50"
                >
                  <Bookmark className="h-4 w-4" /> Save
                </Button>
                <a
                  href={lightbox.imageUrl}
                  download={`kovagpt-${lightbox.id}.png`}
                  className="kova-button inline-flex min-h-11 items-center gap-2 rounded-lg bg-white/10 px-4 text-sm text-white transition hover:bg-white/20"
                >
                  <Download className="w-4 h-4" /> Download
                </a>
                <Button
                  variant="ghost"
                  onClick={() => {
                    removeFromHistory(lightbox.id);
                    setLightbox(null);
                  }}
                  className="inline-flex items-center gap-2 bg-white/10 px-4 text-sm text-white transition hover:bg-destructive"
                >
                  <Trash2 className="w-4 h-4" /> Remove
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
