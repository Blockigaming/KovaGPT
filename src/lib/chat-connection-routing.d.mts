import type { ToolDef } from "./google-tools.server";
import type { ConnectedToolContext } from "../integrations/connected-tools.server";

export const GOOGLE_CHAT_CONNECTORS: readonly string[];
export type ChatConnectionIntent = {
  connectorIds: string[];
  explicitIds: string[];
  excludedIds: string[];
  alternatives: { label: string; ids: string[] }[];
  selectionText: string;
};
export function chatConnectionIntent(input?: {
  text?: string;
  messages?: { role: string; content?: unknown }[];
  connectorIds?: string[];
}): ChatConnectionIntent;
export function chatToolConnector(name: string): string | null;
export function chatConnectorMatches(id: string, name: string): boolean;
export function safeConnectionLabel(value: unknown): string;
export function chooseChatAccount<
  T extends { id: string; label?: string | null; email?: string | null },
>(
  accounts: T[],
  text: string,
  selectedId?: string | null,
): { account: T | null; ambiguous: boolean };
export function chatAccountQuestion(
  service: string,
  accounts: { id: string; label?: string | null; email?: string | null }[],
): string;
export function scopeChatConnectionTools(
  intent: ChatConnectionIntent,
  googleContext: {
    tools: ToolDef[];
    clarification?: string | null;
    eligibleConnectorIds?: string[];
  } | null,
  connectedContext: ConnectedToolContext | null,
): {
  tools: ToolDef[];
  connectedContext: ConnectedToolContext | null;
  clarification: string | null;
};
