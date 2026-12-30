// Longest saved conversation (user + assistant messages) each plan can keep
// growing. Pro is the highest, Plus is in the middle, Free is the lowest. The
// stored-history policy still caps every plan at CHAT_HISTORY_LIMITS.messages.
export const CONVERSATION_MESSAGE_LIMITS = Object.freeze({
  free: 60,
  plus: 300,
  pro: 1000,
});

export function conversationMessageLimit(tier) {
  return CONVERSATION_MESSAGE_LIMITS[tier] ?? CONVERSATION_MESSAGE_LIMITS.free;
}

export function conversationLimitReached(tier, messageCount) {
  return Number.isFinite(messageCount) && messageCount >= conversationMessageLimit(tier);
}

export function conversationLimitMessage() {
  return "You've reached the maximum length for this conversation, but you can keep talking by starting a new chat.";
}

// Generated PNGs are stored as Markdown for rendering. Only their label and
// accompanying text belong in the next model request or count against the text limit.
export function conversationMessageText({ role, content }) {
  if (role !== "assistant" || !content.startsWith("![")) return content;
  return content.replace(
    /^!\[(generated image|Animation sprite sheet|Sticker pack sprite sheet)\]\(data:image\/png;base64,[A-Za-z0-9+/]+={0,2}\)/u,
    "[$1]",
  );
}
