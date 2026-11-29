// Stored speech feedback is plain display metadata, never model input or a
// replacement for signed reply content. Reject arbitrary markup and line breaks.
export function normalizeVoiceAcknowledgment(value) {
  if (typeof value !== "string" || value.length > 80 || value !== value.trim()) return undefined;
  return /^[\p{L}\p{N} ,.'’!?…-]+[.!?…]$/u.test(value) ? value : undefined;
}
