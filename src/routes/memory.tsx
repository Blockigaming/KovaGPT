import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SignInButton, useUser } from "@/components/auth/ClerkSafe";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  MemoryPageLayout,
  MemorySummaryLoading,
  MemorySummarySurface,
} from "@/components/MemoryPageLayout";
import {
  fetchAccountMemorySummary,
  saveAccountMemorySummary,
  MemorySummaryRequestError,
  type AccountMemorySnapshot,
} from "@/lib/account-memory-summary-client";
import { ACCOUNT_MEMORY_MAX_CHARS } from "@/lib/account-memory-summary.mjs";
import { MEMORY_SOURCES_CHANGED_EVENT } from "@/lib/memory-sources.mjs";
import { toast } from "sonner";

export const Route = createFileRoute("/memory")({
  component: MemoryPage,
  head: () => ({
    meta: [{ title: "KovaGPT Memory" }, { name: "robots", content: "noindex" }],
  }),
});

function MemoryPage() {
  const { isLoaded, isSignedIn, user } = useUser();
  return (
    <AppShell utilitiesInHeader hideUtilities>
      <MemoryPageLayout loading={!isLoaded}>
        {!isLoaded ? (
          <MemorySummaryLoading />
        ) : isSignedIn && user?.id ? (
          <MemoryEditor key={user.id} ownerId={user.id} />
        ) : (
          <MemorySummarySurface>
            <p className="text-sm text-muted-foreground">
              Sign in to review and edit your account memory.
            </p>
            <SignInButton mode="modal">
              <Button className="mt-4">Sign in</Button>
            </SignInButton>
          </MemorySummarySurface>
        )}
      </MemoryPageLayout>
    </AppShell>
  );
}

function MemoryEditor({ ownerId }: { ownerId: string }) {
  const [snapshot, setSnapshot] = useState<AccountMemorySnapshot | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [conflict, setConflict] = useState(false);
  const current = useRef<AccountMemorySnapshot | null>(null);
  const draftRef = useRef("");
  const mounted = useRef(false);
  const busy = useRef(false);
  const generation = useRef(0);
  const dirty = snapshot !== null && snapshot.text !== draft;
  const hasUnsavedChanges = useCallback(
    () => busy.current || Boolean(current.current && current.current.text !== draftRef.current),
    [],
  );
  const navigationBlocker = useBlocker({
    shouldBlockFn: hasUnsavedChanges,
    enableBeforeUnload: hasUnsavedChanges,
    withResolver: true,
  });

  const load = useCallback(
    async (discardDraft = false) => {
      if (
        busy.current ||
        (!discardDraft && current.current && current.current.text !== draftRef.current)
      )
        return;
      const ticket = ++generation.current;
      try {
        const next = await fetchAccountMemorySummary(ownerId, AbortSignal.timeout(15_000));
        if (
          !mounted.current ||
          ticket !== generation.current ||
          (!discardDraft && current.current && current.current.text !== draftRef.current)
        )
          return;
        current.current = next;
        draftRef.current = next.text;
        setSnapshot(next);
        setDraft(next.text);
        setLoadError("");
        setSaveError("");
        setConflict(false);
      } catch {
        if (mounted.current && ticket === generation.current && !current.current)
          setLoadError("Memory could not be loaded. Try again.");
      }
    },
    [ownerId],
  );

  useEffect(() => {
    mounted.current = true;
    void load();
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener(MEMORY_SOURCES_CHANGED_EVENT, refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      mounted.current = false;
      generation.current++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(MEMORY_SOURCES_CHANGED_EVENT, refresh);
      window.clearInterval(timer);
    };
  }, [load]);

  const persist = useCallback(async () => {
    const base = current.current;
    const text = draftRef.current;
    if (!base || busy.current || base.text === text || !mounted.current) return;
    busy.current = true;
    generation.current++;
    setSaving(true);
    setSaveError("");
    try {
      const result = await saveAccountMemorySummary(ownerId, text, base.version);
      if (!mounted.current) return;
      current.current = result;
      setSnapshot(result);
      if (draftRef.current === text) {
        draftRef.current = result.text;
        setDraft(result.text);
        toast.success("Memory updated", { description: "Your memory summary has been saved." });
      }
      setConflict(false);
      window.dispatchEvent(new Event(MEMORY_SOURCES_CHANGED_EVENT));
    } catch (error) {
      if (!mounted.current) return;
      setConflict(error instanceof MemorySummaryRequestError && error.status === 409);
      setSaveError(
        error instanceof MemorySummaryRequestError && error.status === 409
          ? "Memory was updated elsewhere. Load the latest summary before saving again."
          : "Memory could not be saved. Your draft is still here.",
      );
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  }, [ownerId]);

  useEffect(() => {
    if (!dirty || saving || saveError) return;
    const timer = window.setTimeout(() => void persist(), 750);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, persist, saving, saveError]);

  useEffect(() => {
    if (navigationBlocker.status !== "blocked" || saving) return;
    // Route changes do not fire beforeunload. Hold the editor mounted until
    // every edit is saved, including typing that arrived during an older save.
    if (!dirty) navigationBlocker.proceed();
    else if (!saveError) void persist();
  }, [dirty, saving, saveError, persist, navigationBlocker]);

  if (!snapshot) {
    return loadError ? (
      <MemorySummarySurface>
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
        <Button variant="outline" className="mt-4" onClick={() => void load(true)}>
          Try again
        </Button>
      </MemorySummarySurface>
    ) : (
      <MemorySummaryLoading />
    );
  }

  return (
    <MemorySummarySurface>
      <label htmlFor="account-memory-summary" className="sr-only">
        Edit Kova's memory
      </label>
      <textarea
        id="account-memory-summary"
        className="kova-memory-summary-editor"
        value={draft}
        maxLength={ACCOUNT_MEMORY_MAX_CHARS}
        placeholder="Kova will remember useful details about you, your preferences and your ongoing goals here. You can edit or remove anything."
        onChange={(event) => {
          // New typing supersedes any summary reload that was already in flight.
          generation.current++;
          draftRef.current = event.target.value;
          setDraft(event.target.value);
          if (!conflict) setSaveError("");
        }}
        onBlur={() => {
          if (!saveError) void persist();
        }}
        spellCheck
      />
      <div className="kova-memory-summary-status">
        <span role="status" aria-live="polite">
          {saving
            ? "Saving…"
            : saveError
              ? "Not saved"
              : dirty
                ? "Unsaved changes"
                : "All changes saved"}
        </span>
        <span>
          {draft.length.toLocaleString()} / {ACCOUNT_MEMORY_MAX_CHARS.toLocaleString()}
        </span>
      </div>
      {saveError && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <p className="text-destructive">{saveError}</p>
          {conflict ? (
            <Button variant="outline" size="sm" onClick={() => void load(true)}>
              Load latest summary (discard draft)
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void persist()}>
              Retry saving
            </Button>
          )}
        </div>
      )}
      <AlertDialog
        open={navigationBlocker.status === "blocked" && Boolean(saveError)}
        onOpenChange={(open) => {
          if (!open) navigationBlocker.reset?.();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving memory?</AlertDialogTitle>
            <AlertDialogDescription>
              Your latest changes could not be saved. Stay here to keep your draft and retry, or
              leave and discard the unsaved changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => navigationBlocker.reset?.()}>
              Stay here
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => navigationBlocker.proceed?.()}>
              Leave without saving
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MemorySummarySurface>
  );
}
