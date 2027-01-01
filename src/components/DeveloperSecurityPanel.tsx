import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";

type Policy = { days: number; paused: boolean; retentionDays?: number };
type Settings = {
  enabled?: boolean;
  retentionEnabled?: boolean;
  organization: Policy;
  project: Policy | null;
  events: { id: string; event_type: string; created_at: string; result: string }[];
};
export function DeveloperSecurityPanel({
  userId,
  account,
  project,
}: {
  userId: string;
  account: string;
  project: string;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setSettings(null);
    const params = new URLSearchParams({ securityAccount: account, securityPage: String(page) });
    if (project) params.set("securityProject", project);
    void (async () => {
      try {
        const response = await fetchWithTimeoutAuthenticated(`/api/developer/console?${params}`, {
          headers: { "X-Kova-Expected-User": userId },
          signal: controller.signal,
        });
        const value = await response.json();
        if (!response.ok)
          throw new Error(value.error?.message ?? "Could not load security settings.");
        if (!controller.signal.aborted) setSettings(value);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : "Could not load security settings.");
      }
    })();
    return () => controller.abort();
  }, [userId, account, project, page, revision]);
  async function save(
    policy: { days: number; paused?: boolean },
    projectId: string | null,
    retention = false,
  ) {
    setBusy(true);
    setError("");
    try {
      const response = await fetchWithTimeoutAuthenticated("/api/developer/console", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Kova-Expected-User": userId },
        body: JSON.stringify({
          operation: retention ? "set_content_retention" : "set_security_policy",
          accountId: account,
          projectId,
          ...policy,
        }),
      });
      const value = await response.json();
      if (!response.ok)
        throw new Error(value.error?.message ?? "Could not save security settings.");
      setRevision((n) => n + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save security settings.");
    } finally {
      setBusy(false);
    }
  }
  if (settings?.enabled === false) return null;
  return (
    <article className="space-y-4 border-b border-border pb-6">
      <h2 className="font-semibold">Credential security policies</h2>
      <p className="text-sm text-muted-foreground">
        The stricter organization and project policy applies to new or extended credentials.
        Existing keys are not revoked by these settings; revoke them separately in API keys.
      </p>
      {error && <p role="alert">{error}</p>}
      {!settings && !error && <p role="status">Loading security settings…</p>}
      {settings &&
        (
          [
            { label: "Organization", policy: settings.organization, id: null },
            { label: "Selected project", policy: settings.project, id: project },
          ] as const
        ).map(
          ({ label, policy, id }) =>
            policy && (
              <form
                key={`${label}:${revision}:${policy.days}:${policy.paused}`}
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void save({ days: Number(form.get("days")), paused: form.has("paused") }, id);
                }}
              >
                <h3 className="text-sm font-medium">{label}</h3>
                <label className="block text-sm">
                  Maximum key lifetime (days)
                  <Input
                    name="days"
                    type="number"
                    min={1}
                    max={90}
                    step={1}
                    required
                    defaultValue={policy.days}
                    disabled={busy}
                  />
                </label>
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="paused"
                    defaultChecked={policy.paused}
                    disabled={busy}
                  />{" "}
                  Pause new key issuance and rotation
                </label>
                <Button type="submit" disabled={busy}>
                  Save policy
                </Button>
              </form>
            ),
        )}
      {settings?.retentionEnabled && (
        <section className="space-y-3">
          <h3 className="font-medium">Content retention</h3>
          <p className="text-sm text-muted-foreground">
            Applies to new files, conversations and vector stores only. The shorter organization or
            project period wins. Existing expiry dates, financial records, audit records and other
            resource lifetimes are unchanged.
          </p>
          {(
            [
              { label: "Organization", policy: settings.organization, id: null },
              { label: "Selected project", policy: settings.project, id: project },
            ] as const
          ).map(
            ({ label, policy, id }) =>
              policy?.retentionDays !== undefined && (
                <form
                  key={`${label}:${revision}:${policy.retentionDays}`}
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save(
                      { days: Number(new FormData(event.currentTarget).get("days")) },
                      id,
                      true,
                    );
                  }}
                >
                  <label className="block text-sm">
                    {label} retention (days)
                    <Input
                      name="days"
                      type="number"
                      min={1}
                      max={30}
                      step={1}
                      required
                      defaultValue={policy.retentionDays}
                      disabled={busy}
                    />
                  </label>
                  <Button type="submit" disabled={busy}>
                    Save retention
                  </Button>
                </form>
              ),
          )}
        </section>
      )}
      {settings && (
        <>
          <h3 className="font-medium">Developer audit history (all your organizations)</h3>
          <p className="text-sm text-muted-foreground">
            Redacted event types, dates and outcomes only. No credentials, request content or member
            identifiers.
          </p>
          <ul className="divide-y divide-border">
            {settings.events.slice(0, 25).map((event) => (
              <li key={event.id} className="py-2 text-sm break-words">
                {event.event_type.replace(/^developer_/, "").replaceAll("_", " ")} · {event.result}{" "}
                · {new Date(event.created_at).toLocaleString()}
              </li>
            ))}
          </ul>
          {!settings.events.length && <p className="text-sm">No audit events.</p>}
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={!page || busy}
              onClick={() => setPage((n) => n - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={settings.events.length <= 25 || page >= 1000 || busy}
              onClick={() => setPage((n) => n + 1)}
            >
              Next
            </Button>
          </div>
        </>
      )}
    </article>
  );
}
