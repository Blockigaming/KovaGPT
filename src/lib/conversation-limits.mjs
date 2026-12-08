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

export function conversationTokens(messages) {
  return messages.reduce((total, message) => total + conversationTextTokens(message.content), 0);
}

export function conversationTokenLimit(tier, reasoning) {
  const limits = Object.hasOwn(CONVERSATION_TOKEN_LIMITS, tier)
    ? CONVERSATION_TOKEN_LIMITS[tier]
    : CONVERSATION_TOKEN_LIMITS.free;
  return reasoning ? limits.reasoning : limits.instant;
}
