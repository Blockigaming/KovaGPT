type StarterClip = {
  bytes: Uint8Array;
  durationMs: number;
  text: string;
  modelId: string;
  voiceFingerprint: string;
};
type AckKind = "search" | "reasoning" | "generic";
export const ACK_KINDS: Readonly<Record<AckKind, { id: string; text: string }>>;
export const ACK_VARIANTS: Readonly<Record<AckKind, readonly { id: string; text: string }[]>>;
export const ACK_RECORDING_PLAN: readonly { id: string; text: string }[];
export const VOICE_RECORDING_PLAN: readonly { id: string; text: string }[];
export function classifyVoiceDelay(delta: Record<string, unknown> | undefined): "search" | null;
export const ACK_DELAYS_MS: Readonly<Record<AckKind, number>>;
export function ackClipUrl(
  voiceId: string | undefined,
  kind: string,
  variant?: number,
): string | null;
export function createAcknowledgmentPolicy(options?: { delays?: Record<AckKind, number> }): {
  readonly delayMs: number;
  reason(kind: "search" | "reasoning"): void;
  realSpeechStarted(): void;
  due(): AckKind | null;
  suppress(): void;
  reopen(): void;
};
export function createAckCache(options?: {
  fetchImpl?: typeof fetch;
  useManifest?: boolean;
  random?: () => number;
}): {
  get(
    voiceId: string,
    kind: string,
  ): Promise<{ bytes: Uint8Array; durationMs: number; text: string } | null>;
  server(voice: { voiceId?: string; modelId: string; fingerprint: string }): void;
  hasStarter(voiceId: string, entry: { id: string; text: string }): boolean;
  starterReady(voiceId: string, entry: { id: string; text: string }): boolean;
  peekStarter(voiceId: string, entry: { id: string; text: string }): StarterClip | null;
  getStarter(voiceId: string, entry: { id: string; text: string }): Promise<StarterClip | null>;
  deferPrefetchUntil(ready: Promise<unknown>): void;
  warm(voiceId: string): Promise<unknown>;
  prefetchStarters(
    voiceId: string,
    entries: readonly { id: string; text: string }[],
  ): Promise<void>;
};
