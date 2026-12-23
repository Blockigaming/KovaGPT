import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { consumerModel } from "@/lib/consumer-model-selection.mjs";
import {
  organizationRequest,
  organizationErrorMessage,
  type EnterpriseOrganizationScope,
} from "@/lib/organization-client";
import {
  isScheduledTasksEligible,
  listScheduledTasks,
  deleteScheduledTask,
  type ScheduledTask,
} from "@/lib/scheduled-tasks.functions";
const WorkExecutionPanel = lazy(() =>
  import("@/components/WorkExecutionPanel").then((module) => ({
    default: module.WorkExecutionPanel,
  })),
);
const AudioToolsPanel = lazy(() =>
  import("@/components/AudioToolsPanel").then((module) => ({ default: module.AudioToolsPanel })),
);
const EnterpriseWorkspaceFiles = lazy(() =>
  import("@/components/EnterpriseWorkspaceFiles").then((module) => ({
    default: module.EnterpriseWorkspaceFiles,
  })),
);
const ScheduledTaskEditor = lazy(() =>
  import("@/components/ScheduledTaskEditor").then((module) => ({
    default: module.ScheduledTaskEditor,
  })),
);

export function EnterpriseWorkspaceTools({
  userId,
  scope,
}: {
  userId: string;
  scope: EnterpriseOrganizationScope;
}) {
  const [taskEditor, setTaskEditor] = useState(false);
  const [tasksAvailable, setTasksAvailable] = useState(false);
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [pickedTask, setPickedTask] = useState<ScheduledTask | undefined>();
  const [taskRevision, setTaskRevision] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const eligible = useServerFn(isScheduledTasksEligible);
  const readTasks = useServerFn(listScheduledTasks);
  const removeTask = useServerFn(deleteScheduledTask);
  const features = scope.features ?? {};
  useEffect(() => {
    let current = true;
    if (features.scheduledTasks)
      void Promise.all([
        eligible({ data: { expectedUserId: userId, organizationId: scope.id } }),
        readTasks({ data: { expectedUserId: userId, organizationId: scope.id } }),
      ])
        .then(([result, values]) => {
          if (current) {
            setTasksAvailable(result.executionAvailable);
            setTasks(values);
          }
        })
        .catch(() => {
          if (current) {
            setTasksAvailable(false);
            setNotice("Workspace tasks could not be refreshed.");
          }
        });
    return () => {
      current = false;
    };
  }, [eligible, readTasks, features.scheduledTasks, scope.id, userId, taskRevision]);
  if (!scope.active) return null;
  return (
    <Suspense
      fallback={
        <p role="status" className="text-sm">
          Loading workspace tools…
        </p>
      }
    >
      {features.fileUploads && (
        <EnterpriseWorkspaceFiles
          key={`files:${userId}:${scope.id}`}
          userId={userId}
          organizationId={scope.id}
        />
      )}
      {features.deepResearch && (
        <WorkspaceResearch key={`research:${userId}:${scope.id}`} userId={userId} scope={scope} />
      )}
      {features.voice && (
        <AudioToolsPanel
          key={`voice:${userId}:${scope.id}`}
          ownerId={userId}
          organizationId={scope.id}
        />
      )}
      {features.work && (
        <section className="space-y-3" aria-label="Enterprise Work">
          <h2 className="font-semibold">Workspace Work</h2>
          <p className="text-sm text-muted-foreground">
            Runs created here use this workspace’s negotiated models, tools, and allowances.
          </p>
          <WorkExecutionPanel
            key={`work:${userId}:${scope.id}`}
            ownerId={userId}
            organizationId={scope.id}
          />
        </section>
      )}
      {features.scheduledTasks && (
        <section
          className="kova-tool-panel space-y-3 rounded-xl border p-4"
          aria-label="Enterprise scheduled tasks"
        >
          <h2 className="font-semibold">Workspace scheduled tasks</h2>
          <p className="text-sm text-muted-foreground">
            Scheduled execution retains this workspace and checks its current contract before every
            run.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!tasksAvailable}
              onClick={() => {
                setPickedTask(undefined);
                setTaskEditor(true);
              }}
            >
              Schedule workspace task
            </Button>
            <Button variant="outline" onClick={() => setTaskRevision((value) => value + 1)}>
              Refresh tasks
            </Button>
          </div>
          {!tasksAvailable && (
            <p className="text-sm" role="status">
              Scheduled execution is unavailable for this workspace right now.
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
          <ul className="divide-y">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  {task.title} · {task.status}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPickedTask(task);
                    setTaskEditor(true);
                  }}
                >
                  Manage
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={removing !== null}
                  onClick={() => {
                    setRemoving(task.id);
                    void removeTask({
                      data: {
                        expectedUserId: userId,
                        id: task.id,
                        mutationId: crypto.randomUUID(),
                        expectedRevision: task.revision,
                      },
                    })
                      .then(() => setTaskRevision((value) => value + 1))
                      .catch((cause) =>
                        setNotice(
                          cause instanceof Error ? cause.message : "The task could not be removed.",
                        ),
                      )
                      .finally(() => setRemoving(null));
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          {taskEditor && (
            <ScheduledTaskEditor
              key={`task:${userId}:${scope.id}:${pickedTask?.id ?? "new"}`}
              userKey={userId}
              organizationId={scope.id}
              task={pickedTask}
              executionAvailable={tasksAvailable}
              onClose={() => setTaskEditor(false)}
              onSaved={() => {
                setTaskEditor(false);
                setTaskRevision((value) => value + 1);
                setNotice("Workspace task saved.");
              }}
            />
          )}
        </section>
      )}
    </Suspense>
  );
}

function WorkspaceResearch({
  userId,
  scope,
}: {
  userId: string;
  scope: EnterpriseOrganizationScope;
}) {
  const [model, setModel] = useState(scope.models?.[0] ?? "");
  const [reasoning, setReasoning] = useState(scope.reasoning?.[0] ?? "");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    text: string;
    sources: { url: string; title: string }[];
  } | null>(null);
  const lifetime = useRef(new AbortController());
  const id = useId();
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  async function submit() {
    const signal = lifetime.current.signal;
    if (busy || !prompt.trim() || !model || !reasoning || signal.aborted) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const value = await organizationRequest<{
        text: string;
        sources: { url: string; title: string }[];
      }>(
        userId,
        "/api/enterprise/workspace-chat?operation=research",
        signal,
        {
          organizationId: scope.id,
          requestId: crypto.randomUUID(),
          featureRequestId: crypto.randomUUID(),
          model,
          reasoning,
          message: prompt.trim(),
          maxOutputTokens: 2048,
        },
        110_000,
      );
      if (!signal.aborted) setResult(value);
    } catch (cause) {
      if (!signal.aborted) setError(organizationErrorMessage(cause));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <section
      className="kova-tool-panel space-y-3 rounded-xl border p-4"
      aria-label="Enterprise deep research"
    >
      <h2 className="font-semibold">Workspace deep research</h2>
      <p className="text-sm text-muted-foreground">
        Search the web and produce a cited report using a negotiated workspace model. The request
        uses one research run and its actual model usage.
      </p>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid text-sm">
            Model
            <select
              className="rounded-md border bg-background p-2"
              value={model}
              disabled={busy}
              onChange={(event) => setModel(event.target.value)}
            >
              {scope.models?.map((entry) => (
                <option key={entry} value={entry}>
                  {consumerModel(entry)?.label ?? entry}
                </option>
              ))}
            </select>
          </label>
          <label className="grid text-sm">
            Reasoning
            <select
              className="rounded-md border bg-background p-2"
              value={reasoning}
              disabled={busy}
              onChange={(event) => setReasoning(event.target.value)}
            >
              {scope.reasoning?.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label htmlFor={id} className="text-sm">
          Research question
        </label>
        <textarea
          id={id}
          className="min-h-24 rounded-md border bg-background p-2 text-sm"
          value={prompt}
          maxLength={8000}
          required
          disabled={busy}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <Button
          className="justify-self-start"
          disabled={busy || !model || !reasoning || !prompt.trim()}
        >
          {busy ? "Researching…" : "Research"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {result && (
        <div className="space-y-3 border-t pt-3">
          <p className="whitespace-pre-wrap break-words text-sm">{result.text}</p>
          <ul className="space-y-1 text-sm">
            {result.sources
              .filter((source) => /^https?:\/\//.test(source.url))
              .map((source) => (
                <li key={source.url}>
                  <a
                    className="underline"
                    href={source.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {source.title}
                  </a>
                </li>
              ))}
          </ul>
        </div>
      )}
    </section>
  );
}
