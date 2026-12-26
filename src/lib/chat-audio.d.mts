export function parseAudio(
  text: string,
): null | { error: string } | { kind: "music" | "effect"; seconds: number; prompt: string };
