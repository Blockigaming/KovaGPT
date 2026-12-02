export function runEnterpriseFeature<T>(input: {
  signal: AbortSignal;
  units: Record<string, number>;
  reserve: () => Promise<void>;
  recheck: () => Promise<void>;
  execute: () => Promise<{ costMicros: number; value: T }>;
  finish: (units: Record<string, number> | null, costMicros: number | null) => Promise<boolean>;
}): Promise<T>;
export function enterpriseCostMicros(minorUnits: unknown): number;
