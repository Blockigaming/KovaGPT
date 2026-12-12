import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  organizationRequest,
  OrganizationRequestError,
  type EnterpriseOrganizationScope,
} from "@/lib/organization-client";

type ResourceKind = "knowledge" | "agent" | "resource" | "assistant";
type ResourceSummary = { id: string; title: string; revision: number };
type Resource = ResourceSummary & { content: string };
type Collection = {
  resources: ResourceSummary[];
  canEdit: boolean;
  canUpload?: boolean;
  textStorageBytes?: number;
  storageLimitBytes?: number | null;
};
const labels: Record<ResourceKind, string> = {
  knowledge: "Company knowledge",
  agent: "Workspace agents",
  resource: "Shared resources",
  assistant: "Custom assistants",
};

function message(error: unknown) {
  if (error instanceof OrganizationRequestError) {
    if (error.code === "enterprise_upload_allowance_exhausted")
      return "The workspace has reached its negotiated upload allowance.";
    if (error.code === "enterprise_workspace_agent_limit")
      return "This workspace has reached its negotiated agent limit.";
    if (error.code === "enterprise_resource_storage_limit")
      return "The workspace has reached its negotiated storage limit. Remove or shorten an entry.";
    if (error.status === 409)
      return "The collection is full or this resource has changed. Reload before editing.";
    if (error.status === 403) return "This workspace no longer permits access to this resource.";
    if (error.status === 404) return "This resource was removed. Reload the collection.";
  }
  return "The workspace request could not be confirmed.";
}

function ResourceCollection({
  userId,
  organizationId,
  kind,
}: {
  userId: string;
  organizationId: string;
  kind: ResourceKind;
}) {
  const fieldId = useId();
  const [collection, setCollection] = useState<Collection | null>(null);
  const [picked, setPicked] = useState<Resource | null>(null);
  const [mode, setMode] = useState<"view" | "create" | "update" | "delete">("view");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scope = useRef(new AbortController());
  const path = "/api/enterprise/resources";
  const resourcePath = `${path}?organizationId=${organizationId}&kind=${kind}`;

  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const result = await organizationRequest<Collection>(userId, resourcePath, signal);
        if (!signal.aborted) setCollection(result);
      } catch (cause) {
        if (!signal.aborted) setError(message(cause));
      }
    },
    [resourcePath, userId],
  );

  useEffect(() => {
    const active = new AbortController();
    scope.current = active;
    void load(active.signal);
    return () => active.abort();
  }, [load]);

  async function read(id: string) {
    const active = scope.current.signal;
    setBusy(true);
    setError("");
    setPicked(null);
    setMode("view");
    try {
      const result = await organizationRequest<Resource>(
        userId,
        `${resourcePath}&id=${id}`,
        active,
      );
      if (!active.aborted) setPicked(result);
    } catch (cause) {
      if (!active.aborted) setError(message(cause));
    } finally {
      if (!active.aborted) setBusy(false);
    }
  }

  async function save() {
    if (busy || mode === "view" || (mode !== "create" && !picked)) return;
    const active = scope.current.signal;
    setBusy(true);
    setError("");
    try {
      const result = await organizationRequest<{ id: string }>(userId, path, active, {
        organizationId,
        kind,
        operation: mode,
        ...(mode !== "create" && picked ? { id: picked.id, revision: picked.revision } : {}),
        ...(mode !== "delete" ? { title, content } : {}),
      });
      if (active.aborted) return;
      await load(active);
      if (mode !== "delete") await read(result.id);
      else {
        setPicked(null);
        setMode("view");
      }
    } catch (cause) {
      if (!active.aborted) setError(message(cause));
    } finally {
      if (!active.aborted) setBusy(false);
    }
  }

  async function upload(file: File) {
    if (busy || !collection?.canUpload || kind === "agent" || kind === "assistant") return;
    const active = scope.current.signal;
    setBusy(true);
    setError("");
    try {
      if (
        file.size < 1 ||
        file.size > 48000 ||
        !/\.(?:txt|md|csv|json|log|xml|yaml|yml)$/i.test(file.name)
      )
        throw new Error("Choose a supported UTF-8 text file no larger than 48 KB.");
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!content.trim() || [...content].length > 12000 || content.includes("\0"))
        throw new Error("The text file must contain 1–12,000 characters.");
      active.throwIfAborted();
      const result = await organizationRequest<{ id: string }>(userId, path, active, {
        organizationId,
        kind,
        operation: "upload",
        requestId: crypto.randomUUID(),
        title: [...file.name.trim()].slice(0, 120).join(""),
        content,
      });
      if (active.aborted) return;
      await load(active);
      await read(result.id);
    } catch (cause) {
      if (!active.aborted)
        setError(
          cause instanceof OrganizationRequestError
            ? message(cause)
            : cause instanceof Error
              ? cause.message
              : "The upload could not be confirmed.",
        );
    } finally {
      if (!active.aborted) setBusy(false);
    }
  }

  return (
    <section aria-label={labels[kind]} className="kova-tool-panel space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{labels[kind]}</h2>
        <div className="flex flex-wrap gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              setError("");
              void load(scope.current.signal);
            }}
          >
            Reload
          </Button>
          {collection?.canUpload && kind !== "agent" && kind !== "assistant" && (
            <label className="grid gap-1 text-xs">
              Upload text file
              <Input
                type="file"
                accept=".txt,.md,.csv,.json,.log,.xml,.yaml,.yml"
                disabled={busy}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void upload(file);
                }}
              />
            </label>
          )}
          {collection?.canEdit && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setPicked(null);
                setTitle("");
                setContent("");
                setMode("create");
              }}
            >
              Add
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!collection && !error && (
        <p role="status" className="text-sm">
          Loading resources…
        </p>
      )}
      {collection &&
        typeof collection.textStorageBytes === "number" &&
        typeof collection.storageLimitBytes === "number" && (
          <p className="text-sm text-muted-foreground">
            Workspace text storage: {collection.textStorageBytes.toLocaleString()} of{" "}
            {collection.storageLimitBytes.toLocaleString()} bytes used
          </p>
        )}
      {collection && !collection.resources.length && (
        <p className="text-sm text-muted-foreground">No entries yet.</p>
      )}
      {!!collection?.resources.length && (
        <ul className="divide-y">
          {collection.resources.map((resource) => (
            <li key={resource.id}>
              <button
                type="button"
                className="block w-full break-words py-2 text-start text-sm hover:underline"
                disabled={busy}
                aria-pressed={picked?.id === resource.id}
                onClick={() => void read(resource.id)}
              >
                {resource.title}
              </button>
            </li>
          ))}
        </ul>
      )}
      {picked && mode === "view" && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="break-words font-medium">{picked.title}</h3>
          <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">
            {picked.content}
          </p>
          {collection?.canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy}
                variant="outline"
                onClick={() => {
                  setTitle(picked.title);
                  setContent(picked.content);
                  setMode("update");
                }}
              >
                Edit
              </Button>
              <Button size="sm" disabled={busy} variant="outline" onClick={() => setMode("delete")}>
                Remove
              </Button>
            </div>
          )}
        </div>
      )}
      {(mode === "create" || mode === "update") && (
        <form
          className="grid gap-2 border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label htmlFor={`${fieldId}-title`} className="text-sm">
            Title
          </label>
          <Input
            id={`${fieldId}-title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            required
            disabled={busy}
          />
          <label htmlFor={`${fieldId}-content`} className="text-sm">
            {kind === "agent" || kind === "assistant" ? "Assistant instructions" : "Content"}
          </label>
          <textarea
            id={`${fieldId}-content`}
            className="min-h-28 rounded-md border bg-background px-3 py-2 text-sm"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={12000}
            required
            disabled={busy}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !title.trim() || !content.trim()}>
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setMode("view")}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {mode === "delete" && picked && (
        <div className="space-y-2 border-t pt-3">
          <p className="break-words text-sm">Remove “{picked.title}” from the workspace?</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" disabled={busy} onClick={() => void save()}>
              Remove resource
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setMode("view")}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

export function EnterpriseWorkspaceResources({
  userId,
  scope,
}: {
  userId: string;
  scope: EnterpriseOrganizationScope;
}) {
  const kinds: ResourceKind[] = [];
  if (scope.canKnowledge) kinds.push("knowledge");
  if (scope.canAgents) kinds.push("agent");
  if (scope.canResources) kinds.push("resource");
  if (scope.canAssistants) kinds.push("assistant");
  return kinds.map((kind) => (
    <ResourceCollection
      key={`${scope.id}:${kind}`}
      userId={userId}
      organizationId={scope.id}
      kind={kind}
    />
  ));
}
