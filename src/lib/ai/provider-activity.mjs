import { activityHostname } from "../activity-display.mjs";

/**
 * Website steps observed in one provider search event. Reasoning, arguments,
 * page text, and full URLs are never copied, even if a provider sends them
 * alongside these events.
 */
export function providerWebsiteActivity(event) {
  if (!["response.output_item.added", "response.output_item.done"].includes(event?.type)) return [];
  const item = event.item;
  if (item?.type !== "web_search_call") return [];
  const finished = event.type === "response.output_item.done";
  const done = finished && item.status === "completed";
  const failed = item.status === "failed";
  const action = item.action;
  if (["open_page", "find_in_page"].includes(action?.type)) {
    const hostname = activityHostname(action.url);
    if (!hostname) return [];
    if (failed) return [{ hostname, label: `Could not read ${hostname}`, status: "failed" }];
    const verb =
      action.type === "open_page" ? (done ? "Opened" : "Opening") : done ? "Read" : "Reading";
    return [{ hostname, label: `${verb} ${hostname}`, status: done ? "done" : "running" }];
  }
  if (!done || action?.type !== "search" || !Array.isArray(action.sources)) return [];
  return action.sources.flatMap((source) => {
    const hostname = activityHostname(source?.url);
    return hostname ? [{ hostname, label: `Found a source on ${hostname}`, status: "done" }] : [];
  });
}

/**
 * Turns observed websites into one live row each, nested under their search.
 * A site that was opened keeps that wording when it is also listed as a source.
 */
export function createWebsiteProgress(emit, parentId, limit = 12) {
  const sites = new Map();
  const send = (site) =>
    emit({
      activity_id: `${parentId}-site-${site.index}`,
      parent_id: parentId,
      tool: "read_source",
      label: site.label,
      status: site.status,
      hostname: site.hostname,
    });
  const observe = ({ hostname, label, status }) => {
    const known = sites.get(hostname);
    if (!known && sites.size >= limit) return;
    if (known && label.startsWith("Found a source on ")) return;
    if (known?.label === label && known.status === status) return;
    const site = { hostname, label, status, index: known?.index ?? sites.size };
    sites.set(hostname, site);
    send(site);
  };
  return {
    observe,
    /** Settle every site; a row must never keep spinning after its search ended. */
    finish(sources = []) {
      const succeeded = new Set(sources.map((source) => activityHostname(source.url)));
      for (const site of sites.values())
        if (site.status === "running")
          observe(
            succeeded.has(site.hostname)
              ? { hostname: site.hostname, label: `Opened ${site.hostname}`, status: "done" }
              : {
                  hostname: site.hostname,
                  label: `Could not finish reading ${site.hostname}`,
                  status: "failed",
                },
          );
      for (const hostname of succeeded)
        if (hostname) observe({ hostname, label: `Found a source on ${hostname}`, status: "done" });
    },
  };
}
