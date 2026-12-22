import { AppShell } from "@/components/AppShell";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { OperationalState } from "@/components/OperationalState";
import { parseAuditLogRows, type AuditLogRow } from "@/lib/audit-response.mjs";
import { listAuditLog } from "@/lib/audit.functions";
import { useUser } from "@/components/auth/ClerkSafe";
import { useTimeFormatPreference } from "@/hooks/use-time-format-preference";
import { formatDisplayDateTime } from "@/lib/time-format";
import { tidyActivitySummary } from "@/lib/activity-summary.mjs";

function AuditLogPage() {
  const { user, isLoaded } = useUser();
  const timeFormat = useTimeFormatPreference(user?.id ?? null, isLoaded);
  const fetchRows = useServerFn(listAuditLog);
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setFailed(false);
    try {
      const data = parseAuditLogRows(await fetchRows());
      if (currentRequest !== requestId.current) return;
      setRows(data);
    } catch {
      if (currentRequest !== requestId.current) return;
      setRows([]);
      setFailed(true);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [fetchRows]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell utilitiesInHeader>
      <main
        id="main-content"
        tabIndex={-1}
        data-ui-reference="chatgpt.workspace.activity"
        className="kova-tool-page mx-auto w-full max-w-3xl px-4 py-8"
      >
        <WorkspacePageHeader
          title="Activity"
          description="Recent actions KovaGPT performed on your connected accounts."
          actions={
            <Button
              variant="outline"
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh activity"
              className="inline-flex  items-center gap-2  border border-border   text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />{" "}
              Refresh
            </Button>
          }
        />

        {/* The shared header keeps an 8px gap; this restores the old 24px before the list. */}
        <div className="mt-4">
          {loading ? (
            <div role="status" aria-live="polite" className="text-sm text-muted-foreground">
              Loading activity…
            </div>
          ) : failed ? (
            <OperationalState
              state="unavailable"
              title="Activity unavailable"
              description="Your connected-account activity could not be loaded. Try again."
              onRetry={() => void load()}
            />
          ) : rows.length === 0 ? (
            <div className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              No connected-account activity yet. Connect Google from the Apps page to get started.
            </div>
          ) : (
            <ul
              className={
                "kova-tool-list " + "divide-y divide-border rounded-lg border border-border"
              }
            >
              {rows.map((row) => (
                <li key={row.id} className="flex items-start gap-3 px-4 py-3">
                  {row.status === "success" ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 text-green-500" aria-hidden />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 text-destructive" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm">
                      <span className="font-medium capitalize">{row.provider}</span>{" "}
                      <span className="text-muted-foreground">·</span>{" "}
                      <span className="capitalize">{row.action}</span>
                    </div>
                    {row.summary && (
                      <div className="line-clamp-2 break-words text-sm text-muted-foreground">
                        {tidyActivitySummary(row.summary)}
                      </div>
                    )}
                  </div>
                  <time
                    dateTime={row.created_at}
                    className="shrink-0 text-xs text-muted-foreground"
                  >
                    {formatDisplayDateTime(row.created_at, timeFormat)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </AppShell>
  );
}

function AuditLogErrorComponent({ reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  return (
    <AppShell>
      <main
        id="main-content"
        tabIndex={-1}
        data-ui-reference="chatgpt.workspace.activity"
        className="kova-tool-page mx-auto max-w-md p-8"
      >
        <OperationalState
          state="unavailable"
          title="Activity unavailable"
          description="The Activity page could not be loaded. Try again."
          onRetry={() => {
            void router.invalidate();
            reset();
          }}
        />
      </main>
    </AppShell>
  );
}

export const Route = createFileRoute("/audit-log")({
  head: () => ({
    meta: [
      { title: "KovaGPT Activity" },
      { name: "description", content: "Recent connected-account actions performed by KovaGPT." },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AuditLogPage,
  errorComponent: AuditLogErrorComponent,
});
