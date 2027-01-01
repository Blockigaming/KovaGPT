type LatencyMetric =
  | "firstFeedback"
  | "firstSubstantive"
  | "firstGenerated"
  | "interrupt"
  | "endpoint"
  | "firstSegment"
  | "firstAudioBytes"
  | "opening"
  | "continuation"
  | "continuationScheduled"
  | "openingGap";
type LatencyStats = { count: number; p50: number | null; p95: number | null };
type LatencyRecord = Partial<Record<LatencyMetric, number>> & {
  kind?: string;
  speechModel?: "eleven_v4_turbo" | "eleven_v4" | "eleven_flash_v2_5";
};
type LatencySummary = Record<LatencyMetric, LatencyStats>;
type TrackerOptions = { now?: () => number; maxRecords?: number };
export const LATENCY_METRICS: readonly LatencyMetric[];
export function percentile(values: number[], p: number): number | null;
export function summarizeLatency(records: LatencyRecord[], kind?: string): LatencySummary;
export function createVoiceLatencyTracker(options?: TrackerOptions): {
  speechHeard(timing: { lastSpeechAt: number | null; committedAt: number }): void;
  speechEnded(at?: number): void;
  resetTurn(): void;
  generated(delayMs: number, modelId?: string): void;
  label(kind: string): void;
  measure(name: Exclude<LatencyMetric, "firstGenerated">, ms: number): void;
  stage(name: Exclude<LatencyMetric, "firstGenerated">, delayMs?: number): void;
  audible(options: { substantive: boolean; delayMs?: number }): void;
  interruptRequested(at?: number): void;
  interruptSilenced(): void;
  currentTurn(): LatencyRecord;
  records(): LatencyRecord[];
  summary(kind?: string): LatencySummary;
  generatedStats(kind?: string): {
    turns: number;
    measured: number;
    unmeasured: number;
    under500: number;
    atOrOver500: number;
    meanMs: number | null;
    p95Ms: number | null;
    maxMs: number | null;
  };
};
