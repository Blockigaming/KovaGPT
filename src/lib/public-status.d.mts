export type ApplicationHealth = {
  state: "responding" | "unverified";
  detail: string;
  checkedAt: string;
};

export function checkApplicationHealth(
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<ApplicationHealth>;
