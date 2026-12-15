import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { fetchAccountMemorySummary } from "@/lib/account-memory-summary-client";
import { MEMORY_SOURCES_CHANGED_EVENT } from "@/lib/memory-sources.mjs";

export function MemoryOverview({
  ownerId,
  automaticMemory = false,
}: {
  ownerId: string | null;
  automaticMemory?: boolean;
}) {
  const [state, setState] = useState<{ owner: string; text: string; error: boolean } | null>(null);
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    let generation = 0;
    const refresh = async () => {
      const ticket = ++generation;
      try {
        const result = await fetchAccountMemorySummary(ownerId, AbortSignal.timeout(15_000));
        if (active && ticket === generation)
          setState({ owner: ownerId, text: result.text, error: false });
      } catch {
        if (active && ticket === generation) setState({ owner: ownerId, text: "", error: true });
      }
    };
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    window.addEventListener("focus", visible);
    window.addEventListener(MEMORY_SOURCES_CHANGED_EVENT, visible);
    const timer = window.setInterval(visible, 30_000);
    return () => {
      active = false;
      generation++;
      window.clearInterval(timer);
      window.removeEventListener("focus", visible);
      window.removeEventListener(MEMORY_SOURCES_CHANGED_EVENT, visible);
    };
  }, [ownerId]);
  const current = state?.owner === ownerId ? state : null;
  return (
    <section className="rounded-3xl bg-muted/40 p-5" aria-label="Saved memory summary">
      <h3 className="font-medium">Kova's memory</h3>
      <p className="my-3 text-sm text-muted-foreground whitespace-pre-wrap break-words">
        {!ownerId
          ? "Sign in to review your memory."
          : !current
            ? "Loading your memory…"
            : current.error
              ? "Memory couldn't be loaded. Reopen this tab to retry."
              : current.text
                ? current.text
                : automaticMemory
                  ? "Useful details and preferences from your conversations will appear here."
                  : "Your summary is empty. Open Memory to add information you want Kova to remember."}
      </p>
      <Link
        to="/memory"
        className="inline-flex min-h-10 items-center rounded-full border border-border px-4 text-sm font-medium"
      >
        Review and edit memory
      </Link>
    </section>
  );
}
