export function runEnterpriseFeature<T>(input: {
  signal: AbortSignal;
  units: Record<string, number>;
  reserve: () => Promise<void>;
  recheck: () => Promise<void>;
  dispatch?: () => Promise<boolean>;
  execute: () => Promise<{ costMicros: number; value: T; units?: Record<string, number> }>;
  finish: (units: Record<string, number> | null, costMicros: number | null) => Promise<boolean>;
}): Promise<T>;
export function enterpriseCostMicros(minorUnits: unknown): number;
export function enterpriseReceiptUnits(
  actual: unknown,
  reserved: Record<string, number>,
): Record<string, number>;
