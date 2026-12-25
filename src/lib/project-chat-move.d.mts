import type { Conversation } from "./chat-store";
type ChatList = { principal: string | null; items: Conversation[] };
export function reconcileMovedChat(
  previous: ChatList,
  principal: string,
  source: Conversation,
): ChatList;
export function completeProjectChatMove(input: {
  source: Conversation;
  isCurrent: () => boolean;
  readActive: () => Conversation[];
  archive: (chat: Conversation) => boolean | Promise<boolean>;
  remove: (remaining: Conversation[]) => boolean | Promise<boolean>;
}): Promise<boolean>;
