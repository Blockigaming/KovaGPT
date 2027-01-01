import type { VoiceSegmentEvent } from "../composer-voice-turn";
export function createStreamingVoicePlayback(options: {
  ownerId: string;
  voiceId?: string;
  fetchImpl?: typeof fetch;
  createSink: (events: {
    signal: AbortSignal;
    onLevel?: (level: number) => void;
    onPlaying: (delayMs?: number) => void;
    onEnded: () => void;
    onError: () => void;
    onJoin?: (gapMs: number, delayMs?: number) => void;
  }) => {
    expectGeneratedAudio?(notify: (delayMs: number) => void): void;
    afterAcknowledgment?(notify: (delayMs: number) => void): void;
    write(bytes: Uint8Array): Promise<void>;
    writePcm?(bytes: Uint8Array): Promise<void>;
    prepareStarter?(bytes: Uint8Array): void;
    writeStarter?(bytes: Uint8Array): Promise<void>;
    writeJoined?(prefix: Uint8Array, continuation: Uint8Array): Promise<void>;
    segmentEnd?(): Promise<void>;
    end(): Promise<void>;
    dispose(): void;
  };
  ackCache?: {
    server?(voice: { voiceId?: string; modelId: string; fingerprint: string }): void;
    get(voiceId: string, kind: string): Promise<unknown>;
    getStarter?(voiceId: string, entry: { id: string; text: string }): Promise<unknown>;
  };
  tracker?: unknown;
  policy?: unknown;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  now?: () => number;
  onState?: (state: "loading" | "playing" | "idle" | "error", code?: string) => void;
  onEnded?: () => void;
  onAcknowledgment?: (text: string) => void;
  /** How a recorded opening went: time to its continuation, or the join gap. */
  onOpening?: (result: {
    mode: "begin" | "stream" | "segment";
    leadMs?: number;
    gapMs?: number;
  }) => void;
  /** The answer text started, with or without the planned opening. */
  onOpeningAnswer?: (result: { honored: boolean }) => void;
  /** The model and voice hash the server synthesized a live segment with. */
  onServerVoice?: (voice: { voiceId?: string; modelId: string; fingerprint: string }) => void;
  onLevel?: (level: number) => void;
}): {
  begin(): void;
  delay(kind: "search" | "reasoning"): void;
  plan(plan: {
    kind: "direct" | "search" | "starter" | "wait";
    opening?: {
      entry: { id: string; text: string };
      clip: Promise<unknown> | unknown;
      commitAt?:
        | "begin"
        | "stream"
        | "segment"
        | ((
            durationMs: number,
            clip: { modelId?: string; voiceFingerprint?: string },
          ) => "begin" | "stream" | "segment");
    } | null;
  }): void;
  answerText(text: string): void;
  segment(segment: VoiceSegmentEvent): void;
  finishAcknowledgment(): Promise<void>;
  finish(): boolean;
  waitForFirstAudio(): Promise<boolean>;
  readonly recoverableFailure: boolean;
  readonly recoveryStarter: string | null;
  stop(): void;
  interrupt(): void;
  readonly active: boolean;
};

export function parseVoiceSegment(
  delta: Record<string, unknown> | undefined,
): VoiceSegmentEvent | null;
export function predictedDelay(mode: string | undefined): "reasoning" | null;
