// Only project fields intended for display. Never forward bodies, snippets or tool arguments.
const text = (value) =>
  typeof value === "string"
    ? value
        .replace(/[\u202a-\u202e\u2066-\u2069]/gu, "")
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, 160)
    : "";
export function activityResultCards(tool, out) {
  if (!out || typeof out !== "object" || out.error) return [];
  if (tool === "gmail_search" || tool === "gmail_read_message") {
    const rows = tool === "gmail_search" ? out.messages : [out];
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, 12).flatMap((row) => {
      const id = row?.threadId ?? row?.id;
      if (typeof id !== "string" || !/^[a-f0-9]{1,64}$/iu.test(id)) return [];
      const subject =
        typeof row.subject === "string"
          ? row.subject.replace(/^<<<UNTRUSTED_SUBJECT>>>\n|\n<<<END_UNTRUSTED_SUBJECT>>>$/gu, "")
          : "";
      return [
        {
          title: text(subject) || "Gmail message",
          subtitle: text(row.date),
          url: "https://mail.google.com/mail/u/0/#all/" + id,
        },
      ];
    });
  }
  if (
    tool === "github_read" &&
    typeof out.repository === "string" &&
    /^[\w.-]+\/[\w.-]+$/u.test(out.repository)
  ) {
    const base = "https://github.com/" + out.repository;
    if (Array.isArray(out.results))
      return out.results.slice(0, 10).flatMap((item) => {
        if (!Number.isSafeInteger(item?.number) || item.number <= 0) return [];
        return [
          {
            title: text(item.title) || "#" + item.number,
            subtitle: out.repository + " · #" + item.number,
            url: base + (out.operation === "pulls" ? "/pull/" : "/issues/") + item.number,
          },
        ];
      });
    if (out.url === base) return [{ title: out.repository, subtitle: text(out.path), url: base }];
  }
  return [];
}
