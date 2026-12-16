import type { ReactNode } from "react";
import { Brain, Timer } from "lucide-react";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import "@/styles/spec400-management.css";
import "@/styles/memory-reference.css";

export function MemoryPageLayout({
  children,
  loading = false,
  reserveUtilities = false,
}: {
  children: ReactNode;
  loading?: boolean;
  reserveUtilities?: boolean;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      aria-labelledby="memory-title"
      aria-busy={loading || undefined}
      className="kova-page kova-secondary-page kova-core-page spec400-management kova-memory-page"
      data-ui-reference="chatgpt.settings.memory"
    >
      <WorkspacePageHeader
        icon={Brain}
        iconAfterTitle
        title="Memory"
        titleId="memory-title"
        description="Review saved account memories and project context. Temporary chats are never stored here."
        actions={
          reserveUtilities ? (
            <div className="kova-core-utilities">
              <div className="relative z-40 flex items-end">
                <Button
                  asChild
                  variant="outline"
                  className="pointer-events-none inline-flex items-center gap-2 border border-border bg-transparent text-xs font-medium"
                >
                  <span aria-hidden="true">
                    <Timer className="w-3.5 h-3.5" />
                    <span>Timers</span>
                  </span>
                </Button>
              </div>
            </div>
          ) : undefined
        }
      />
      {children}
      <aside className="kova-memory-usage rounded-2xl bg-muted/50 p-4 text-sm">
        <strong>How memory is used</strong>
        <p className="mt-1 text-muted-foreground">
          Relevant saved context may be included with a future prompt. Retrieved connector data is
          temporary context, not durable memory. Disable cross-chat memory in Settings at any time.
        </p>
      </aside>
    </main>
  );
}

export function MemorySummarySurface({
  children,
  loading = false,
}: {
  children: ReactNode;
  loading?: boolean;
}) {
  return (
    <section
      className="kova-memory-summary-surface"
      aria-label="Memory summary"
      aria-busy={loading || undefined}
    >
      <h2 className="kova-memory-summary-heading">Kova's memory</h2>
      {children}
    </section>
  );
}

export function MemorySummaryLoading() {
  return (
    <MemorySummarySurface loading>
      <p role="status" className="sr-only">
        Loading your memory summary
      </p>
      <div className="kova-memory-summary-editor kova-memory-summary-loading" aria-hidden="true">
        {[95, 83, 91, 68, 87, 54].map((width) => (
          <span key={width} className="kova-loading-bar" style={{ width: width + "%" }} />
        ))}
      </div>
      <div className="kova-memory-summary-status" aria-hidden="true">
        <span className="kova-loading-bar h-3 w-20" />
      </div>
    </MemorySummarySurface>
  );
}
