// Hydration can replace a conversation with an equivalent object while the
// project copy is in flight. Compare the revision, never just the id or reference.
function sameProjectChatVersion(chat, source) {
  return (
    chat &&
    chat.id === source.id &&
    chat.createdAt === source.createdAt &&
    chat.updatedAt === source.updatedAt &&
    chat.title === source.title &&
    Boolean(chat.pinned) === Boolean(source.pinned) &&
    chat.pinnedAt === source.pinnedAt &&
    Boolean(chat.temporary) === Boolean(source.temporary) &&
    JSON.stringify(chat.messages) === JSON.stringify(source.messages)
  );
}

export function reconcileMovedChat(previous, principal, source) {
  if (previous.principal !== principal) return previous;
  const items = previous.items.filter((item) => !sameProjectChatVersion(item, source));
  return items.length === previous.items.length ? previous : { ...previous, items };
}

/** A project copy is already durable before this runs. Preserve a recoverable
 * original, and never remove a chat edited during that copy or after an account switch. */
export async function completeProjectChatMove({ source, isCurrent, readActive, archive, remove }) {
  if (!isCurrent()) return false;
  const current = readActive().find((chat) => chat.id === source.id);
  if (!sameProjectChatVersion(current, source)) return false;
  if (!(await archive(current)) || !isCurrent()) return false;
  const latest = readActive();
  const active = latest.find((chat) => chat.id === source.id);
  if (active && !sameProjectChatVersion(active, source)) return false;
  if (!isCurrent()) return false;
  return Boolean(await remove(latest.filter((chat) => chat.id !== source.id)));
}
