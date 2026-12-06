export const STORED_FOLLOWUP_LIMIT: number;
export function normalizeResponseFollowups(value: unknown, limit?: number): string[];
export function appendFollowupToDraft(draft: string, suggestion: string): string;
export const RESPONSE_FOLLOWUP_INSTRUCTIONS: string;
export function extractResponseFollowups(content: string): { content: string; followups: string[] };

export function completedChatReply(
  content: string,
  voice: boolean,
): {
  content: string;
  followups?: string[];
  createdAt: number;
};
