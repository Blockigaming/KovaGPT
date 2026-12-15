export function conversationMessageText(message: { role?: string; content: string }): string;
export const CONVERSATION_TOKEN_LIMITS: Readonly<
  Record<"free" | "plus" | "pro", Readonly<{ instant: number; reasoning: number }>>
>;
export const CONVERSATION_LIMIT_MESSAGE: string;
export function conversationTextTokens(text: string): number;
export function conversationTokens(messages: readonly { role?: string; content: string }[]): number;
export function conversationTokenLimit(tier: string | null | undefined, reasoning: boolean): number;
export function conversationSendLimitMessage(
  messages: readonly { role?: string; content: string }[],
  draft: string,
  tier: string | null | undefined,
  reasoning: boolean,
): string | null;
export function conversationHistoryForSend<Message extends { id: string }>(
  conversation: { id: string; messages: Message[] } | undefined,
  edit: { conversationId: string; messageId: string } | null,
): Message[];
