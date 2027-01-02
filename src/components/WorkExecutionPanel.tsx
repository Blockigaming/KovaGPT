import { Textarea } from "@/components/ui/textarea";
import { WorkQuestionCard } from "@/components/WorkQuestionCard";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchablePicker } from "@/components/ui/searchable-picker";
import type {
  WorkModelMode,
  WorkModelOption,
  WorkReasoningEffort,
} from "@/lib/work-model-policy.mjs";
import { createWorkViewLifetime } from "@/lib/work-view-lifetime.mjs";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
const WorkBrowserPanel = lazy(() =>
  import("@/components/WorkBrowserPanel").then((module) => ({ default: module.WorkBrowserPanel })),
);
import { useServerFn } from "@tanstack/react-start";
import { listProjects, type ProjectSummary } from "@/lib/projects.functions";
import { requestWorkSync } from "@/lib/work-sync-client";
import { originalLibraryHeaders } from "@/lib/library-original-client";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { WORK_TERMINAL, type WorkRun } from "@/lib/work-execution-protocol.mjs";
import { resolveKovaModelAlias } from "@/lib/ai/kova-model-migration.mjs";

type Snapshot = {
  readiness: { available: boolean; reason: string | null; modelOptions?: WorkModelOption[] };
  runs: WorkRun[];
  nextCursor: string | null;
};
type WorkspaceOutput = {
  id: string;
  fileName: string;
  state: "pending" | "ready" | "deleting";
  bytes: number;
};
export function WorkExecutionPanel({
  ownerId,
  organizationId,
  initialObjective = "",
  source = "work",
  session = null,
}: {
  ownerId: string;
  organizationId?: string;
  initialObjective?: string;
  source?: "chat" | "work";
  session?: { id: string; revision: number } | null;
}) {
  const [cleared, setCleared] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [objective, setObjective] = useState(initialObjective);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectId, setProjectId] = useState("");
  const [mode, setMode] = useState<WorkModelMode>("normal");
  const [reasoningEffort, setReasoningEffort] = useState<WorkReasoningEffort | null>(null);
  const fetchProjects = useServerFn(listProjects);
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [removedOutputs, setRemovedOutputs] = useState<string[]>([]);
  const [workspaceOutputs, setWorkspaceOutputs] = useState<{
    runId: string;
    outputs: WorkspaceOutput[];
  } | null>(null);
  const lifetime = useRef<AbortController | null>(null);
  const requestVersion = useRef(0);
  const load = useCallback(
    async (before?: string) => {
      const signal = lifetime.current?.signal;
      if (!signal || signal.aborted) return;
      const version = ++requestVersion.current;
      try {
        const params = new URLSearchParams();
        if (before) params.set("before", before);
        if (organizationId) params.set("organizationId", organizationId);
        const result = (await requestWorkSync(
          ownerId,
          `/api/work/execution${params.size ? `?${params}` : ""}`,
          signal,
        )) as Snapshot;
        if (signal.aborted || version !== requestVersion.current) return;
        if (
          !result.readiness ||
          !Array.isArray(result.runs) ||
          result.runs.some((run) => run.ownerId !== ownerId)
        )
          throw new Error("invalid_snapshot");
        setSnapshot((previous) =>
          before && previous
            ? {
                ...result,
                runs: [
                  ...previous.runs,
                  ...result.runs.filter((run) => !previous.runs.some((old) => old.id === run.id)),
                ],
              }
            : result,
        );
        setError(null);
      } catch {
        if (!signal.aborted && version === requestVersion.current)
          setError("Work history is temporarily unavailable. Your saved plans remain available.");
      }
    },
    [ownerId, organizationId],
  );
  useEffect(() => {
    const view = createWorkViewLifetime(ownerId, () => {
      setCleared(true);
      setSnapshot(null);
      setObjective("");
      setProjects([]);
      setProjectId("");
      setMode("normal");
      setReasoningEffort(null);
      setSelected(null);
      setText("");
      setPending(null);
      setRemovedOutputs([]);
      setWorkspaceOutputs(null);
      setError(null);
      setBusy(false);
    });
    const controller = view.controller;
    lifetime.current = controller;
    void load();
    if (!organizationId)
      void fetchProjects()
        .then((items) => {
          if (!controller.signal.aborted)
            setProjects(
              items.filter(
                (item) => ["owner", "editor"].includes(item.role) && !item.deletion_requested_at,
              ),
            );
        })
        .catch(() => undefined);
    return () => {
      view.dispose();
    };
  }, [load, fetchProjects, ownerId, reloadVersion, organizationId]);
  async function send(body: Record<string, unknown>) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    setBusy(true);
    setPending(body);
    setError(null);
    try {
      const scopedBody =
        body.operation === "submit" && organizationId
          ? { ...body, input: { ...(body.input as Record<string, unknown>), organizationId } }
          : body;
      const result = (await requestWorkSync(
        ownerId,
        "/api/work/execution",
        signal,
        scopedBody,
      )) as {
        state: WorkRun;
      };
      if (signal.aborted) return;
      if (result.state?.ownerId !== ownerId) throw new Error("invalid_snapshot");
      setPending(null);
      setSelected(result.state.id);
      setText("");
      await load();
    } catch (cause) {
      if (signal.aborted) return;
      const status = (cause as { status?: number }).status;
      if (status && [400, 403, 404, 409].includes(status)) {
        setPending(null);
        await load();
        setError("The action could not be applied. Review the current run before trying again.");
      } else setError("The action is not confirmed. Retry it to safely check the same request.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function removeOutput(id: string) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    setBusy(true);
    setError(null);
    try {
      await requestWorkSync(
        ownerId,
        `/api/work/output?id=${encodeURIComponent(id)}&operation=delete`,
        signal,
        {},
      );
      if (!signal.aborted) setRemovedOutputs((ids) => [...new Set([...ids, id])]);
    } catch {
      if (!signal.aborted) setError("The result could not be removed. Retry to confirm deletion.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function downloadOutput(id: string) {
    const viewSignal = lifetime.current?.signal;
    if (!viewSignal || viewSignal.aborted) return;
    const signal = AbortSignal.any([viewSignal, AbortSignal.timeout(50000)]);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/work/output?id=${encodeURIComponent(id)}&download=1`, {
        headers: await originalLibraryHeaders(ownerId, signal),
        signal,
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("work_output_unavailable");
      const bytes = await readResponseBytesBounded(response, 10 * 1024 * 1024, {
        signal,
        timeoutMs: 30000,
      });
      if (signal.aborted) return;
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], {
          type: response.headers.get("Content-Type") ?? "application/octet-stream",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const encodedName = /filename\*=UTF-8''([^;\s]+)/iu.exec(disposition)?.[1];
      let fileName = /filename="([^"\\\r\n]{1,200})"/u.exec(disposition)?.[1];
      if (encodedName) {
        try {
          fileName = decodeURIComponent(encodedName);
        } catch {
          /* Keep the bounded fallback for an invalid filename. */
        }
      }
      link.download =
        fileName &&
        fileName.length <= 200 &&
        !/[\\/]/u.test(fileName) &&
        !Array.from(fileName).some(
          (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        )
          ? fileName
          : `work-${id}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (!viewSignal.aborted)
        setError("The result is unavailable. Refresh your workspace access and retry.");
    } finally {
      if (!viewSignal.aborted) setBusy(false);
    }
  }
  const run = snapshot?.runs.find((item) => item.id === selected);
  useEffect(() => {
    if (!run?.request.organizationId || !lifetime.current) {
      setWorkspaceOutputs(null);
      return;
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, lifetime.current.signal]);
    void requestWorkSync(ownerId, `/api/work/output?runId=${encodeURIComponent(run.id)}`, signal)
      .then((value) => {
        const outputs = (value as { outputs?: WorkspaceOutput[] }).outputs;
        if (signal.aborted) return;
        if (
          !Array.isArray(outputs) ||
          outputs.some((item) => !item.id || !["pending", "ready", "deleting"].includes(item.state))
        )
          throw new Error("work_output_response_invalid");
        setWorkspaceOutputs({ runId: run.id, outputs });
      })
      .catch(() => {
        if (!signal.aborted)
          setError("Workspace result details are unavailable. Refresh to retry.");
      });
    return () => controller.abort();
  }, [run, ownerId]);
  const modelOptions = snapshot?.readiness.modelOptions ?? [];
  const selectedModel = modelOptions.find((item) => item.mode === mode);
  const selectedSupported =
    selectedModel?.available === true &&
    (reasoningEffort === null || selectedModel.reasoningEfforts.includes(reasoningEffort));
  const available = snapshot?.readiness.available === true && selectedSupported;
  // A reason every mode shares (such as the plan needed for Work) is said once, in the status line.
  const sharedReason =
    modelOptions.length > 0 && modelOptions.every((item) => item.reason === modelOptions[0].reason)
      ? modelOptions[0].reason
      : null;
  const locked = busy || Boolean(pending);
  const command = (value: Record<string, unknown>) =>
    run &&
    void send({
      operation: "control",
      runId: run.id,
      mutationId: crypto.randomUUID(),
      expectedRevision: run.revision,
      command: value,
    });
  if (cleared)
    return (
      <section className="mb-4 rounded-xl border bg-card p-4" aria-label="Work execution">
        <p>Work controls were cleared on this device.</p>
        <Button
          variant="link"
          type="button"
          className="mt-2 text-sm underline"
          onClick={() => {
            setCleared(false);
            setReloadVersion((value) => value + 1);
          }}
        >
          Reload Work controls
        </Button>
      </section>
    );
  return (
    <section className="mb-4 rounded-xl border bg-card p-4" aria-label="Work execution">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Run prepared work</h2>
        <Button
          variant="outline"
          className="border border-border text-sm"
          disabled={locked}
          onClick={() => void load()}
        >
          Refresh execution status
        </Button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground" role="status">
        {available
          ? "A connected runner is available. Review each consequential action before it runs."
          : selectedModel?.reason ||
            snapshot?.readiness.reason ||
            "Checking execution availability. You can prepare a plan while this loads."}
      </p>
      <label className="mt-3 block text-sm">
        Objective
        <Textarea
          className="mt-1 block min-h-20 w-full border bg-background"
          maxLength={12000}
          value={objective}
          disabled={locked}
          onChange={(event) => setObjective(event.target.value)}
        />
      </label>
      {organizationId ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Results are saved privately in this workspace.
        </p>
      ) : (
        <label className="mt-2 block text-sm">
          Save output files in Project
          <SearchablePicker
            className="mt-1 flex min-h-11 w-full max-w-full rounded-lg border bg-background px-3 py-2 text-base sm:text-sm"
            value={projectId}
            disabled={locked}
            onValueChange={setProjectId}
            placeholder="Choose a Project"
            searchLabel="Search projects"
            options={projects.map((project) => ({ value: project.id, label: project.name }))}
          />
        </label>
      )}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Work model mode
          <Select
            value={mode}
            disabled={locked || !modelOptions.length}
            onValueChange={(value) => {
              setMode(value as WorkModelMode);
              setReasoningEffort(null);
            }}
          >
            <SelectTrigger aria-label="Work model mode" className="mt-1 text-base sm:text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="item-aligned">
              {!modelOptions.length && (
                <SelectItem value="normal">Normal · configuration unavailable</SelectItem>
              )}
              {modelOptions.map((option) => (
                <SelectItem key={option.mode} value={option.mode} disabled={!option.available}>
                  {option.label} ·{" "}
                  {resolveKovaModelAlias(option.model)?.name ?? option.model ?? "unconfigured"}
                  {option.reason && option.reason !== sharedReason ? ` · ${option.reason}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="text-sm">
          Reasoning effort
          <Select
            value={reasoningEffort ?? "default"}
            disabled={locked || !selectedModel?.available || !selectedModel.reasoningEfforts.length}
            onValueChange={(value) =>
              setReasoningEffort(value === "default" ? null : (value as WorkReasoningEffort))
            }
          >
            <SelectTrigger aria-label="Reasoning effort" className="mt-1 text-base sm:text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="item-aligned">
              <SelectItem value="default">Automatic</SelectItem>
              {selectedModel?.reasoningEfforts.map((effort) => (
                <SelectItem key={effort} value={effort}>
                  {effort === "none" ? "No reasoning" : effort}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Reasoning effort can affect response time and token use.
        {reasoningEffort !== null && !selectedSupported
          ? " This reasoning choice is no longer available. Review the current options."
          : ""}
      </p>
      <Button
        variant="outline"
        className="mt-2 border text-sm disabled:opacity-50"
        disabled={!available || locked || !objective.trim() || (!organizationId && !projectId)}
        onClick={() =>
          void send({
            operation: "submit",
            input: {
              mutationId: crypto.randomUUID(),
              objective,
              mode,
              reasoningEffort,
              source,
              sessionId: session?.id ?? null,
              sessionRevision: session?.revision ?? null,
              projectId: organizationId ? null : projectId,
            },
          })
        }
      >
        Start work
      </Button>
      {error && (
        <p className="mt-2 text-sm" role="alert">
          {error}
        </p>
      )}
      {pending && !busy && (
        <Button
          variant="link"
          className="mt-2 text-sm underline"
          onClick={() => void send(pending)}
        >
          Retry unconfirmed action
        </Button>
      )}
      {Boolean(snapshot?.runs.length) && (
        <label className="mt-4 block text-sm">
          Execution history
          {/* Keep choices inside the viewport when sync feedback moves this trigger. */}
          <SearchablePicker
            className="mt-1 flex min-h-11 w-full max-w-full rounded-lg border bg-background px-3 py-2 text-base sm:text-sm"
            position="item-aligned"
            value={selected ?? ""}
            onValueChange={(value) => {
              setSelected(value);
              setText("");
            }}
            placeholder="Choose a run"
            searchLabel="Search executions"
            options={snapshot!.runs.map((item) => ({
              value: item.id,
              label: `${item.request.objective.slice(0, 70)} · ${item.status.replaceAll("_", " ")}`,
            }))}
          />
        </label>
      )}
      {snapshot?.nextCursor && (
        <Button
          variant="link"
          className="mt-2 text-sm underline"
          disabled={locked}
          onClick={() => void load(snapshot.nextCursor!)}
        >
          Load older executions
        </Button>
      )}
      {run && (
        <div className="mt-4 space-y-3 border-t pt-3">
          {!WORK_TERMINAL.includes(run.status) && (
            <Suspense fallback={null}>
              <WorkBrowserPanel key={`${ownerId}:${run.id}`} ownerId={ownerId} run={run} />
            </Suspense>
          )}
          <p className="text-sm" aria-label="Execution model">
            Model: {run.model} · {run.modelSelection?.mode ?? "original routing"} · reasoning:{" "}
            {run.modelSelection?.reasoningEffort ?? "provider default"} · service: provider default
          </p>
          <p className="text-sm">
            Status: {run.status.replaceAll("_", " ")} · Revision {run.revision}
          </p>
          {(run.specialists ?? []).length > 0 && (
            <section className="rounded border p-3" aria-label="Specialist progress">
              <h3 className="font-medium">Specialist progress</h3>
              <p className="text-sm text-muted-foreground">
                These bounded tasks run one at a time under this run's existing limits.
              </p>
              <ol className="mt-2 space-y-2">
                {(run.specialists ?? []).map((specialist) => (
                  <li key={specialist.id} className="text-sm">
                    <p>
                      <span className="font-medium">{specialist.role}</span> ·{" "}
                      {specialist.status.replaceAll("_", " ")}
                    </p>
                    <p className="whitespace-pre-wrap">{specialist.objective}</p>
                    {specialist.result && (
                      <div className="mt-1 border-l pl-2">
                        <p className="whitespace-pre-wrap">{specialist.result.summary}</p>
                        {specialist.result.evidence.map((item, index) => (
                          <p key={index} className="whitespace-pre-wrap text-muted-foreground">
                            Evidence: {item}
                          </p>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {(run.step || run.effect?.status === "started") && run.status !== "running" && (
            <p className="text-sm">
              An interrupted action needs verified reconciliation before it can resume.
            </p>
          )}
          {!WORK_TERMINAL.includes(run.status) && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="border text-sm"
                disabled={locked}
                onClick={() => command({ type: "cancel" })}
              >
                Cancel run
              </Button>
              <Button
                variant="outline"
                className="border text-sm"
                disabled={locked || run.status === "paused"}
                onClick={() => command({ type: "pause" })}
              >
                Pause run
              </Button>
              {run.status === "paused" && (
                <Button
                  variant="outline"
                  className="border text-sm"
                  disabled={
                    !available ||
                    locked ||
                    Boolean(run.step) ||
                    run.effect?.status === "started" ||
                    run.outputRefs.length > 0
                  }
                  onClick={() => command({ type: "resume" })}
                >
                  Resume run
                </Button>
              )}
            </div>
          )}
          {run.question && run.status === "waiting_for_user" && (
            <WorkQuestionCard
              key={run.question.id}
              question={run.question}
              disabled={locked}
              onAnswer={(text) => command({ type: "answer", questionId: run.question!.id, text })}
            />
          )}
          {!WORK_TERMINAL.includes(run.status) && run.status !== "waiting_for_user" && (
            <div>
              <label className="block text-sm">
                {run.status === "waiting_for_user" ? "Your answer" : "Direction for the next step"}
                <Textarea
                  className="mt-1 w-full border bg-background"
                  maxLength={4000}
                  value={text}
                  disabled={locked}
                  onChange={(event) => setText(event.target.value)}
                />
              </label>
              <Button
                variant="outline"
                className="border text-sm"
                disabled={locked || !text.trim()}
                onClick={() =>
                  command(
                    run.status === "waiting_for_user"
                      ? { type: "answer", questionId: run.question?.id, text }
                      : { type: "direction", id: crypto.randomUUID(), text },
                  )
                }
              >
                {run.status === "waiting_for_user" ? "Answer question" : "Queue direction"}
              </Button>
            </div>
          )}
          {run.directions.map((direction) => (
            <div key={direction.id} className="flex gap-3 text-sm">
              <p className="whitespace-pre-wrap">{direction.text}</p>
              <Button
                variant="ghost"
                disabled={locked}
                onClick={() => command({ type: "remove_direction", id: direction.id })}
              >
                Remove queued direction
              </Button>
            </div>
          ))}
          {run.approval && run.status === "approval_required" && (
            <div className="rounded-3xl border bg-muted/40 p-5 space-y-3">
              <p className="font-medium">Kova needs your permission</p>
              <p className="text-sm">{run.approval.action.replaceAll("_", " ")}</p>
              <p className="text-sm">
                Approval applies once to the exact input below. It does not grant general
                permission.
              </p>
              <details>
                <summary className="cursor-pointer text-sm">Review exact action details</summary>
                <pre className="my-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
                  {run.approval.canonicalInput}
                </pre>
                <p className="break-all text-xs">Input SHA-256: {run.approval.inputHash}</p>
              </details>
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {(["approve", "deny"] as const).map((type) => (
                  <Button
                    variant="outline"
                    key={type}
                    className="border text-sm"
                    disabled={locked || Date.now() >= run.approval!.expiresAt}
                    onClick={() =>
                      command({
                        type,
                        approvalId: run.approval!.id,
                        actionRevision: run.approval!.revision,
                        inputHash: run.approval!.inputHash,
                        canonicalInput: run.approval!.canonicalInput,
                      })
                    }
                  >
                    {type === "approve" ? "Approve this action once" : "Deny action"}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {run.outputRefs.length > 0 && (
            <p className="text-sm">
              {run.request.organizationId ? (
                <>
                  Workspace results:{" "}
                  {run.outputRefs.map((output, index) => (
                    <span key={output.id} className="mr-3 inline-flex flex-wrap items-center gap-2">
                      {removedOutputs.includes(output.id) ? (
                        <span>Result {index + 1} removed</span>
                      ) : (
                        <>
                          <Button
                            variant="link"
                            size="sm"
                            disabled={locked}
                            onClick={() => void downloadOutput(output.id)}
                          >
                            Download result {index + 1}
                          </Button>
                          {WORK_TERMINAL.includes(run.status) && (
                            <Button
                              variant="link"
                              size="sm"
                              disabled={locked}
                              onClick={() => void removeOutput(output.id)}
                            >
                              Remove result {index + 1}
                            </Button>
                          )}
                        </>
                      )}
                    </span>
                  ))}
                </>
              ) : (
                <>
                  {run.outputRefs.length} saved Library result
                  {run.outputRefs.length === 1 ? "" : "s"}.{" "}
                  <a className="underline" href="/library">
                    Open Library
                  </a>
                </>
              )}
            </p>
          )}
          {workspaceOutputs?.runId === run.id &&
            workspaceOutputs.outputs
              .filter(
                (item) =>
                  !removedOutputs.includes(item.id) &&
                  !run.outputRefs.some((ref) => ref.id === item.id),
              )
              .map((item) => (
                <div key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span>
                    {item.fileName} ·{" "}
                    {item.state === "pending"
                      ? "Upload incomplete"
                      : item.state === "deleting"
                        ? "Removal pending"
                        : "Saved workspace result"}
                  </span>
                  {item.state === "ready" && (
                    <Button
                      variant="link"
                      size="sm"
                      disabled={locked}
                      onClick={() => void downloadOutput(item.id)}
                    >
                      Download result
                    </Button>
                  )}
                  {WORK_TERMINAL.includes(run.status) && (
                    <Button
                      variant="link"
                      size="sm"
                      disabled={locked}
                      onClick={() => void removeOutput(item.id)}
                    >
                      {item.state === "ready" ? "Remove result" : "Remove incomplete result"}
                    </Button>
                  )}
                </div>
              ))}
          {run.evidence.map((item, index) => (
            <p key={index} className="whitespace-pre-wrap text-sm">
              {item}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
