export type VoiceOpeningEntry = { readonly id: string; readonly text: string };
export type VoiceOpeningPlan = {
  kind: "direct" | "search" | "starter" | "wait";
  starters: VoiceOpeningEntry[];
};
export function planVoiceOpening(
  text: unknown,
  options?: { webSearch?: boolean },
): VoiceOpeningPlan;
export function pickFresh<T extends { id: string }>(
  candidates: readonly T[],
  recent?: readonly string[],
  random?: () => number,
): T | null;
export function openingFromId(value: unknown): VoiceOpeningEntry | null;
export function openingInstruction(entry: VoiceOpeningEntry): string;
export function continueOpening(
  entry: VoiceOpeningEntry,
  head: string,
  final?: boolean,
): string | null;
export type OpeningCommitAt = "begin" | "stream" | "segment";
export function createOpeningLearner(options?: {
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  key?: string;
  now?: () => number;
}): {
  recent(voiceId: string): string[];
  remember(voiceId: string, id: string): void;
  record(sample: { mode: OpeningCommitAt; leadMs?: number; gapMs?: number }): void;
  enabled(): boolean;
  commitAt(durationMs: number): OpeningCommitAt;
};
