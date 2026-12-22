import type { HandoffStorageLike } from "./principal-browser-storage.mjs";

export type FreshChatContext = (
  | { kind: "library"; item: { id: string; content_generation: string } }
  | { kind: "project"; project: { id: string; name: string } }
  | { kind: "guest_library"; item: { id: string } }
  | { kind: "text"; item: { name: string; text: string; mimeType?: string } }
) & { prompt?: string };

export const FRESH_CHAT_HANDOFF_KEY: "kova-fresh-chat-context";
export function parseFreshChatContext(
  value: unknown,
  userKey: string | null | undefined,
): FreshChatContext | null;
export function stageFreshChatContext(
  userKey: string | null,
  value: FreshChatContext,
  storage?: Pick<HandoffStorageLike, "setItem"> | null,
): boolean;
