export function createLiveActivityResponse(
  signal: AbortSignal,
  requestId: string,
): {
  signal: AbortSignal;
  emit: (activity: {
    activity_id: string;
    tool: string;
    label: string;
    status:
      "running" | "done" | "failed" | "canceled" | "paused" | "queued" | "partial" | "skipped";
    duration_ms?: number;
    parent_id?: string;
    hostname?: string;
    results?: { title: string; url: string; subtitle?: string }[];
  }) => void;
  run: (execute: () => Promise<Response>) => Promise<Response>;
};
