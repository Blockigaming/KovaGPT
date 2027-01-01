import type { DeveloperSkillReference } from "./developer-skill-policy.mjs";
export type DeveloperAgentTurn = {
  agent_id: string;
  version: number;
  input: string;
  skills?: DeveloperSkillReference[];
  web_search_calls?: 1 | 2 | 3;
  conversation?: { id: string; revision: number };
};
export function parseDeveloperAgentRequest(
  method: string,
  params: URLSearchParams,
  body?: unknown,
): { operation: string; input: Record<string, unknown> };
export function parseDeveloperAgentTurn(value: unknown): DeveloperAgentTurn;
export function expandDeveloperAgentTurn(
  turn: DeveloperAgentTurn,
  saved: unknown,
): Record<string, unknown>;

export function projectDeveloperAgentReceipt(
  operation: string,
  input: Record<string, unknown>,
  row: unknown,
  projectId: string,
  ownerId: string,
): Record<string, unknown>;
