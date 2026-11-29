import type { DeveloperAgentToolObservation } from "./developer-agent-tool-observations.mjs";

export type DeveloperAgentRunStatus =
  | "queued"
  | "running"
  | "completed"
  | "uncertain"
  | "canceled";
export function parseDeveloperAgentRunQuery(params: URLSearchParams): {
  batchId: string;
  id: string;
};
export function developerAgentRunView(
  row: unknown,
  scope: { batchId: string; id: string; projectId: string },
): {
  object: "agent.run";
  id: string;
  batch_id: string;
  agent_id: string;
  version: number;
  status: DeveloperAgentRunStatus;
  artifacts: { type: "output_text"; text: string }[];
  trace: {
    status: DeveloperAgentRunStatus;
    settlement_state: string | null;
    request_id: string | null;
    finished_at: string | null;
    tool_observations: DeveloperAgentToolObservation[];
  };
};
