export function parseDeveloperStandaloneAgentRun(
  method: string,
  params: URLSearchParams,
  body?: unknown,
): { params: URLSearchParams; body: Record<string, unknown> | undefined };

export function assertDeveloperStandaloneAgentBatch(
  row: unknown,
  id: string,
  scope: { projectId: string; keyId: string },
): void;
