import { useRef, useState, useEffect } from "react";
import { Pause, Square, RotateCcw, Download, LoaderCircle, Volume2 } from "lucide-react";

// Blend the tail into the head before repeating a single decoded buffer.
// Web Audio schedules repeats on the sample clock, without network or timer gaps.
function blendLoop(buffer: AudioBuffer) {
  const n = buffer.length,
    fade = Math.min(Math.floor(n / 4), Math.round(buffer.sampleRate * 0.06));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const samples = buffer.getChannelData(c);
    for (let i = 0; i < fade; i++) {
      const mix = 0.5 - 0.5 * Math.cos((Math.PI * i) / Math.max(1, fade - 1));
      samples[n - fade + i] = samples[n - fade + i] * (1 - mix) + samples[i] * mix;
    }
  }
  return fade / buffer.sampleRate;
}
export function EffectLoop({ blob, url, kind }: { blob: Blob; url: string; kind: string }) {
  const effect = kind === "effect";

  const [duration, lengthChanged] = useState(0);
  const [position, move] = useState(0);
  const [muted, mute] = useState(false);
  const gain = useRef<GainNode | null>(null);
  function elapsedTime() {
    const source = node.current;
    if (!source?.buffer || !ctx.current) return offset.current;
    const end = source.buffer.duration,
      begin = source.loopStart,
      t = ctx.current.currentTime - start.current;
    return t < end ? t : source.loop ? begin + ((t - end) % (end - begin)) : end;
  }
  useEffect(() => {
    const audio = fallback.current;
    if (!audio) return;

    function pauseOther(e: Event) {
      if ((e as CustomEvent).detail === audio) return;
      audio?.pause();
      if (node.current) stop(true);
      else if (state === "Loading") stop();
    }
    document.addEventListener("kova-playing", pauseOther);
    return () => document.removeEventListener("kova-playing", pauseOther);
  });

  const ctx = useRef<AudioContext | null>(null),
    node = useRef<AudioBufferSourceNode | null>(null),
    cache = useRef<AudioBuffer | null>(null),
    offset = useRef(0),
    start = useRef(0),
    revision = useRef(0);
  const fallback = useRef<HTMLAudioElement>(null);
  const [native, setNative] = useState(false);
  const [state, set] = useState("Play");
  function stop(pause = false) {
    revision.current++;
    const sound = node.current;
    offset.current = pause ? elapsedTime() : 0;
    move(offset.current);
    sound?.stop();
    sound?.disconnect();
    node.current = null;
    set(pause ? "Resume" : "Play");
  }
  useEffect(() => {
    const audio = fallback.current;
    return () => {
      audio?.pause();
      revision.current++;
      node.current?.stop();
      void ctx.current?.close();
      ctx.current = null;
    };
  }, []);
  useEffect(() => {
    if (state !== "Pause" || native) return;
    const timer = setInterval(() => move(elapsedTime()), 150);
    return () => clearInterval(timer);
  }, [state, native]);
  async function playNative(audio: HTMLAudioElement, id: number) {
    try {
      await audio.play();
    } catch {
      if (revision.current === id) set("Retry");
    }
  }
  async function play(force = false) {
    document.dispatchEvent(new CustomEvent("kova-playing", { detail: fallback.current }));
    if (native) {
      const a = fallback.current!;
      if (!a.paused) a.pause();
      else await playNative(a, ++revision.current);
      return;
    }
    if (!force && state === "Pause") {
      stop(true);
      return;
    }
    const id = ++revision.current;
    set("Loading");
    try {
      const context = (ctx.current ??= new AudioContext());
      let timer: number | undefined;
      try {
        await Promise.race([
          context.resume(),
          new Promise<never>((_, reject) => {
            timer = window.setTimeout(() => reject(new Error("Audio device unavailable")), 3500);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (id !== revision.current) return;
      if (!cache.current) {
        const decoded = await context.decodeAudioData(await blob.arrayBuffer());
        if (revision.current !== id) return;
        cache.current = decoded;
      }
      if (revision.current !== id) return;
      const source = context.createBufferSource();
      source.buffer = cache.current;
      if (effect && !prepared.current) {
        prepared.current = true;
        loopStart.current = blendLoop(cache.current);
      }
      source.loop = effect;
      source.loopStart = loopStart.current;
      source.loopEnd = cache.current.duration;
      if (!gain.current) {
        gain.current = context.createGain();
        gain.current.connect(context.destination);
      }
      gain.current.gain.value = muted ? 0 : 1;
      source.connect(gain.current);
      source.onended = () => {
        if (node.current === source) stop();
      };
      lengthChanged(cache.current.duration);
      node.current = source;
      start.current = context.currentTime - offset.current;
      source.start(0, offset.current);
      set("Pause");
    } catch {
      if (id === revision.current) {
        // A device can support HTML audio even when Web Audio is unavailable.
        // Keep the selected position and use this same user gesture to play.
        const audio = fallback.current;
        if (!audio) return;
        node.current?.disconnect();
        node.current = null;
        setNative(true);
        if (offset.current) audio.currentTime = offset.current;
        await playNative(audio, id);
      }
    }
  }
  const prepared = useRef(false),
    loopStart = useRef(0);
  function seek(t: number) {
    const target = Math.max(0, Math.min(duration - 0.001, t));
    if (native) fallback.current!.currentTime = target;
    const active = !!node.current;
    if (active) stop();
    offset.current = target;
    move(target);
    if (active) void play(true);
  }
  const busy = state === "Loading",
    playing = state === "Pause";
  function clock(t: number) {
    return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
  }
  const name = effect ? "Sound effect" : "Instrumental";
  return (
    <div className="kova-track" data-chat-audio={kind} role="group" aria-label={name}>
      <audio
        hidden
        ref={fallback}
        src={url || undefined}
        preload="metadata"
        loop={effect}
        muted={muted}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) lengthChanged(e.currentTarget.duration);
        }}
        onTimeUpdate={(e) => {
          if (native) move(e.currentTarget.currentTime);
        }}
        onPlay={() => set("Pause")}
        onPause={(e) => set(e.currentTarget.currentTime ? "Resume" : "Play")}
        onEnded={(e) => {
          if (!effect) {
            e.currentTarget.currentTime = 0;
            stop();
          }
        }}
      />
      <div className="kt-info">
        <div className="kt-art" aria-hidden="true">
          <svg
            width="46"
            height="46"
            viewBox="0 0 48 48"
            fill="none"
            stroke="white"
            strokeWidth="4"
            strokeLinecap="round"
          >
            <path d="M6 21v6m7-13v20m7-26v32m7-22v12m7-8v12m7-12v5" />
            <path
              d="M36 2Q36 12 46 12Q36 12 36 22Q36 12 26 12Q36 12 36 2"
              fill="white"
              stroke="none"
            />
          </svg>
        </div>
        <div>
          <div className="kt-name">{name}</div>
          <span>Kova AI · {effect ? "Loop" : "Music"}</span>
        </div>
        <a
          href={url || undefined}
          download={"Kova-" + kind + ".mp3"}
          aria-label="Download audio"
          title="Download audio"
        >
          <Download size={20} />
        </a>
      </div>
      <div className="kt-time">
        <span>{clock(position)}</span>
        <input
          aria-label="Playback position"
          aria-valuetext={clock(position) + " of " + clock(duration)}
          type="range"
          min={0}
          max={duration}
          step={0.01}
          value={position}
          disabled={busy || !duration}
          onChange={(e) => seek(+e.target.value)}
          style={{
            backgroundImage:
              "linear-gradient(to right,currentColor " +
              (duration ? (position / duration) * 100 : 0) +
              "%,var(--rail) 0)",
          }}
        />
        <span>{clock(duration)}</span>
      </div>
      <div className="kt-controls">
        <button
          type="button"
          aria-label="Stop"
          title="Stop and rewind"
          onClick={() => {
            if (native) {
              fallback.current!.pause();
              fallback.current!.currentTime = 0;
            }
            stop();
          }}
        >
          <Square size={32} fill="currentColor" />
        </button>
        <button
          type="button"
          disabled={busy || !duration}
          aria-label="Back 10 seconds"
          onClick={() => seek(position - 10)}
        >
          <RotateCcw />
          <span>10</span>
        </button>
        <button
          type="button"
          className="kt-play"
          disabled={busy}
          aria-label={state}
          onClick={() => void play()}
        >
          {busy ? (
            <LoaderCircle />
          ) : playing ? (
            <Pause fill="currentColor" />
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z" />
            </svg>
          )}
        </button>
        <button
          type="button"
          disabled={busy || !duration}
          aria-label="Forward 10 seconds"
          onClick={() => seek(position + 10)}
        >
          <RotateCcw style={{ transform: "scaleX(-1)" }} />
          <span>10</span>
        </button>
        <button
          type="button"
          aria-label={muted ? "Unmute" : "Mute"}
          disabled={busy}
          onClick={() => {
            if (gain.current) gain.current.gain.value = muted ? 1 : 0;
            mute(!muted);
          }}
        >
          {muted ? (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              aria-hidden="true"
            >
              <path d="M11 5 6 9H3v6h3l5 4Z M16 9l6 6m0-6-6 6" />
            </svg>
          ) : (
            <Volume2 />
          )}
        </button>
      </div>
    </div>
  );
}
