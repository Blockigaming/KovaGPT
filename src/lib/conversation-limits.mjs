export const CONVERSATION_TOKEN_LIMITS = Object.freeze({
  free: Object.freeze({ instant: 27_000, reasoning: 27_000 }),
  plus: Object.freeze({ instant: 54_000, reasoning: 256_000 }),
  pro: Object.freeze({ instant: 128_000, reasoning: 400_000 }),
});

export const CONVERSATION_LIMIT_MESSAGE =
  "You've reached the maximum length for this conversation. Start a new chat to keep talking.";

const encoder = new TextEncoder();

/** Estimate transcript tokens consistently across browsers and the chat API. */
export function conversationTextTokens(text) {
  return Math.ceil(encoder.encode(text).byteLength / 3);
}

// Generated PNGs are stored as Markdown for rendering. Only their label and
// accompanying text belong in the next model request or transcript estimate.
export function conversationMessageText({ role, content }) {
  if (role !== "assistant" || !content.startsWith("![")) return content;
  return content.replace(
    /^!\[(generated image|Animation sprite sheet|Sticker pack sprite sheet)\]\(data:image\/png;base64,[A-Za-z0-9+/]+={0,2}\)/u,
    "[$1]",
  );
}

export function conversationTokens(messages) {
  return messages.reduce(
    (total, message) => total + conversationTextTokens(conversationMessageText(message)),
    0,
  );
}

export function conversationTokenLimit(tier, reasoning) {
  const limits = Object.hasOwn(CONVERSATION_TOKEN_LIMITS, tier)
    ? CONVERSATION_TOKEN_LIMITS[tier]
    : CONVERSATION_TOKEN_LIMITS.free;
  return reasoning ? limits.reasoning : limits.instant;
}

export function conversationSendLimitMessage(messages, draft, tier, reasoning) {
  const used = conversationTokens(messages);
  const limit = conversationTokenLimit(tier, reasoning);
  if (used >= limit) return CONVERSATION_LIMIT_MESSAGE;
  if (used + conversationTextTokens(draft) > limit) {
    return "This message would exceed the conversation limit. Shorten it or start a new chat.";
  }
  return null;
}

export function conversationHistoryForSend(conversation, edit) {
  if (!conversation) return [];
  const { id, messages } = conversation;
  if (edit?.conversationId !== id) return messages;
  const editIndex = messages.findIndex((message) => message.id === edit.messageId);
  return editIndex < 0 ? messages : messages.slice(0, editIndex);
}
