import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { organizationRequest, organizationErrorMessage } from "@/lib/organization-client";
import { originalLibraryHeaders } from "@/lib/library-original-client";
import { ORIGINAL_DOCUMENT_MIMES } from "@/lib/library-original-policy.mjs";
import { extractDocumentFile } from "@/lib/document-extraction/client";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";

type StoredFile = {
  id: string;
  generation: string;
  file_name: string;
  size_bytes: number;
  state: string;
};
type PendingFile = { file: File; id: string; requestId: string; text?: string };
export function EnterpriseWorkspaceFiles({
  userId,
  organizationId,
}: {
  userId: string;
  organizationId: string;
}) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [bytes, setBytes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<PendingFile | null>(null);
  const lifetime = useRef(new AbortController());
  const base = `/api/enterprise/resources?kind=file&organizationId=${organizationId}`;
  const load = useCallback(
    async (signal: AbortSignal) => {
      const result = await organizationRequest<{ files: StoredFile[]; storageBytes: number }>(
        userId,
        `${base}&operation=list`,
        signal,
      );
      if (!signal.aborted) {
        setFiles(result.files);
        setBytes(result.storageBytes);
      }
    },
    [base, userId],
  );
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void load(controller.signal).catch((cause) => {
      if (!controller.signal.aborted) setError(organizationErrorMessage(cause));
    });
    return () => controller.abort();
  }, [load]);

  async function upload(entry: PendingFile) {
    const signal = lifetime.current.signal;
    if (busy || signal.aborted) return;
    setPending(entry);
    setBusy(true);
    setError("");
    try {
      const extension = entry.file.name.split(".").at(-1)?.toLowerCase() ?? "";
      const mime = ORIGINAL_DOCUMENT_MIMES[extension];
      if (!mime || entry.file.size > 10 * 1024 * 1024)
        throw new Error("Choose a PDF, DOCX, XLSX, or PPTX file up to 10 MB.");
      const content = entry.text ?? (await extractDocumentFile(entry.file, signal)).text;
      entry.text = content;
      const form = new FormData();
      form.set("file", new Blob([entry.file], { type: mime }), entry.file.name);
      form.set("text", content);
      const response = await fetch(
        `${base}&operation=upload&id=${entry.id}&requestId=${entry.requestId}`,
        {
          method: "POST",
          headers: await originalLibraryHeaders(userId, signal),
          body: form,
          signal: AbortSignal.any([signal, AbortSignal.timeout(50_000)]),
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
        },
      );
      if (!response.ok) {
        const value = await response.json().catch(() => null);
        throw new Error(
          response.status === 429
            ? "The workspace storage or upload allowance has been reached."
            : (value?.error ?? "The upload could not be confirmed. Retry the same file."),
        );
      }
      if (!signal.aborted) setPending(null);
      await load(signal);
    } catch (cause) {
      if (!signal.aborted)
        setError(cause instanceof Error ? cause.message : "The upload could not be confirmed.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function act(file: StoredFile, operation: "download" | "delete") {
    const signal = lifetime.current.signal;
    if (busy || signal.aborted) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `${base}&operation=${operation}&id=${file.id}&generation=${file.generation}`,
        {
          method: operation === "delete" ? "POST" : "GET",
          headers: await originalLibraryHeaders(userId, signal),
          signal: AbortSignal.any([signal, AbortSignal.timeout(50_000)]),
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
        },
      );
      if (!response.ok)
        throw new Error("The workspace file request could not be confirmed. Refresh and retry.");
      if (operation === "download") {
        const value = await readResponseBytesBounded(response, 10 * 1024 * 1024, {
          signal,
          timeoutMs: 15_000,
        });
        signal.throwIfAborted();
        const url = URL.createObjectURL(
          new Blob([value as BlobPart], {
            type: response.headers.get("content-type") ?? "application/octet-stream",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = file.file_name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else await load(signal);
    } catch (cause) {
      if (!signal.aborted)
        setError(cause instanceof Error ? cause.message : "The file request failed.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <section
      className="kova-tool-panel space-y-3 rounded-xl border p-4"
      aria-label="Enterprise workspace files"
    >
      <h2 className="font-semibold">Workspace files</h2>
      <p className="text-sm text-muted-foreground">
        Original documents are private to this workspace. Files and extracted text use its storage
        allowance. Select a saved file in workspace chat to use its extracted text.
      </p>
      <p className="text-sm">{bytes.toLocaleString()} bytes stored</p>
      <label className="grid gap-1 text-sm">
        Upload document
        <Input
          type="file"
          accept=".pdf,.docx,.xlsx,.pptx"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file)
              void upload({ file, id: crypto.randomUUID(), requestId: crypto.randomUUID() });
          }}
        />
      </label>
      {pending && (
        <Button variant="outline" disabled={busy} onClick={() => void upload(pending)}>
          Retry {pending.file.name}
        </Button>
      )}
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          void load(lifetime.current.signal).catch((cause) =>
            setError(organizationErrorMessage(cause)),
          )
        }
      >
        Refresh files
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!files.length && <p className="text-sm text-muted-foreground">No documents saved.</p>}
      <ul className="divide-y">
        {files.map((file) => (
          <li key={file.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1 break-words">
              {file.file_name} · {file.size_bytes.toLocaleString()} bytes
              {file.state !== "ready" ? " · Incomplete upload" : ""}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || file.state !== "ready"}
              onClick={() => void act(file, "download")}
            >
              Download
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void act(file, "delete")}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
