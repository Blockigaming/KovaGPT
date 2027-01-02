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
  if (effect && ![10, 20, 30].includes(seconds))
    return { error: "Choose a sound effect length of 10, 20, or 30 seconds." };
  if (!effect && (seconds < 90 || seconds > 300 || (clock && Number(clock[2]) >= 60)))
    return { error: "Choose a music length between 1:30 and 5:00." };
  if (text.length > 500)
    return { error: "Please shorten the audio description to 500 characters." };
  return { kind: effect ? "effect" : "music", seconds, prompt: text };
}

export function audioReply({ kind, seconds, prompt }) {
  const effect = kind === "effect";
  const length = effect
    ? seconds + "-second"
    : Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  // Use the brief, not a claim about listening to the finished recording.
  const brief = prompt
    .trim()
    .replace(
      /^(?:(?:can|could|would) you )?(?:please )?(?:make|create|generate|compose|produce|record)\s+(?:me\s+)?(?:an?\s+)?/i,
      "",
    )
    .replace(/\b(?:\d+:\d{2}|\d+(?:\.\d+)?[ -]*(?:minutes?|mins?|m|seconds?|secs?|s))\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(?:sound effects?|sfx|sound of|soundscape|instrumental|music|track)\b\s*(?:of |with |for |about )?/i,
      "",
    )
    .replace(/\s+instrumental$/i, "")
    .replace(/[.!?,; ]+$/g, "")
    .replace(/[\\\x60*_{}[\]()<>#|~$]/g, "\\$&");
  const subject =
    brief && !/https?:|www\.|@|:\/\//i.test(brief) && brief.length <= 125 ? " around " + brief : "";
  const intro = effect
    ? "I built a " + length + " loop" + subject + "."
    : "I made a " + length + " instrumental" + subject + ".";
  const tip = effect
    ? /\brain\b/i.test(brief)
      ? "Try it at low volume under dialogue so the patter fills the gaps between words. It loops until you stop it."
      : "Let it loop for a continuous background, or download one pass to place exactly where you want it."
    : /\bpiano\b/i.test(brief)
      ? "If you’re pairing it with video, try cutting on the piano notes and letting the last chord ring over the final shot."
      : "For a shorter edit, try starting on a strong beat and ending where the melody resolves.";
  return intro + " " + tip + "\n\nDownload the audio before refreshing to keep a copy.";
}
