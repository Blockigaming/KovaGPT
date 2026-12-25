// Route only direct creation requests. Never interpret history or model output as a command.
export function parseAudio(text) {
  const q = text.trim().toLowerCase();
  if (
    !/^(?:(?:can|could|would) you )?(?:please )?(?:make|create|generate|compose|produce|record)\s/.test(
      q,
    )
  )
    return null;
  const head = q.split(/\b(?:about|for|with|that|featuring|using)\b/)[0];
  if (
    /\b(?:image|picture|video|code|list|website|lyrics|playlist|prompt|app|poster|cover art|tutorial|plan|script|story|poem|guide|player|visualizer)\b/.test(
      q,
    )
  )
    return null;
  const effect =
    /\b(?:sound effects?|sfx|sound of|sounds? like|ambient sounds?|soundscape|rain sounds?|ocean sounds?)\b/.test(
      head,
    );
  if (!effect && !/\b(?:music|song|track|instrumental|beat|soundtrack|jingle|melody)\b/.test(head))
    return null;
  const clock = q.match(/\b(\d+):(\d{2})\b/),
    min = q.match(/\b(\d+(?:\.\d+)?)[ -]*(?:minutes?|mins?|m)\b/),
    sec = q.match(/\b(\d+)[ -]*(?:seconds?|secs?|s)\b/);
  const seconds = clock
    ? Number(clock[1]) * 60 + Number(clock[2])
    : min || sec
      ? Math.round(Number(min?.[1] ?? 0) * 60 + Number(sec?.[1] ?? 0))
      : effect
        ? 30
        : 90;
  if (!effect && (seconds < 90 || seconds > 300 || (clock && Number(clock[2]) >= 60)))
    return { error: "Choose a music length between 1:30 and 5:00." };
  if (text.length > 500)
    return { error: "Please shorten the audio description to 500 characters." };
  return { kind: effect ? "effect" : "music", seconds: effect ? 30 : seconds, prompt: text };
}
