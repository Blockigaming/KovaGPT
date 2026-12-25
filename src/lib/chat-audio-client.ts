import { authFetch } from "@/lib/auth-fetch";

import { parseAudio } from "@/lib/chat-audio.mjs";
export const clips = new Map<string, { blob: Blob; kind: string }>();
export function audioIntent(text: string) {
  return import.meta.env.VITE_KOVA_AUDIO_PREVIEW === "true" ? parseAudio(text) : null;
}
export async function renderChatAudio(
  owner: string,
  id: string,
  data: NonNullable<ReturnType<typeof audioIntent>>,
  signal: AbortSignal,
) {
  if ("error" in data) return data.error;
  try {
    const r = await authFetch("/api/audio-preview", {
      method: "POST",
      headers: { "X-Kova-Owner": owner, "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.any([signal, AbortSignal.timeout(255000)]),
    });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("audio/"))
      return r.status === 429
        ? "Your three audio preview takes have been used."
        : r.status === 402
          ? "Audio is unavailable because the existing credit limit could not be verified."
          : "I couldn’t generate that audio. Check your preview access or try an original description.";
    const blob = await r.blob();
    signal.throwIfAborted();
    clips.set(owner + ":" + id, { blob, kind: data.kind });
    return data.kind === "music"
      ? "Here’s your instrumental. Download it before refreshing."
      : "This sound loops until you pause or stop it. Download it before refreshing.";
  } catch {
    return "Audio generation was interrupted.";
  }
}
