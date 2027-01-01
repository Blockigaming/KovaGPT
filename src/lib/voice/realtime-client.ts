import { packVoicePcm } from "../voice-pcm.mjs";
import { createVoiceSilenceGate } from "./speech-pause.mjs";

const REALTIME_URL = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";

const PCM_BYTES_PER_MS = (16_000 * 2) / 1_000;
const MAX_PENDING_MS = 8_000;
const MAX_PENDING_BYTES = MAX_PENDING_MS * PCM_BYTES_PER_MS;
const MAX_RECORDED_MS = 59_000;
const AUDIO_START_TIMEOUT_MS = 5_000;

// Turn prediction ends a turn from what was said, not only from silence, so a
// finished question commits without waiting out a fixed pause. A mid-sentence
// pause still has the silence fallback. If the provider rejects the newer
// model, the page falls back to the previous silence-only endpointing.
export const TURN_PREDICTION_PARAMS = Object.freeze({
  model_id: "scribe_v3_live",
  audio_format: "pcm_16000",
  commit_strategy: "turn_prediction",
  end_of_turn_threshold: "0.8",
  end_of_turn_silence_ms: "200",
  vad_silence_threshold_secs: "1.2",
});
export const SILENCE_ENDPOINT_PARAMS = Object.freeze({
  model_id: "scribe_v2_realtime",
  audio_format: "pcm_16000",
  commit_strategy: "vad",
  vad_silence_threshold_secs: "0.45",
});
let turnPredictionUnavailable = false;
// Local level above which the microphone is treated as the user talking. Used
// only to time-stamp the end of speech for latency measurement.
const SPEECH_LEVEL = 0.02;

export type VoiceTurnTiming = {
  /** performance.now() when the microphone last carried speech before the commit. */
  lastSpeechAt: number | null;
  /** performance.now() when the committed transcript arrived. */
  committedAt: number;
  endpointing: "turn_prediction" | "silence";
};

class TurnPredictionRejected extends Error {}
class VoiceStartupRejected extends Error {
  name = "VoiceStartupRejected";
}

const accessDenied = (reason: string) =>
  /auth|forbidden|denied|permission|token|quota|rate.?limit|throttl|credit|subscription|billing|insufficient|unaccepted.?terms|access.?limit/iu.test(
    reason,
  );

function closeDisposition(code = 0, reason = "") {
  // Private close codes can mean billing or access failures. Never infer a
  // model mismatch from an application code alone or replay its audio.
  if (accessDenied(reason)) return "denied";
  if (code === 1003 || code === 1007 || (code === 1008 && !reason.trim())) return "negotiate";
  if (code === 1008 || code >= 4000) {
    const badSetting =
      /unsupported|invalid|unknown|unavailable|not supported/iu.test(reason) &&
      /model|scribe_v3_live|commit_strategy|turn_prediction|end_of_turn|vad_silence/iu.test(reason);
    return badSetting ? "negotiate" : "denied";
  }
  return "transport";
}

// Prepare only the processor during the authenticated capability check. This
// never requests a microphone or a provider token. The opening scope owns the
// context until it hands it off to listenForVoiceTurn.
export function prepareVoiceCapture() {
  let audio: AudioContext | undefined;
  try {
    const context = new AudioContext();
    audio = context;
    void context.resume().catch(() => undefined);
    let loaded = false;
    const ready = context.audioWorklet.addModule("/worklets/voice-pcm.js").then(
      () => {
        loaded = true;
        return true;
      },
      () => false,
    );
    return {
      context,
      ready,
      get loaded() {
        return loaded;
      },
      dispose: () => void context.close().catch(() => undefined),
    };
  } catch {
    void audio?.close().catch(() => undefined);
    return undefined;
  }
}

// If a cold worklet download outlasts microphone permission, take the new
// samples from a rolling time-domain window until the processor can attach.
// No output is connected: microphone audio must never play over the speakers.
async function captureWhileLoading(
  audio: AudioContext,
  source: MediaStreamAudioSourceNode,
  microphone: MediaStreamTrack,
  ready: Promise<boolean>,
  signal: AbortSignal,
) {
  const analyser = audio.createAnalyser();
  analyser.fftSize = 32768;
  const samples = new Float32Array(analyser.fftSize);
  const prefix: Float32Array[] = [];
  const sampleClock = () => Math.round(audio.currentTime * audio.sampleRate);
  let previous = sampleClock();
  const start = previous;
  const startedAt = performance.now();
  signal.throwIfAborted();
  source.connect(analyser);
  // One analyser only holds 683 ms at 48 kHz. A long render can starve the
  // JS timer even while the audio thread is healthy. Keep older windows on
  // that thread, never in the output path. The overlap absorbs clock movement
  // while the snapshots are read. Limit the graph to 8 s at up to 192 kHz.
  const stride = samples.length - 2048;
  const windows = [analyser];
  const delays: DelayNode[] = [];
  const historySamples = (Math.min(audio.sampleRate, 192_000) * MAX_PENDING_MS) / 1000;
  if (typeof audio.createDelay === "function") {
    while (windows.length * stride < historySamples) {
      try {
        const delaySeconds = stride / audio.sampleRate;
        const delay = audio.createDelay(delaySeconds);
        delay.delayTime.value = delaySeconds;
        const older = audio.createAnalyser();
        older.fftSize = samples.length;
        delay.connect(older);
        (delays.at(-1) ?? source).connect(delay);
        delays.push(delay);
        windows.push(older);
      } catch {
        // A browser with limited audio nodes can still use the windows it
        // created. Reject a gap if the available history is ever exceeded.
        break;
      }
    }
  }
  const lostAudio = () =>
    new VoiceStartupRejected("Voice took too long to connect. Please repeat your question.");
  const read = () => {
    const now = sampleClock();
    const count = now - previous;
    previous = now;
    if (
      count > samples.length + delays.length * stride ||
      now - start > (audio.sampleRate * MAX_PENDING_MS) / 1000 ||
      performance.now() - startedAt > MAX_PENDING_MS
    )
      throw lostAudio();
    if (!microphone.enabled) {
      prefix.length = 0;
      return;
    }
    if (count <= 0) return;
    const block = new Float32Array(count);
    let remaining = count;
    for (const tap of windows) {
      const end = samples.length - Math.max(0, sampleClock() - now);
      const take = remaining <= end ? remaining : stride;
      if (take > end) throw lostAudio();
      tap.getFloatTimeDomainData(samples);
      remaining -= take;
      block.set(samples.subarray(end - take, end), remaining);
      if (!remaining) break;
    }
    if (remaining) throw lostAudio();
    prefix.push(block);
  };
  // A stalled module must not leave the analyser attached after Stop or
  // retain audio beyond the same limit as the transport's pending queue.
  let fail!: (error: unknown) => void;
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  const cancel = () => {
    prefix.length = 0;
    stop();
    fail(signal.reason);
  };
  // Poll well before the previous samples roll out, including 96/192 kHz inputs.
  const timer = setInterval(
    () => {
      try {
        read();
      } catch (error) {
        fail(error);
      }
    },
    (samples.length * 250) / audio.sampleRate,
  );
  const stop = () => {
    clearInterval(timer);
    signal.removeEventListener("abort", cancel);
    try {
      source.disconnect(analyser);
      if (delays.length) source.disconnect(delays[0]);
      for (const delay of delays) delay.disconnect();
    } catch {
      // Closing the context on abort can already have disconnected its graph.
    }
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const loaded = await Promise.race([ready, failed]);
    signal.throwIfAborted();
    if (!loaded) throw new Error("This browser could not load live audio.");
    read();
    return prefix;
  } finally {
    if (!signal.aborted) stop();
  }
}

export async function listenForVoiceTurn({
  signal,
  getToken,
  onListening,
  onMicrophone,
  onLevel,
  onCommitted,
  stream: existingStream,
  prepared,
  onRecordedFallback,
}: {
  signal: AbortSignal;
  stream?: MediaStream;
  prepared?: ReturnType<typeof prepareVoiceCapture>;
  /** Permit recorded STT only after a transport failure before any PCM was sent. */
  onRecordedFallback?: () => boolean;
  getToken: () => Promise<string>;
  onListening: () => void;
  onMicrophone?: (stream: MediaStream) => void;
  onLevel?: (level: number) => void;
  onCommitted?: (timing: VoiceTurnTiming) => void;
}): Promise<string | Blob> {
  let stream: MediaStream | undefined = existingStream;
  let processor = prepared;

  let capture: AudioWorkletNode | undefined;
  let closed = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const pending: { data: ArrayBuffer; level: number }[] = [];
  const stopTracks = () => stream?.getTracks().forEach((track) => track.stop());
  const cancelCapture = () => {
    stopTracks();
    processor?.dispose();
    processor = undefined;
  };
  signal.addEventListener("abort", cancelCapture, { once: true });
  try {
    signal.throwIfAborted();
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined")
      throw new Error("Live Voice needs a browser with microphone and Web Audio support.");
    processor ??= prepareVoiceCapture();
    if (!processor) throw new Error("This browser could not start live audio.");
    const { context: audio, ready } = processor;
    stream ??= await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    signal.throwIfAborted();
    const microphone = stream.getAudioTracks()[0];
    if (!microphone) throw new Error("No microphone was found.");
    onMicrophone?.(stream);
    // Keep capture on the device clock, like playback. The worklet converts
    // to 16 kHz for Scribe without a second context or a hardware rate switch.
    const source = audio.createMediaStreamSource(stream);
    if (audio.sampleRate < 16000) throw new Error("This browser could not start live audio.");
    // Capture locally as soon as the worklet is ready. The authenticated
    // token request and provider handshake can outlast an entire question.
    // Keep one capture across a rejected protocol negotiation, never across turns.

    let queuedBytes = 0;
    let lastSpeechAt: number | null = null;
    let receive: ((data: ArrayBuffer, level: number) => void) | undefined;
    let overflow = false;
    const beginCapture = async () => {
      const prefix = processor?.loaded
        ? []
        : await captureWhileLoading(audio, source, microphone, ready, signal);
      signal.throwIfAborted();
      if (closed) return;
      const prefixEnd = performance.now();
      let prefixMs =
        (prefix.reduce((sum, samples) => sum + samples.length, 0) * 1000) / audio.sampleRate;
      const node = new AudioWorkletNode(audio, "kova-voice-pcm", {
        processorOptions: { inputRate: audio.sampleRate, frameMs: 40, prefix },
      });
      capture = node;

      node.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        if (signal.aborted || closed || !data.byteLength || overflow) return;
        // The prefix can arrive in a burst. Its timestamps belong to the input
        // timeline, including the last frame that straddles the live handoff.
        const now = performance.now();
        const frameEnd =
          prefixMs > 0
            ? Math.min(now, prefixEnd - prefixMs + data.byteLength / PCM_BYTES_PER_MS)
            : now;
        prefixMs = Math.max(0, prefixMs - data.byteLength / PCM_BYTES_PER_MS);
        if (!microphone.enabled) return;
        const pcm = new Int16Array(data);
        let energy = 0;
        let lastLoudEnd = -1;
        // Preserve the 10 ms speech boundary. Accumulate exact integer
        // squares and normalize once instead of dividing on every sample.
        for (let start = 0; start < pcm.length; start += 160) {
          const end = Math.min(start + 160, pcm.length);
          let block = 0;
          for (let i = start; i < end; i++) block += pcm[i] * pcm[i];
          if (Math.sqrt(block / (end - start)) / 32768 >= SPEECH_LEVEL) lastLoudEnd = end;
          energy += block;
        }
        const level = Math.sqrt(energy / pcm.length) / 32768;
        // A chunk arrives when it ends, so count back from arrival to the
        // last loud block; timing from arrival would flatter every answer.
        if (lastLoudEnd >= 0)
          lastSpeechAt = frameEnd - ((pcm.length - lastLoudEnd) / 16_000) * 1000;
        onLevel?.(level);
        if (receive) return receive(data, level);
        // At most eight seconds of 16-bit mono audio. Never send a clipped
        // question if the connection stalls past the buffer limit.
        queuedBytes += data.byteLength;
        if (queuedBytes > MAX_PENDING_BYTES) {
          overflow = true;
          pending.length = 0;
          return;
        }
        pending.push({ data, level });
      };
      source.connect(node).connect(audio.destination);
    };
    // Resume immediately, with a bounded wait. The provider handshake can
    // proceed in parallel, but never report listening before audio is running.
    const resumed = Promise.race([
      audio.resume().then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        deadline = setTimeout(() => resolve(false), AUDIO_START_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(deadline));
    let sessionStarted = false;
    const connect = async (params: Readonly<Record<string, string>>, token: string) => {
      signal.throwIfAborted();
      const turnPrediction = params.commit_strategy === "turn_prediction";
      const url = new URL(REALTIME_URL);
      url.search = new URLSearchParams({ token, ...params }).toString();
      const connection = new WebSocket(url);
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await new Promise<string>((resolve, reject) => {
          const abort = () => {
            cleanup();
            reject(signal.reason);
          };
          signal.addEventListener("abort", abort, { once: true });
          const cleanup = () => {
            clearTimeout(connectDeadline);
            signal.removeEventListener("abort", abort);
          };
          const fail = (
            message: string,
            disposition: "transport" | "denied" | "negotiate" = "transport",
          ) => {
            cleanup();
            // Only an explicit refusal by the provider before the session started
            // (an error message, or a close that says the request was not accepted)
            // means turn prediction is unavailable; then it is retried once with
            // silence endpointing, before any buffered audio has been sent. A slow or lost
            // connection is not a refusal and keeps turn prediction for next time.
            reject(
              turnPrediction && !sessionStarted && disposition === "negotiate"
                ? new TurnPredictionRejected(message)
                : disposition !== "transport" && !sessionStarted
                  ? new VoiceStartupRejected(message)
                  : new Error(message),
            );
          };
          const connectDeadline = setTimeout(
            () => fail("Live Voice took too long to connect."),
            15_000,
          );
          if (signal.aborted) abort();
          connection.onerror = () =>
            fail("Live Voice lost its connection. Tap Voice to reconnect.");
          connection.onclose = (event?: { code?: number; reason?: string }) =>
            fail(
              "Live Voice disconnected. Tap Voice to reconnect.",
              closeDisposition(event?.code, event?.reason),
            );
          connection.onmessage = ({ data }) => {
            let event: {
              message_type?: string;
              text?: string;
              error?: unknown;
            };
            try {
              event = JSON.parse(data);
            } catch {
              fail("Live Voice returned an unreadable response.");
              return;
            }
            switch (event.message_type) {
              case "session_started": {
                if (sessionStarted || signal.aborted) return;
                sessionStarted = true;
                void resumed.then((running) => {
                  if (closed || signal.aborted || connection.readyState !== WebSocket.OPEN) return;
                  if (!running) {
                    fail(
                      "This browser could not start live audio. Check that a sound output is available.",
                    );
                    return;
                  }
                  clearTimeout(connectDeadline);
                  if (overflow) {
                    fail("Voice took too long to connect. Please repeat your question.");
                    return;
                  }
                  const drain = () => {
                    drainTimer = undefined;
                    if (signal.aborted || connection.readyState !== WebSocket.OPEN) return;
                    while (pending.length) {
                      if (connection.bufferedAmount > 96 * 1024) {
                        drainTimer = setTimeout(drain, 25);
                        return;
                      }
                      const frame = pending.shift();
                      if (!frame) break;
                      const { data } = frame;
                      queuedBytes -= data.byteLength;
                      if (!microphone.enabled) continue;
                      try {
                        const bytes = new Uint8Array(data) as Uint8Array & {
                          toBase64?: () => string;
                        };
                        // Native encoding avoids spreading each PCM frame into
                        // 1,280 arguments and allocating an extra binary string.
                        const encoded = bytes.toBase64?.() ?? btoa(String.fromCharCode(...bytes));
                        connection.send(
                          JSON.stringify({
                            message_type: "input_audio_chunk",
                            audio_base_64: encoded,
                            sample_rate: 16000,
                          }),
                        );
                      } catch {
                        fail("Live Voice lost its connection. Tap Voice to reconnect.");
                        return;
                      }
                    }
                  };
                  receive = (data, level) => {
                    queuedBytes += data.byteLength;
                    if (queuedBytes > MAX_PENDING_BYTES || connection.bufferedAmount > 128 * 1024) {
                      fail("Your connection is too slow for Live Voice. Try again.");
                      return;
                    }
                    pending.push({ data, level });
                    if (drainTimer === undefined) drain();
                  };
                  drain();
                  onListening();
                });
                break;
              }
              case "committed_transcript":
                if (microphone.enabled && typeof event.text === "string" && event.text.trim()) {
                  cleanup();
                  onCommitted?.({
                    lastSpeechAt,
                    committedAt: performance.now(),
                    endpointing: turnPrediction ? "turn_prediction" : "silence",
                  });
                  resolve(event.text.trim());
                }
                break;
              // Informational: the session stays open (a rejected key-term update
              // included, per the provider's event reference).
              case "partial_transcript":
              case "eager_end_of_turn":
              case "turn_resumed":
              case "keepalive":
              case "warning":
              case "keyterms_updated":
              case "keyterms_update_rejected":
                break;
              default:
                // Provider errors end the turn. New informational message types the
                // provider adds later are ignored rather than dropping the session.
                if (
                  typeof event.error === "string" ||
                  /error|invalid|exceed|limit|throttl|exhaust|unaccepted|insufficient|reject|terminat|expire|denied|unauthori|forbidden|quota|closed/u.test(
                    String(event.message_type ?? "error"),
                  )
                )
                  fail(
                    "Live Voice paused. Tap Voice to reconnect.",
                    // Only an invalid request (the provider refusing the newer model
                    // or its settings) means turn prediction is unavailable. A quota,
                    // sign-in, terms or rate error is not, and must not slow later turns.
                    /invalid_request|unsupported/u.test(String(event.message_type ?? "")) &&
                      !accessDenied(String(event.error ?? ""))
                      ? "negotiate"
                      : "denied",
                  );
            }
          };
        });
      } finally {
        clearTimeout(drainTimer);
        receive = undefined;
        connection.onmessage = connection.onclose = connection.onerror = null;
        connection.close();
      }
    };
    // A failed token request must not tear down the capture while the worklet
    // is still starting. Permission and quota failures are never retried.
    const [, admission] = await Promise.all([
      beginCapture(),
      getToken().then(
        (token) => ({ token }),
        (error: unknown) => ({ error }),
      ),
    ]);
    try {
      if ("error" in admission) throw admission.error;
      const { token } = admission;
      if (!turnPredictionUnavailable) {
        try {
          return await connect(TURN_PREDICTION_PARAMS, token);
        } catch (error) {
          if (!(error instanceof TurnPredictionRejected) || signal.aborted) throw error;
          turnPredictionUnavailable = true;
          return await connect(SILENCE_ENDPOINT_PARAMS, await getToken());
        }
      }
      return await connect(SILENCE_ENDPOINT_PARAMS, token);
    } catch (error) {
      if (overflow)
        throw new VoiceStartupRejected(
          "Voice took too long to connect. Please repeat your question.",
        );
      if (
        sessionStarted ||
        signal.aborted ||
        error instanceof VoiceStartupRejected ||
        !onRecordedFallback ||
        !(await resumed)
      )
        throw error;
      signal.throwIfAborted();
      if (!onRecordedFallback()) throw error;
      signal.throwIfAborted();
      // Continue the *same* microphone when Scribe never accepted a session.
      // Replay the queue into the local silence detector on the audio clock.
      // Never upload a prefix just because the transport failed mid-word.
      return await new Promise<Blob>((resolve, reject) => {
        const gate = createVoiceSilenceGate();
        const chunks: ArrayBuffer[] = [];
        let duration = 0;
        let finished = false;
        const end = () => {
          finished = true;
          clearTimeout(limit);
          signal.removeEventListener("abort", cancel);
        };
        const cancel = () => {
          end();
          reject(signal.reason);
        };
        const timedOut = () => {
          end();
          reject(new Error("No complete voice turn was recorded. Please try again."));
        };
        const limit = setTimeout(timedOut, MAX_RECORDED_MS - queuedBytes / PCM_BYTES_PER_MS);
        signal.addEventListener("abort", cancel, { once: true });
        const collect = (data: ArrayBuffer, level: number) => {
          if (finished || !microphone.enabled || signal.aborted) return;
          duration += data.byteLength / PCM_BYTES_PER_MS;
          if (duration > MAX_RECORDED_MS) return timedOut();
          chunks.push(data);
          if (!gate.sample(level, duration)) return;
          end();
          try {
            resolve(new Blob([packVoicePcm(chunks)], { type: "audio/wav" }));
          } catch (cause) {
            reject(cause);
          }
        };
        receive = collect;
        for (const { data, level } of pending) collect(data, level);
        pending.length = 0;
      });
    }
  } finally {
    closed = true;
    pending.length = 0;
    clearTimeout(deadline);
    signal.removeEventListener("abort", cancelCapture);
    stopTracks();
    if (capture) {
      capture.port.onmessage = null;
      capture.port.close();
    }
    processor?.dispose();
  }
}
