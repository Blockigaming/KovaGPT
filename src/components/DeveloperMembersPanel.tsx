import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";

type MemberRole = "viewer" | "project_manager";
type Member = {
  account_id: string;
  role: MemberRole;
  state: "invited" | "active";
  expires_at: string;
};
type Membership = Member & { name: string; projects: { id: string; name: string }[] };
type Directory = {
  enabled?: boolean;
  roster: (Member & { user_id: string })[];
  memberships: Membership[];
};

export function DeveloperMembersPanel({ userId, account }: { userId: string; account: string }) {
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState("");
  const [projectId, setProjectId] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setDirectory(null);
    void (async () => {
      try {
        const response = await fetchWithTimeoutAuthenticated("/api/developer/console?members=1", {
          headers: { "X-Kova-Expected-User": userId },
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message ?? "Could not load members.");
        if (!controller.signal.aborted) setDirectory(data);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : "Could not load members.");
      }
    })();
    return () => controller.abort();
  }, [userId, revision]);
  const change = async (action: string, input: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetchWithTimeoutAuthenticated("/api/developer/console", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Kova-Expected-User": userId },
        body: JSON.stringify({ ...input, operation: "manage_members", action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Could not save membership.");
      setRevision((n) => n + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save membership.");
    } finally {
      setBusy(false);
    }
  };
  if (directory?.enabled === false) return null;
  const active = directory?.memberships.find(
    (m) => m.account_id === selected && m.state === "active",
  );
  const project = active?.projects.find((p) => p.id === projectId);
  return (
    <section className="space-y-4 border-b border-border pb-6">
      <h2 className="font-semibold">Organization members</h2>
      <p className="text-sm text-muted-foreground">
        Share your account ID privately with an organization owner to receive an invitation:{" "}
        <span className="break-all">{userId}</span>. Members cannot spend credits, manage keys or
        read private API data.
      </p>
      {error && <p role="alert">{error}</p>}
      {!directory && <p role="status">Loading memberships…</p>}
      {directory && account && (
        <>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void change("invite", {
                accountId: account,
                userId: form.get("userId"),
                role: form.get("role"),
              });
            }}
          >
            <label className="min-w-0 flex-1">
              Invite account ID
              <Input name="userId" required maxLength={36} disabled={busy} />
            </label>
            <label>
              Role
              <select name="role" className="block rounded-md bg-background p-2" disabled={busy}>
                <option value="viewer">Viewer</option>
                <option value="project_manager">Project manager</option>
              </select>
            </label>
            <Button type="submit" disabled={busy}>
              Invite
            </Button>
          </form>
          {directory.roster
            .filter((m) => m.account_id === account)
            .map((m) => (
              <div key={m.user_id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 break-all">
                  {m.user_id} · {m.state}
                </span>
                <select
                  aria-label={`Role for ${m.user_id}`}
                  className="rounded-md bg-background p-2"
                  value={m.role}
                  disabled={busy || m.state !== "active"}
                  onChange={(event) =>
                    void change("set_role", {
                      accountId: account,
                      userId: m.user_id,
                      role: event.target.value,
                    })
                  }
                >
                  <option value="viewer">Viewer</option>
                  <option value="project_manager">Project manager</option>
                </select>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Remove this member or invitation?"))
                      void change("remove", { accountId: account, userId: m.user_id });
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
        </>
      )}
      {directory?.memberships.map((m) => (
        <div key={m.account_id} className="flex flex-wrap items-center gap-2">
          <span>
            {m.name} · {m.role} · {m.state}
          </span>
          {m.state === "invited" ? (
            <>
              <Button
                disabled={busy}
                onClick={() => void change("accept", { accountId: m.account_id })}
              >
                Accept
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void change("decline", { accountId: m.account_id })}
              >
                Decline
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setSelected(m.account_id);
                  setProjectId("");
                }}
              >
                View projects
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Leave this organization?"))
                    void change("leave", { accountId: m.account_id });
                }}
              >
                Leave
              </Button>
            </>
          )}
        </div>
      ))}
      {active && (
        <div className="space-y-2">
          <h3>{active.name} projects</h3>
          <select
            aria-label="Member project"
            className="max-w-full rounded-md bg-background p-2"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">Select project</option>
            {active.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {project && active.role === "project_manager" && (
            <form
              key={project.id + project.name}
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void change("rename_member_project", {
                  accountId: active.account_id,
                  projectId: project.id,
                  name: new FormData(event.currentTarget).get("name"),
                });
              }}
            >
              <label>
                Project name
                <Input
                  name="name"
                  required
                  maxLength={80}
                  defaultValue={project.name}
                  disabled={busy}
                />
              </label>
              <Button type="submit" disabled={busy}>
                Save name
              </Button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
