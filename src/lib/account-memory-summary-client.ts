import { fetchForPrincipal } from "@/lib/chat-summary-snapshot.mjs";
import { validAccountMemoryText } from "@/lib/account-memory-summary.mjs";

export type AccountMemorySnapshot = {
  text: string;
  version: string | null;
  sourceId: string | null;
};
export class MemorySummaryRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function parseSummary(response: Response): Promise<AccountMemorySnapshot> {
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new MemorySummaryRequestError(
      typeof data?.error === "string" ? data.error : "Memory could not be updated.",
      response.status,
    );
  if (
    !data ||
    !validAccountMemoryText(data.text) ||
    !(data.version === null || typeof data.version === "string") ||
    !(data.sourceId === null || typeof data.sourceId === "string")
  )
    throw new Error("Memory summary is unavailable.");
  return { text: data.text, version: data.version, sourceId: data.sourceId };
}
export async function fetchAccountMemorySummary(ownerId: string, signal?: AbortSignal) {
  return parseSummary(await fetchForPrincipal(ownerId, "/api/memory?accountSummary=1", { signal }));
}
export async function saveAccountMemorySummary(
  ownerId: string,
  text: string,
  expectedVersion: string | null,
) {
  return parseSummary(
    await fetchForPrincipal(ownerId, "/api/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation: "save_account_summary", text, expectedVersion }),
      signal: AbortSignal.timeout(20_000),
    }),
  );
}
