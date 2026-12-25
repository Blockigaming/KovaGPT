import { useRef, useState, useEffect } from "react";
import { Play, Pause, Square } from "lucide-react";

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
export function EffectLoop({ blob, url }: { blob: Blob; url: string }) {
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
    if (pause && sound && ctx.current && sound.buffer) {
      const end = sound.buffer.duration,
        begin = sound.loopStart;
      const elapsed = ctx.current.currentTime - start.current;
      offset.current = elapsed < end ? elapsed : begin + ((elapsed - end) % (end - begin));
    } else offset.current = 0;
    sound?.stop();
    sound?.disconnect();
    node.current = null;
    set(pause ? "Resume" : "Play");
  }
  useEffect(
    () => () => {
      revision.current++;
      node.current?.stop();
      void ctx.current?.close();
      ctx.current = null;
    },
    [],
  );
  async function play() {
    if (state === "Pause") {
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
      if (!node.current && !prepared.current) {
        prepared.current = true;
        loopStart.current = blendLoop(cache.current);
      }
      source.loop = true;
      source.loopStart = loopStart.current;
      source.loopEnd = cache.current.duration;
      source.connect(context.destination);
      node.current = source;
      start.current = context.currentTime - offset.current;
      source.start(0, offset.current);
      set("Pause");
    } catch {
      if (id === revision.current) {
        stop();
        setNative(true);
      }
    }
  }
  const prepared = useRef(false),
    loopStart = useRef(0);
  if (native)
    return (
      <div>
        <small>Audio device unavailable. Try native playback.</small>
        <audio ref={fallback} controls loop src={url} aria-label="Looping sound effect" />
        <button
          type="button"
          onClick={() => {
            const player = fallback.current;
            if (player) {
              player.pause();
              player.currentTime = 0;
            }
          }}
        >
          Stop
        </button>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-3 [&_button]:flex [&_button]:items-center [&_button]:gap-2 [&_button]:rounded-full [&_button]:px-3 [&_button]:py-2 [&_svg]:size-4">
      <button type="button" disabled={state === "Loading"} onClick={() => void play()}>
        {state === "Pause" ? <Pause /> : <Play />}
        {state}
      </button>
      <button type="button" onClick={() => stop()}>
        <Square />
        Stop
      </button>
      <small>Loop on</small>
    </div>
  );
}
