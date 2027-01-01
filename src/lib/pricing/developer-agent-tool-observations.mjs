// These observations come from the stored, settled provider response. They are
// not live tool events, and do not imply timestamps or expose tool arguments.
export function developerAgentToolObservations(turn, output) {
  const limit = turn?.web_search_calls;
  if (limit === undefined) return [];
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 3)
    throw new Error("developer_agent_run_unavailable");
  if (!Array.isArray(output) || output.length > 128)
    throw new Error("developer_agent_run_unavailable");
  const observations = [];
  for (const item of output) {
    if (item?.type !== "web_search_call") continue;
    if (observations.length >= limit) throw new Error("developer_agent_run_unavailable");
    observations.push({
      ordinal: observations.length + 1,
      type: "web_search",
      status: ["in_progress", "searching", "completed", "failed"].includes(item.status)
        ? item.status
        : null,
    });
  }
  return observations;
}
