import { EffectLoop } from "./EffectLoop";
import { useEffect, useRef, useState } from "react";
import { Music2, AudioLines, Download, ArrowUp, RotateCcw } from "lucide-react";
import "./audio-preview.css";
const clock = (s: number) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
type Input = { kind: "music" | "effect"; seconds: number; prompt: string };
const ideas = {
  music: [
    "Warm Rhodes and a soft hip-hop beat, 86 BPM",
    "Dreamy synths over a pulsing bass, 112 BPM",
    "Gentle piano with airy echoes, 72 BPM",
  ],
  effect: [
    "Rain tapping against a window",
    "A wave rolling onto a quiet beach",
    "A bright glass chime with a long tail",
  ],
};
export function AudioPreview({
  render,
  offline = false,
}: {
  render: (data: Input, signal: AbortSignal) => Promise<Blob>;
  offline?: boolean;
}) {
  const [kind, choose] = useState<Input["kind"]>("music"),
    [prompt, edit] = useState(""),
    [seconds, duration] = useState(90);
  const [busy, setBusy] = useState(false),
    [error, warn] = useState(""),
    [clip, result] = useState<{ blob: Blob; url: string; data: Input } | null>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url);
    },
    [clip],
  );
  const music = kind === "music";
  async function generate() {
    if (current.current || !prompt.trim()) return;
    const ctrl = new AbortController();
    current.current = ctrl;
    setBusy(true);
    warn("");
    try {
      const data = { kind, prompt: prompt.trim(), seconds };
      const blob = await render(data, ctrl.signal);
      if (!ctrl.signal.aborted) result({ blob, data, url: URL.createObjectURL(blob) });
    } catch (e) {
      if (!ctrl.signal.aborted) warn(e instanceof Error ? e.message : "Could not create audio.");
    } finally {
      if (current.current === ctrl) {
        current.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="audio-studio">
      <div className="audio-switch">
        {(["music", "effect"] as const).map((k) => (
          <button
            key={k}
            type="button"
            disabled={busy}
            aria-pressed={kind === k}
            onClick={() => {
              if (kind !== k) {
                choose(k);
                edit("");
                duration(k === "music" ? 90 : 30);
                warn("");
              }
            }}
          >
            {k === "music" ? <Music2 /> : <AudioLines />}
            {k === "music" ? "Music" : "Sound effects"}
          </button>
        ))}
      </div>
      <small>
        {music
          ? "Instrumental · 1:30 to 5:00"
          : "One clip loops locally until you pause or stop. Replays use no credits."}
      </small>
      <div className="audio-draft">
        <textarea
          disabled={busy}
          aria-label="Describe audio"
          maxLength={500}
          value={prompt}
          onChange={(e) => edit(e.target.value)}
          placeholder={
            music
              ? "Describe the mood, instruments and tempo…"
              : "Describe a sound, its setting and distance…"
          }
        />
        <div className="audio-row">
          {music ? (
            <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
              <input
                aria-label="Music length"
                aria-valuetext={clock(seconds)}
                type="range"
                min="90"
                max="300"
                step="1"
                value={seconds}
                disabled={busy}
                style={{ minWidth: 0, width: "100%", accentColor: "#3779ed" }}
                onChange={(e) => duration(Number(e.target.value))}
              />
              <output style={{ marginRight: 8 }}>{clock(seconds)}</output>
            </label>
          ) : (
            [10, 20, 30].map((n) => (
              <button
                type="button"
                key={n}
                disabled={busy}
                aria-pressed={seconds === n}
                onClick={() => duration(n)}
              >
                {n}s
              </button>
            ))
          )}
          <button
            type="button"
            className="audio-go"
            disabled={!busy && !prompt.trim()}
            onClick={() => (busy ? current.current?.abort() : void generate())}
          >
            {busy ? "Cancel" : clip ? "New take" : "Create"}
            {!busy && (clip ? <RotateCcw /> : <ArrowUp />)}
          </button>
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      {busy && <div role="status">Creating your {music ? "instrumental" : "sound effect"}…</div>}
      {clip ? (
        <div className="audio-result">
          <div className="audio-row">
            <strong>
              {clip.data.kind === "music" ? "Instrumental" : "Sound effect"} ·{" "}
              {clock(clip.data.seconds)}
            </strong>
            <a
              aria-label="Download audio"
              download={"Kova-" + clip.data.kind + (offline ? ".wav" : ".mp3")}
              href={clip.url}
            >
              <Download />
            </a>
          </div>
          <p>{clip.data.prompt}</p>
          {clip.data.kind === "effect" ? (
            <EffectLoop key={clip.url} blob={clip.blob} url={clip.url} />
          ) : (
            <audio key={clip.url} aria-label="Your audio" controls src={clip.url} />
          )}
        </div>
      ) : (
        <div className="audio-ideas">
          <small>Try a prompt</small>
          {ideas[kind].map((i) => (
            <button type="button" disabled={busy} key={i} onClick={() => edit(i)}>
              {i}
            </button>
          ))}
        </div>
      )}
      <small>
        {offline
          ? "Offline demo · Synthesized locally. Try piano, synth, rain, waves or chimes. This does not demonstrate AI sound quality."
          : "Private preview · Original audio only. ElevenLabs uses existing credits. Cancelling may still use a take. Download to keep your take."}
      </small>
    </div>
  );
}
