export type WebsiteActivity = {
  hostname: string;
  label: string;
  status: "running" | "done" | "failed";
};
export function providerWebsiteActivity(event: unknown): WebsiteActivity[];
export function createWebsiteProgress(
  emit: (
    activity: WebsiteActivity & { activity_id: string; parent_id: string; tool: "read_source" },
  ) => void,
  parentId: string,
  limit?: number,
): {
  observe: (activity: WebsiteActivity) => void;
  finish: (sources?: ReadonlyArray<{ url: string }>) => void;
};
