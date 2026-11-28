export function parseDeveloperPlaygroundOptions(raw: string): Record<string, unknown>;
export function developerPlaygroundAgentInput(fields: {
  agentId: string;
  version: string;
  prompt: string;
  conversationId: string;
  revision: string;
  skills: string;
  webSearchCalls?: string;
}): import("./developer-agent-policy.mjs").DeveloperAgentTurn;
export const developerPlaygroundExamples: Readonly<
  Record<string, { prompt: string; prerequisite?: string }>
>;
