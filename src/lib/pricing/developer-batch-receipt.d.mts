export function projectDeveloperBatchReceipt(
  operation: string,
  input: Record<string, unknown>,
  row: unknown,
  scope: { ownerId: string; projectId: string; keyId: string },
): Record<string, unknown>;
