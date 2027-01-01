export { createMemorySourceUpdater } from "./memory-sources.mjs";
export { goalForRequest } from "./chat-goal.ts";
export {
  chatBrowserDestination,
  CLOUD_BROWSER_DAILY_LIMIT_MESSAGE,
} from "./chat-browser-policy.mjs";
import type { Conversation } from "./chat-store.ts";
import type { SummarySnapshot } from "./chat-summary-policy.server.mjs";
import type { NormalizedChatPayload } from "./chat-ingress.server.mjs";
export type SummaryDescriptor = {
  id: string;
  completed_start: number | null;
  completed_count: number | null;
  completed_digest: string | null;
  requested_start: number;
  requested_count: number;
  requested_digest: string;
  status: string;
};
type Dependencies = {
  getSession?: () => Promise<{
    data: { session: { user: { id: string }; access_token: string } | null };
  }>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  automaticMemory?: boolean;
  contextSummaries?: boolean;
  onNotes?: (status: "running" | "saved" | "unchanged") => void;
};
export function createChatSummarySnapshot(
  messages: Conversation["messages"],
  memoryStartIndex?: number,
  descriptor?: SummaryDescriptor | null,
): Promise<SummarySnapshot | null>;
export function createMemoryWritePayload(
  active: Conversation,
  descriptor?: SummaryDescriptor | null,
): Promise<
  | (import("./endpoint-reliability.mjs").MemoryPayload & {
      memoryEnabled: true;
      temporary: false;
      contextSummary: SummarySnapshot | null;
    })
  | null
>;
export function writeMemoryForPrincipal(
  active: Conversation,
  principal: string,
  dependencies?: Dependencies,
): Promise<{ continue: boolean; memoryUpdated?: boolean }>;
export function startMemoryWrites(
  active: Conversation,
  principal: string,
  automaticMemory?: boolean,
): () => void;
export function scheduleMemoryWrites(
  active: Conversation,
  principal: string,
  signal: AbortSignal,
  automaticMemory?: boolean,
): void;
export function fetchForPrincipal(
  principal: string | null,
  input: RequestInfo | URL,
  init?: RequestInit,
  dependencies?: Dependencies,
): Promise<Response>;
export function createChatHistoryPayload(
  messages: Array<Pick<import("./chat-store.ts").Message, "role" | "content" | "attachments">>,
  memoryStartIndex?: number,
  options?: Dependencies & {
    temporary?: boolean;
    memoryEnabled?: boolean;
    principal?: string | null;
    chatId?: string;
  },
): Promise<
  Pick<NormalizedChatPayload, "memoryStartIndex" | "historyOffset" | "summaryProof"> & {
    messages: Array<Pick<import("./chat-store.ts").Message, "role" | "content" | "attachments">>;
  }
>;

export function chatRequestProfile(
  settings: import("../components/SettingsDialog").Settings,
): Record<string, unknown>;

export { withResponsePresentation } from "./spec400-response-preferences.mjs";
export { chatResponseError, cloudBrowserErrorKind, consumeChatSse } from "./chat-sse-client.mjs";
export function createHomeChatStreamReceiver(options: {
  isCurrentRequest: () => boolean;
  receiveMemorySources: (delta: Record<string, unknown> | undefined) => void;
  voiceRequest?: import("./composer-voice-turn").VoiceTurnEvents;
  updateAssistantMessage: (
    update: (message: import("./chat-store.ts").Message) => import("./chat-store.ts").Message,
    touch?: boolean,
  ) => void;
  normalizeResponseSources: typeof import("./response-sources").normalizeResponseSources;
  markPendingImage: () => void;
  userKey: string | null;
  nextConvId: string;
  assistantMsg: Pick<import("./chat-store.ts").Message, "id">;
  getReplyLength: () => number;
  onVoiceReceipt: (receipt: string) => void;
  onConfirmation: () => void;
  onContent: (content: string) => void;
}): (parsed: Record<string, unknown>) => Promise<void>;

export function homeChatFailureMessage(
  raw: string,
  category: string | undefined,
  sessionExpired: boolean,
  isSignedIn: boolean,
  canManualRetry: boolean,
  retryable: boolean | undefined,
  isNetwork: boolean,
): string;

export function browserAddressReply(
  error: unknown,
): Pick<import("./chat-store.ts").Message, "content" | "activities"> | null;

export function chatRequestUser(
  settings: import("../components/SettingsDialog").Settings,
  cleanTemporaryChat: boolean,
  webSearch: boolean | undefined,
  owner: string | null | undefined,
  tier: import("@/hooks/useTier").Tier,
  voice: boolean,
): Promise<{
  voice?: true;
  user?: Record<string, unknown>;
  personality?: string;
  timezone?: string;
  visualAccent?: string;
  visualAccentSecondary?: string;
}>;

export { completedChatReply } from "./response-followups.mjs";

export function chatRequestHeaders(
  requestId: string,
  messageId: string,
  voiceRequest?: { signal: AbortSignal },
): Record<string, string>;
