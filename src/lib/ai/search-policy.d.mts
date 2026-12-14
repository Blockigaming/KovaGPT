export const SEARCH_TRIGGER: RegExp;
export const NEWS_TRIGGER: RegExp;
export function searchProviderTimeoutMs(
  configured: string | undefined,
  stageTimeoutMs?: number,
): number;
export function webSearchOptOut(value: unknown): boolean;
export function shouldAutoResearch(value: unknown, preference?: boolean): boolean;
export function webResearchPlan(
  mode: string,
  value: unknown,
): { queries: string[]; limit: number; perQueryLimit: number; timeoutMs: number };
export function isExplicitWebSearchRequest(value: unknown): boolean;
export function classifySearchProviderError(error: unknown): {
  status: number | null;
  code: string;
};
