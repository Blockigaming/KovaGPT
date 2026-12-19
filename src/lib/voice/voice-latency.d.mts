type LatencyMetric =
  | "firstFeedback"
  | "firstSubstantive"
  | "interrupt"
  | "endpoint"
  | "firstSegment"
  | "firstAudioBytes"
  | "opening"
  | "continuation"
  | "continuationScheduled"
  | "openingGap";
type LatencyStats = { count: number; p50: number | null; p95: number | null };
type LatencyRecord = Partial<Record<LatencyMetric, number>> & { kind?: string };
type LatencySummary = Record<LatencyMetric, LatencyStats>;
type TrackerOptions = { now?: () => number; maxRecords?: number };
export const LATENCY_METRICS: readonly LatencyMetric[];
export function percentile(values: number[], p: number): number | null;
export function summarizeLatency(records: LatencyRecord[], kind?: string): LatencySummary;
export function createVoiceLatencyTracker(options?: TrackerOptions): {
  speechHeard(timing: { lastSpeechAt: number | null; committedAt: number }): void;
  speechEnded(at?: number): void;
  label(kind: string): void;
  measure(name: LatencyMetric, ms: number): void;
  stage(name: LatencyMetric, delayMs?: number): void;
  audible(options: { substantive: boolean; delayMs?: number }): void;
  interruptRequested(at?: number): void;
  interruptSilenced(): void;
  currentTurn(): LatencyRecord;
  records(): LatencyRecord[];
  summary(kind?: string): LatencySummary;
};
