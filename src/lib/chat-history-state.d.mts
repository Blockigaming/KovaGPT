import type { Conversation } from "./chat-store";
export function restoreChatHistoryState(
  state: ChatHistoryState,
  ownerId: string,
  options?: { recoverSynced?: boolean },
): Promise<ChatHistoryState>;
import type { ChatHistoryState } from "./chat-history-controller.mjs";
export function visibleChatHistory(state: ChatHistoryState, archived?: boolean): Conversation[];
