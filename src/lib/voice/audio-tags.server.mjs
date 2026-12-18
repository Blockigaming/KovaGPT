// Eleven v4 accepts open-ended performance directions. Only take explicit
// directions from the start of the current turn, never from retrieved content.
export function validAudioCue(cue) {
  return (
    typeof cue === "string" &&
    cue.length <= 160 &&
    /^(?:\[[\p{L}][\p{L}\p{M} '’,-]{0,54}\] ?){1,3}$/u.test(cue)
  );
}

export function audioCue(prompt, reply) {
  if (typeof prompt !== "string" || !reply || reply.trimStart().startsWith("[")) return "";
  const request = prompt.trim().slice(0, 400);
  const explicit = request.match(
    /^(?:use (?:the )?audio tags?\s*:?\s*)?((?:\[[^\]\n]{1,55}\]\s*){1,3})(?!\s*\[)(?=\S)/iu,
  );
  if (explicit) {
    const cue = explicit[1].trim().replace(/\]\s*\[/gu, "] [");
    return validAudioCue(cue) ? cue : "";
  }
  const spoken = request.match(
    /^(?:please )?(?:use (?:the )?audio tag |(?:answer|reply|speak) (?:in|with) (?:an? )?)([\p{L} '’-]{1,52})[:,.?!]/iu,
  );
  if (spoken) {
    const cue = "[" + spoken[1].trim() + "]";
    if (/audio tag/i.test(spoken[0]) || / (?:accent|voice|tone)\]$/iu.test(cue))
      return validAudioCue(cue) ? cue : "";
  }
  if (/^(?:please )?whisper (?:your |the |this |to me)/iu.test(request)) return "[whispers]";
  if (
    /^(?:congratulations|you did it)!/iu.test(reply) &&
    /\b(?:i|we) (?:won|passed|graduated)\b/iu.test(request)
  )
    return "[excited]";
  return "";
}
