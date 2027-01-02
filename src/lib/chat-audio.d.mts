export function parseAudio(
  text: string,
): null | { error: string } | { kind: "music" | "effect"; seconds: number; prompt: string };

export function audioReply(data: {
  kind: "music" | "effect";
  seconds: number;
  prompt: string;
}): string;
