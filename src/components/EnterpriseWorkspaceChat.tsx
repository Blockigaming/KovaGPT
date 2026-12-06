import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { consumerModel } from "@/lib/consumer-model-selection.mjs";
import {
  organizationRequest,
  OrganizationRequestError,
  type EnterpriseOrganizationScope,
} from "@/lib/organization-client";

type Usage = {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  workspaceCredits: number;
  costMicros: number;
  unreconciledRequests: number;
};
type Report = {
  scope: "organization" | "member";
  periodStart: string;
  totals: Usage;
  members?: (Usage & { memberId: string })[];
  nextMemberCursor?: string | null;
};
type ResourceOption = { id: string; title: string };
type Reply = { text: string };

const path = "/api/enterprise/workspace-chat";
const modelLabel = (id: string) => consumerModel(id)?.label ?? id;
const count = new Intl.NumberFormat();
function errorMessage(error: unknown) {
  if (error instanceof OrganizationRequestError) {
    if (error.status === 403) return "Your workspace does not permit this action.";
    if (error.status === 429)
      return "A workspace limit has been reached. Check usage before retrying.";
    if (error.status === 503)
      return "The verified workspace provider or usage service is unavailable.";
  }
  return "The workspace request could not be confirmed.";
}

export function EnterpriseWorkspaceChat({
  userId,
  scope,
}: {
  userId: string;
  scope: EnterpriseOrganizationScope;
}) {
  const modelOptions = scope.models?.filter((model) => consumerModel(model)) ?? [];
  const reasoningOptions = [...new Set(scope.reasoning ?? [])];
  const [model, setModel] = useState(modelOptions[0] ?? "");
  const [reasoning, setReasoning] = useState(reasoningOptions[0] ?? "");
  const [prompt, setPrompt] = useState("");
  const [maxOutputTokens, setMaxOutputTokens] = useState(2048);
  const [reply, setReply] = useState("");
  const [working, setWorking] = useState(false);
  const [chatError, setChatError] = useState("");
  const [contextVersion, setContextVersion] = useState(0);
  const [resources, setResources] = useState<ResourceOption[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [usageState, setUsageState] = useState<"ready" | "loading" | "error">("ready");
  const controller = useRef(new AbortController());
  const field = useId();
  const canChat = modelOptions.length > 0 && reasoningOptions.length > 0;

  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    const kinds = [
      scope.canKnowledge ? "knowledge" : "",
      scope.canAgents ? "agent" : "",
      scope.canResources ? "resource" : "",
      scope.canAssistants ? "assistant" : "",
    ].filter(Boolean);
    if (canChat && (kinds.length || scope.features?.fileUploads))
      void Promise.allSettled([
        ...kinds.map(async (kind) => {
          const result = await organizationRequest<{ resources: ResourceOption[] }>(
            userId,
            `/api/enterprise/resources?organizationId=${scope.id}&kind=${kind}`,
            active.signal,
          );
          return result.resources;
        }),
        ...(scope.features?.fileUploads
          ? [
              organizationRequest<{ files: { id: string; file_name: string; state: string }[] }>(
                userId,
                `/api/enterprise/resources?kind=file&organizationId=${scope.id}&operation=list`,
                active.signal,
              ).then((result) =>
                result.files
                  .filter((file) => file.state === "ready")
                  .map((file) => ({ id: file.id, title: file.file_name })),
              ),
            ]
          : []),
      ]).then((results) => {
        if (!active.signal.aborted)
          setResources(results.flatMap((item) => (item.status === "fulfilled" ? item.value : [])));
      });
    return () => active.abort();
  }, [
    userId,
    scope.id,
    scope.canKnowledge,
    scope.canAgents,
    scope.canResources,
    scope.canAssistants,
    scope.features?.fileUploads,
    contextVersion,
    canChat,
  ]);

  async function loadUsage(nextCursor: string | null = null) {
    const { signal } = controller.current;
    setUsageState("loading");
    try {
      const params = new URLSearchParams({ organizationId: scope.id });
      if (nextCursor) params.set("memberCursor", nextCursor);
      const result = await organizationRequest<Report>(userId, `${path}?${params}`, signal);
      if (signal.aborted) return;
      setReport(result);
      setCursor(nextCursor);
      setUsageState("ready");
    } catch {
      if (!signal.aborted) setUsageState("error");
    }
  }

  async function submit() {
    if (working || !canChat || !prompt.trim() || maxOutputTokens < 32 || maxOutputTokens > 4096)
      return;
    const { signal } = controller.current;
    setWorking(true);
    setChatError("");
    setReply("");
    try {
      const result = await organizationRequest<Reply>(
        userId,
        path,
        signal,
        {
          requestId: crypto.randomUUID(),
          organizationId: scope.id,
          model,
          reasoning,
          message: prompt.trim(),
          resourceIds: selected,
          maxOutputTokens,
        },
        110_000,
      );
      if (!signal.aborted) setReply(result.text);
    } catch (error) {
      if (!signal.aborted) setChatError(errorMessage(error));
    } finally {
      if (!signal.aborted) setWorking(false);
    }
  }

  return (
    <>
      {canChat && (
        <section
          className="kova-tool-panel space-y-3 rounded-xl border p-4"
          aria-label="Enterprise workspace chat"
        >
          <h2 className="font-semibold">Enterprise workspace chat</h2>
          <p className="text-sm text-muted-foreground">
            Kova sends the message and any selected attachments below to the workspace’s approved
            inference provider. This conversation will not appear in your personal chat history.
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
                  value={model}
                  disabled={working}
                  className="mt-1 rounded-md border bg-background p-2"
                  onChange={(event) => setModel(event.target.value)}
                >
                  {modelOptions.map((item) => (
                    <option key={item} value={item}>
                      {modelLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid text-sm">
                Reasoning
                <select
                  value={reasoning}
                  disabled={working}
                  className="mt-1 rounded-md border bg-background p-2 capitalize"
                  onChange={(event) => setReasoning(event.target.value)}
                >
                  {reasoningOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              disabled={working}
              onClick={() => setContextVersion((value) => value + 1)}
            >
              Refresh workspace context
            </Button>
            {!!resources.length && (
              <fieldset className="grid max-h-44 gap-2 overflow-auto rounded-md border p-2">
                <legend className="text-sm">Workspace context (up to 3)</legend>
                {resources.map((resource) => (
                  <label key={resource.id} className="flex min-w-0 items-start gap-2 text-sm">
                    <input
                      className="mt-1"
                      type="checkbox"
                      checked={selected.includes(resource.id)}
                      disabled={
                        working || (selected.length >= 3 && !selected.includes(resource.id))
                      }
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...current, resource.id]
                            : current.filter((id) => id !== resource.id),
                        )
                      }
                    />
                    <span className="break-words">{resource.title}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <label className="text-sm" htmlFor={field}>
              Message
            </label>
            <textarea
              id={field}
              className="min-h-24 rounded-md border bg-background px-3 py-2 text-sm"
              required
              maxLength={16000}
              value={prompt}
              disabled={working}
              onChange={(event) => setPrompt(event.target.value)}
            />
            <Button
              className="justify-self-start"
              type="submit"
              disabled={working || !prompt.trim()}
            >
              {working ? "Waiting for reply…" : "Send"}
            </Button>
          </form>
          {chatError && (
            <p role="alert" className="text-sm text-destructive">
              {chatError}
            </p>
          )}
          {reply && (
            <p role="status" className="whitespace-pre-wrap break-words border-t pt-3 text-sm">
              {reply}
            </p>
          )}
        </section>
      )}
      {scope.canAnalyze && (
        <section
          className="kova-tool-panel space-y-3 rounded-xl border p-4"
          aria-label="Enterprise usage"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Enterprise usage</h2>
            <Button
              size="sm"
              variant="outline"
              disabled={usageState === "loading"}
              onClick={() => void loadUsage()}
            >
              {usageState === "loading" ? "Loading…" : report ? "Refresh usage" : "Show usage"}
            </Button>
          </div>
          {usageState === "error" && (
            <p role="alert" className="text-sm text-destructive">
              Usage could not be loaded.
            </p>
          )}
          {report && (
            <>
              <p className="text-sm text-muted-foreground">
                {report.scope === "organization" ? "Organization" : "Your"} usage since{" "}
                {new Date(report.periodStart).toLocaleDateString()}
              </p>
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div>
                  <dt>Requests</dt>
                  <dd>{count.format(report.totals.requests)}</dd>
                </div>
                <div>
                  <dt>Input tokens</dt>
                  <dd>{count.format(report.totals.inputTokens)}</dd>
                </div>
                <div>
                  <dt>Output tokens</dt>
                  <dd>{count.format(report.totals.outputTokens)}</dd>
                </div>
                <div>
                  <dt>Workspace credits</dt>
                  <dd>{count.format(report.totals.workspaceCredits)}</dd>
                </div>
              </dl>
              {!!report.totals.unreconciledRequests && (
                <p className="text-sm">
                  {count.format(report.totals.unreconciledRequests)} requests awaiting settlement
                </p>
              )}
              {!!report.members?.length && (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-sm">
                    <caption className="sr-only">Usage by member</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="text-start">
                          Member
                        </th>
                        <th scope="col" className="text-end">
                          Requests
                        </th>
                        <th scope="col" className="text-end">
                          Workspace credits
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.members.map((member) => (
                        <tr key={member.memberId}>
                          <td className="break-all py-2 pe-2">
                            {member.memberId === userId ? "You" : member.memberId}
                          </td>
                          <td className="text-end">{count.format(member.requests)}</td>
                          <td className="text-end">{count.format(member.workspaceCredits)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(cursor || report.nextMemberCursor) && (
                <div className="flex gap-2">
                  {cursor && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={usageState === "loading"}
                      onClick={() => void loadUsage()}
                    >
                      First page
                    </Button>
                  )}
                  {report.nextMemberCursor && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={usageState === "loading"}
                      onClick={() => void loadUsage(report.nextMemberCursor)}
                    >
                      Next page
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
