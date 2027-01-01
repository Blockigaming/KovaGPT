import type { VoiceModelPolicy } from "./openai-model-eligibility.server.mjs";
export function relayEligibleVoiceChat(
  stream: ReadableStream<Uint8Array>,
  options: {
    performancePrompt?: string;
    signal?: AbortSignal;
    emit(frame: string): void;
    policy: VoiceModelPolicy;
    identity: {
      ownerId: string;
      chatId: string;
      messageId: string;
      provider: string;
      modelId: string;
    };
    /** A prerecorded opening the spoken answer starts with. */
    opening?: { id: string; text: string } | null;
  },
): Promise<string | null>;
