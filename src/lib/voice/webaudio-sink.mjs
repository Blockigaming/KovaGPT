// Gapless streaming playback on one AudioContext. Live Voice uses it in every
// browser that has Web Audio, which also covers iPhone Safari (no MP3
// MediaSource, and play() blocked unless started from a tap). Each spoken
// segment is decoded as soon as it has fully arrived and scheduled back-to-back,
// so speech still starts at the first segment instead of waiting for the whole reply.
// Signed live segments can also use 24 kHz mono PCM to play without waiting
// for complete compressed audio. Prerecorded MP3s use the same output queue.
let sharedContext = null;

const contextClass = () => globalThis.AudioContext ?? globalThis.webkitAudioContext;

export function supportsWebAudio() {
  return typeof contextClass() === "function";
}

/** True when the MediaSource sink can stream MP3 (desktop Chrome, Firefox, Safari, Android). */
export function supportsStreamingMp3() {
  return (
    typeof globalThis.MediaSource !== "undefined" &&
    globalThis.MediaSource.isTypeSupported?.("audio/mpeg") === true
  );
}

/**
 * Call synchronously from a user tap (opening Voice). iOS only lets an
 * AudioContext make sound after it was resumed inside a gesture; the same
 * context is reused for every later reply in the session.
 */
export function primeVoiceAudio() {
  try {
    const AudioContextClass = contextClass();
    if (!AudioContextClass) return;
    if (!sharedContext || sharedContext.state === "closed") sharedContext = new AudioContextClass();
    void Promise.resolve(sharedContext.resume?.()).catch(() => undefined);
    const unlock = sharedContext.createBufferSource();
    unlock.buffer = sharedContext.createBuffer(1, 1, 22050);
    unlock.connect(sharedContext.destination);
    unlock.start(0);
  } catch {
    // Audio unlock is best effort; playback reports its own error if blocked.
  }
}

export function createWebAudioSegmentSink({
  signal,
  onPlaying,
  onEnded,
  onError,
  onLevel,
  onProgress,
  onJoin,
}) {
  const AudioContextClass = contextClass();
  if (!AudioContextClass) {
    queueMicrotask(() => !signal.aborted && onError());
    return { async write() {}, async segmentEnd() {}, async end() {}, dispose() {} };
  }
  if (!sharedContext || sharedContext.state === "closed") sharedContext = new AudioContextClass();
  const context = sharedContext;
  const output = context.createAnalyser();
  output.fftSize = 256;
  output.connect(context.destination);
  let chunks = [];
  let pcmTail = new Uint8Array(0);
  const PCM_RATE = 24000;
  const PCM_BLOCK_BYTES = 3840; // 80 ms, signed 16-bit mono
  const PCM_FIRST_BLOCK_BYTES = 1920; // 40 ms to first substantive audio
  let queuedPcm = false;
  let nextBlockBytes = PCM_FIRST_BLOCK_BYTES;
  let decoding = Promise.resolve();
  let nextStart = 0;
  let firstStart = null;
  let generatedOnset = null;
  // The wait clip and reply share a clock. The reply must be scheduled AND
  // the waiting source must have finished, in either order, before reporting it.
  let afterWait = null;
  const reportReply = () => {
    if (!afterWait || afterWait.start === null || sources.has(afterWait.wait)) return;
    const { start, notify } = afterWait;
    afterWait = null;
    if (!disposed && !failed && !signal.aborted) notify(audibleDelayMs(start));
  };
  let pending = 0;
  let endRequested = false;
  let disposed = false;
  let started = false;
  let failed = false;
  let completed = false;
  let frame;
  const sources = new Set();
  // After a recorded opening: drop the continuation's leading silence and report
  // how long the listener would hear nothing between the two.
  let openingEnd = null;
  let leadTrim = false;
  let leadBuffered = new Uint8Array(0);
  // Silence that could not be held back (no speech within 300 ms) is heard
  // as part of the join, so it counts toward the reported gap.
  let leadSilenceMs = 0;
  const LEAD_MAX_BYTES = 14400; // 300 ms
  const LEAD_PAD_BYTES = 960; // 20 ms kept before the first word

  const samples = onLevel ? new Float32Array(output.fftSize) : null;
  const sample = () => {
    if (disposed) return;
    if (samples) {
      output.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const value of samples) energy += value * value;
      onLevel(Math.sqrt(energy / samples.length));
    }
    if (onProgress && firstStart !== null)
      onProgress(Math.max(0, context.currentTime - firstStart), Number.POSITIVE_INFINITY);
    frame = requestAnimationFrame(sample);
  };

  // How long until audio started at `startAt` is heard: the scheduling lead
  // plus the device's output latency (baseLatency where outputLatency is missing).
  const audibleDelayMs = (startAt) => {
    const latency = [context.outputLatency, context.baseLatency].find(
      (value) => Number.isFinite(value) && value > 0,
    );
    return Math.max(0, (startAt - context.currentTime) * 1000) + (latency ?? 0) * 1000;
  };

  const fail = () => {
    if (disposed || failed || completed || signal.aborted) return;
    failed = true;
    onError();
  };

  const finishIfDone = () => {
    if (disposed || failed || completed || signal.aborted || !endRequested || pending !== 0) {
      return;
    }
    if (!started) {
      fail();
      return;
    }
    completed = true;
    onEnded();
  };

  const resumeContext = async () => {
    if (context.state === "running") return;
    let timer;
    let abort;
    try {
      await Promise.race([
        Promise.resolve(context.resume?.()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("speech_audio_context_timeout")), 2500);
          abort = () => reject(new Error("speech_audio_context_cancelled"));
          signal.addEventListener("abort", abort, { once: true });
          if (signal.aborted) abort();
        }),
      ]);
      if (context.state !== "running") throw new Error("speech_audio_context_unavailable");
    } finally {
      clearTimeout(timer);
      if (abort) signal.removeEventListener("abort", abort);
    }
  };

  const decode = (bytes) =>
    new Promise((resolve, reject) => {
      // Callback form works on every Safari; the promise form is not universal.
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      context.decodeAudioData(copy, resolve, reject);
    });

  const scheduleAudio = async (audio, leadSeconds = 0.03) => {
    if (disposed || failed || signal.aborted) return;
    await resumeContext();
    if (disposed || failed || signal.aborted) return;
    // The start of a buffer can be silent. Count the first audible sample,
    // including device latency, even if it lands in a later PCM block.
    let onset = 0;
    if ((!started || afterWait?.start === null || generatedOnset) && audio.sampleRate > 0) {
      const samples = audio.getChannelData(0);
      const index = samples.findIndex((value) => Math.abs(value) > 100 / 32768);
      onset = index < 0 ? null : index / audio.sampleRate;
    }
    const source = context.createBufferSource();
    source.buffer = audio;
    source.connect(output);
    // Startup lead protects an empty timeline. A block that arrived before
    // the previous one ends can join it exactly, even with <30 ms remaining.
    const current = context.currentTime;
    const startAt = nextStart > 0 && nextStart >= current ? nextStart : current + leadSeconds;
    let gapMs;
    if (openingEnd !== null && !leadTrim) {
      gapMs = Math.max(0, Math.round((startAt - openingEnd) * 1000)) + leadSilenceMs;
      openingEnd = null;
      leadSilenceMs = 0;
    }
    nextStart = startAt + audio.duration;
    pending++;
    sources.add(source);
    source.onended = () => {
      sources.delete(source);
      pending--;
      reportReply();
      finishIfDone();
    };
    source.start(startAt);
    if (generatedOnset && onset !== null) {
      const notify = generatedOnset;
      generatedOnset = null;
      notify(audibleDelayMs(startAt + onset));
    }
    if (afterWait && afterWait.start === null && onset !== null) {
      afterWait.start = startAt + onset;
      reportReply();
    }
    if (gapMs !== undefined) onJoin?.(gapMs, audibleDelayMs(startAt));
    if (!started && onset !== null) {
      started = true;
      firstStart = startAt + onset;
      onPlaying(audibleDelayMs(firstStart));
      if (onLevel || onProgress) frame = requestAnimationFrame(sample);
    }
  };

  const enqueue = (makeAudio, leadSeconds) => {
    decoding = decoding
      .then(async () => {
        if (!disposed && !failed && !signal.aborted)
          await scheduleAudio(await makeAudio(), leadSeconds);
      })
      .catch(fail);
  };
  const enqueuePcm = (bytes, leadSeconds) => {
    enqueue(() => {
      const audio = context.createBuffer(1, bytes.byteLength / 2, PCM_RATE);
      const samples = audio.getChannelData(0);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
      return audio;
    }, leadSeconds);
  };

  const pcmLoud = (bytes, offset) =>
    Math.abs(new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getInt16(0, true)) > 100;
  const takeLead = (bytes) => {
    // Hold the continuation's first bytes until speech begins (or 300 ms), then
    // keep a 20 ms pad so the join sounds like one breath, not a cut.
    const joined = new Uint8Array(leadBuffered.byteLength + bytes.byteLength);
    joined.set(leadBuffered);
    joined.set(bytes, leadBuffered.byteLength);
    const even = joined.byteLength - (joined.byteLength % 2);
    let onset = -1;
    for (let i = 0; i < even; i += 2) {
      if (pcmLoud(joined, i)) {
        onset = i;
        break;
      }
    }
    if (onset < 0 && joined.byteLength < LEAD_MAX_BYTES) {
      leadBuffered = joined;
      return null;
    }
    leadTrim = false;
    leadBuffered = new Uint8Array(0);
    // 24 kHz, 16-bit mono: 48 bytes per millisecond.
    leadSilenceMs = onset < 0 ? Math.round(joined.byteLength / 48) : 0;
    const from = onset < 0 ? 0 : Math.max(0, onset - LEAD_PAD_BYTES);
    return joined.slice(from - (from % 2));
  };

  // Recorded openings decoded ahead of time, by their bytes.
  const prepared = new WeakMap();
  // Remove leading encoder padding with a 10 ms margin for soft consonants.
  const trimStarter = async (bytes) => {
    const head = await decode(bytes);
    if (head.numberOfChannels !== 1 && head.numberOfChannels !== undefined)
      throw new Error("speech_playback_failed");
    const a = head.getChannelData(0);
    const rate = head.sampleRate;
    const block = Math.max(1, Math.round(rate * 0.005));
    let end = a.length;
    const quiet = (from, to) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += a[i] * a[i];
      return Math.sqrt(sum / Math.max(1, to - from)) < 0.003;
    };
    while (end >= block && quiet(end - block, end)) end -= block;
    const onset = a.findIndex((value) => Math.abs(value) > 100 / 32768);
    if (onset < 0 || end - onset < rate * 0.08) throw new Error("speech_playback_failed");
    const from = Math.max(0, onset - Math.round(rate * 0.01));
    end = Math.min(a.length, end + Math.round(rate * 0.02));
    const trimmed = context.createBuffer(1, end - from, rate);
    trimmed.getChannelData(0).set(a.subarray(from, end));
    return trimmed;
  };

  return {
    /**
     * Decode and trim a recorded opening ahead of time, so starting it later
     * costs no decode on the path to the first word.
     */
    prepareStarter(bytes) {
      if (!(bytes instanceof Uint8Array) || prepared.has(bytes)) return;
      const ready = trimStarter(bytes);
      ready.catch(() => undefined);
      prepared.set(bytes, ready);
    },
    /**
     * Schedule a recorded opening now; the next PCM written continues it. Its
     * trailing silence is trimmed so the continuation follows without a gap.
     */
    async writeStarter(bytes) {
      signal.throwIfAborted();
      const trimmed = await (prepared.get(bytes) ?? trimStarter(bytes));
      await decoding;
      signal.throwIfAborted();
      if (disposed || failed) throw new Error("speech_playback_failed");
      // A complete, decoded opening needs no streaming runway. Start on the
      // next render quantum and keep the continuation on the same timeline.
      await scheduleAudio(trimmed, 0);
      openingEnd = nextStart;
      leadTrim = true;
      leadBuffered = new Uint8Array(0);
      leadSilenceMs = 0;
    },
    async writeJoined(prefix, continuation) {
      signal.throwIfAborted();
      // Decode both before scheduling a single source. This eliminates
      // scheduling gaps and allows bounded silence at the splice to be removed.
      const [head, tail] = await Promise.all([decode(prefix), decode(continuation)]);
      const joined = joinVoiceOpening(context, head, tail);
      await decoding;
      signal.throwIfAborted();
      if (disposed || failed) throw new Error("speech_playback_failed");
      await scheduleAudio(joined);
    },
    expectGeneratedAudio(notify) {
      // Queue this boundary after any waiting clip or recorded opening. Only
      // a non-silent sample scheduled beyond it can confirm the generated reply.
      decoding = decoding.then(() => {
        if (!disposed && !failed && !signal.aborted) generatedOnset = notify;
      });
    },
    afterAcknowledgment(notify) {
      // Insert the boundary behind the MP3 decode, ahead of all answer blocks.
      decoding = decoding.then(() => {
        if (!disposed && !failed && !signal.aborted)
          afterWait = { wait: [...sources].at(-1), start: null, notify };
      });
    },
    async write(bytes) {
      signal.throwIfAborted();
      chunks.push(bytes);
    },
    async writePcm(bytes) {
      signal.throwIfAborted();
      if (leadTrim) {
        bytes = takeLead(bytes);
        if (!bytes) return;
      }
      const joined = new Uint8Array(pcmTail.byteLength + bytes.byteLength);
      joined.set(pcmTail);
      joined.set(bytes, pcmTail.byteLength);
      let offset = 0;
      // An 80 ms delivery already covers a 40 ms block plus the normal
      // 30 ms startup lead. Play now and accept 40 ms for the next block
      // until we have 120 ms queued. Never wait to qualify for this path.
      if (!queuedPcm && !started && joined.byteLength >= PCM_BLOCK_BYTES) {
        const fullStart = PCM_FIRST_BLOCK_BYTES + PCM_BLOCK_BYTES;
        const bufferedStart = Math.min(fullStart, joined.byteLength - (joined.byteLength % 2));
        enqueuePcm(joined.slice(0, bufferedStart), 0);
        queuedPcm = true;
        offset = bufferedStart;
        if (bufferedStart === fullStart) nextBlockBytes = PCM_BLOCK_BYTES;
      }
      while (joined.byteLength - offset >= nextBlockBytes) {
        enqueuePcm(joined.slice(offset, offset + nextBlockBytes));
        queuedPcm = true;
        offset += nextBlockBytes;
        nextBlockBytes = PCM_BLOCK_BYTES;
      }
      // A full first block can be silent. Until the first audible sample
      // is scheduled, keep the 40 ms startup threshold for the next packet.
      // Preserve all samples, including any odd byte split across packets.
      if (!started && joined.byteLength - offset >= PCM_FIRST_BLOCK_BYTES) {
        const end = joined.byteLength - (joined.byteLength % 2);
        enqueuePcm(joined.slice(offset, end));
        offset = end;
      }
      pcmTail = joined.slice(offset);
    },
    /** Finish either a compressed clip or the final short PCM block. */
    async segmentEnd() {
      signal.throwIfAborted();
      if (leadTrim && leadBuffered.byteLength) {
        // Held bytes never reached speech (takeLead releases at the first
        // word), so all of it is silence heard as part of the join.
        const rest = leadBuffered;
        leadTrim = false;
        leadBuffered = new Uint8Array(0);
        leadSilenceMs = Math.round(rest.byteLength / 48);
        await this.writePcm(rest);
      }
      if (pcmTail.byteLength) {
        if (pcmTail.byteLength % 2 !== 0) throw new Error("speech_invalid_pcm");
        enqueuePcm(pcmTail);
        queuedPcm = true;
        nextBlockBytes = PCM_BLOCK_BYTES;
        pcmTail = new Uint8Array(0);
      }
      if (!chunks.length) return;
      // A compressed sentence after an opening is not a PCM continuation: there
      // is no lead silence to hold back, so later PCM plays as written.
      leadTrim = false;
      leadBuffered = new Uint8Array(0);
      const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
      const joined = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        joined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      chunks = [];
      // Decode in order so segments are scheduled in order.
      enqueue(() => decode(joined));
    },
    async end() {
      signal.throwIfAborted();
      // The whole-reply fallback supplies a single complete MP3 and calls
      // end() without segmentEnd(). Flush it before closing the sink.
      await this.segmentEnd();
      await decoding;
      if (disposed || failed || signal.aborted) return;
      // Do not report completion while the last segment is still decoding.
      endRequested = true;
      finishIfDone();
    },
    dispose() {
      disposed = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      for (const source of sources) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
      }
      sources.clear();
      try {
        output.disconnect();
      } catch {
        // Already disconnected.
      }
      chunks = [];
      pcmTail = new Uint8Array(0);
    },
  };
}

// Trim only a short silent pad at the interior boundary, never the spoken
// opening or continuation. Excessive silence or incompatible decoding fails
// before any starter is audible, allowing the existing full-reply fallback.
export function joinVoiceOpening(context, head, tail) {
  const rate = head.sampleRate;
  if (
    !rate ||
    tail.sampleRate !== rate ||
    head.numberOfChannels !== 1 ||
    tail.numberOfChannels !== 1 ||
    !head.length ||
    !tail.length
  )
    throw new Error("speech_playback_failed");
  const a = head.getChannelData(0);
  const b = tail.getChannelData(0);
  const threshold = 0.003;
  const block = Math.max(1, Math.round(rate * 0.005));
  const quiet = (samples, start, end) => {
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / Math.max(1, end - start)) < threshold;
  };
  let end = a.length;
  while (end >= block && quiet(a, end - block, end)) end -= block;
  let start = 0;
  while (start + block <= b.length && quiet(b, start, start + block)) start += block;
  if (
    end < rate * 0.08 ||
    b.length - start < rate * 0.08 ||
    a.length - end > rate * 0.25 ||
    start > rate * 0.25
  )
    throw new Error("speech_playback_failed");
  const pad = Math.round(rate * 0.02);
  end = Math.min(a.length, end + pad);
  start = Math.max(0, start - pad);
  const joined = context.createBuffer(1, end + b.length - start, rate);
  const samples = joined.getChannelData(0);
  samples.set(a.subarray(0, end));
  samples.set(b.subarray(start), end);
  // Fade the tiny join edges to avoid discontinuity clicks without adding silence.
  const fade = Math.min(Math.round(rate * 0.002), end, b.length - start);
  for (let i = 0; i < fade; i++) {
    const gain = (i + 1) / (fade + 1);
    samples[end - 1 - i] *= gain;
    samples[end + i] *= gain;
  }
  return joined;
}
