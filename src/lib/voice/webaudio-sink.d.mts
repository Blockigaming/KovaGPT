export function supportsStreamingMp3(): boolean;
export function supportsWebAudio(): boolean;
export function primeVoiceAudio(): void;
export function createWebAudioSegmentSink(options: {
  signal: AbortSignal;
  onPlaying: (delayMs?: number) => void;
  onEnded: () => void;
  onError: () => void;
  onLevel?: (level: number) => void;
  onProgress?: (elapsed: number, duration: number) => void;
  /** Silence in ms between a recorded opening and its streamed continuation. */
  onJoin?: (gapMs: number, delayMs?: number) => void;
}): {
  expectGeneratedAudio?(notify: (delayMs: number) => void): void;
  afterAcknowledgment?(notify: (delayMs: number) => void): void;
  write(bytes: Uint8Array): Promise<void>;
  writePcm?(bytes: Uint8Array): Promise<void>;
  prepareStarter?(bytes: Uint8Array): void;
  writeStarter?(bytes: Uint8Array): Promise<void>;
  writeJoined?(prefix: Uint8Array, continuation: Uint8Array): Promise<void>;
  segmentEnd(): Promise<void>;
  end(): Promise<void>;
  dispose(): void;
};
export function joinVoiceOpening(
  context: BaseAudioContext,
  head: AudioBuffer,
  tail: AudioBuffer,
): AudioBuffer;
