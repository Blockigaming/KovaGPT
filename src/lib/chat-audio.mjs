const numbers = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

// Normalize duration tokens only. Keep the original provider prompt unchanged.
function durationText(text) {
  return text
    .replace(/\s+/g, " ")
    .replace(
      /\b(one|two|three|four|\d+) and a half minutes?\b/gi,
      (_, n) => String((numbers[n.toLowerCase()] ?? Number(n)) + 0.5) + " minutes",
    )
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\b(\d+)m(?=\d+s\b)/gi, "$1m ")
    .replace(
      /\b(?:(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -])?([a-z]+)(?=[ -]+(?:minutes?|mins?|seconds?|secs?)\b)/gi,
      (match, tens, word) => {
        const n = numbers[word.toLowerCase()];
        if (typeof n !== "number" || (tens && n > 9)) return match;
        return String(n + (tens ? numbers[tens.toLowerCase()] : 0));
      },
    );
}

const duration =
  /\b(?:(\d+):(\d{2})|(\d+(?:\.\d+)?)[ -]*(?:minutes?|mins?|m)\b(?:[\s,]+(?:and\s+)?(\d+)[ -]*(?:seconds?|secs?|s)\b)?|(\d+(?:\.\d+)?)[ -]*(?:seconds?|secs?|s)\b)/i;

// Route only direct creation requests. Never interpret history or model output as a command.
export function parseAudio(text) {
  const q = text.trim().toLowerCase().replace(/\s+/g, " ");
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
  // Text edits and requests about audio must not spend provider credits.
  if (
    /\b(?:describe|description|table|notes?|essay|ideas?|title|caption|review|analysis|summary|email|message|sentence|paragraph|explanation|workout|to beat|to track|keep track|it sound like|this sound like)\b/.test(
      head,
    )
  )
    return null;
  const effect =
    /\b(?:sound effects?|sfx|sound of|(?:a|the) sound like|ambient sounds?|soundscape|rain sounds?|ocean sounds?)\b/.test(
      head,
    );
  if (!effect && !/\b(?:music|song|track|instrumental|beat|soundtrack|jingle|melody)\b/.test(head))
    return null;
  if (text.length > 500)
    return { error: "Please shorten the audio description to 500 characters." };
  const normalized = durationText(q);
  const match = normalized.match(duration);
  // A timed fade or intro describes a section, not a second requested length.
  const rest = match ? normalized.slice(match.index + match[0].length) : "";
  const extra = rest.match(duration);
  if (
    (extra &&
      !/^[ -]+(?:fade|crossfade|intro|outro|transition)\b/.test(
        rest.slice(extra.index + extra[0].length),
      )) ||
    /\b(?:\d+[- ]*(?:h|hrs?)|hours?|hundred|thousand)\b|\d+\s*(?:-|to|or)\s*\d+\s*(?:s|m|seconds?|minutes?)\b|\d+:\d+:\d+/.test(
      normalized,
    )
  )
    return {
      error: effect
        ? "Choose one length of 10, 20, or 30 seconds."
        : "Choose one music length between 1:30 and 5:00.",
    };
  const seconds = match
    ? Number(match[1] ?? match[3] ?? 0) * 60 + Number(match[2] ?? match[4] ?? match[5] ?? 0)
    : effect
      ? 30
      : 90;
  if (effect && ![10, 20, 30].includes(seconds))
    return { error: "Choose a sound effect length of 10, 20, or 30 seconds." };
  if (
    !effect &&
    (seconds < 90 || seconds > 300 || !Number.isInteger(seconds) || Number(match?.[2]) >= 60)
  )
    return { error: "Choose a music length between 1:30 and 5:00." };
  return { kind: effect ? "effect" : "music", seconds, prompt: text };
}

export function audioReply({ kind, seconds, prompt }) {
  const effect = kind === "effect";
  const length = effect
    ? seconds + "-second"
    : Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  // Use the brief, not a claim about listening to the finished recording.
  const brief = durationText(prompt)
    .trim()
    .replace(
      /^(?:(?:can|could|would) you )?(?:please )?(?:make|create|generate|compose|produce|record)\s+(?:me\s+)?(?:an?\s+)?/i,
      "",
    )
    .replace(duration, "")
    .replace(/[,;]\s*(?:include|add|give|write)\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(?:sound effects?|sfx|sound of|soundscape|instrumental|music|track)\b\s*(?:of |with |for |about )?/i,
      "",
    )
    .replace(/\s+instrumental(?=\s+with\b|[.!?,; ]*$)/i, "")
    .replace(/^[,:; -]+|[.!?,; ]+$/g, "")
    .replace(/(?:^|\s)(?:for|lasting|that is|that lasts|of|with)(?:\s+long)?$/i, "")
    .replace(/^(?:song|beat|jingle|soundtrack|melody)$/i, "")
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
