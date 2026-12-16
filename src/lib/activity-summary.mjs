/** "1 result", "3 results": activity lines read as plain English. */
export function countLabel(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** A search line names the query only when there was one. */
export function searchSummary(service, query, count, noun) {
  const trimmed = String(query ?? "").trim();
  return `Searched ${service}${trimmed ? `: "${trimmed}"` : ""} (${countLabel(count, noun)})`;
}

/** Older saved lines said "(1 results)", 'Searched Drive: ""' and "event(s)". */
export function tidyActivitySummary(summary) {
  return String(summary)
    .replace(/^(Searched [^:]+): ""/, "$1")
    .replace(/\((1) (result|file)s\)/, "($1 $2)")
    .replace(/(\d+) calendar event\(s\)/, (_, count) =>
      countLabel(Number(count), "calendar event"),
    );
}
