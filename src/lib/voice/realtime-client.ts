const REALTIME_URL = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";

// Turn prediction ends a turn from what was said, not only from silence, so a
// finished question commits without waiting out a fixed pause. A mid-sentence
// pause still has the silence fallback. If the provider rejects the newer
// model, the page falls back to the previous silence-only endpointing.
const AUDIO_START_TIMEOUT_MS = 5_000;

export const TURN_PREDICTION_PARAMS = Object.freeze({
  model_id: "scribe_v3_live",
  audio_format: "pcm_16000",
  commit_strategy: "turn_prediction",
  end_of_turn_threshold: "0.8",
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

export async function listenForVoiceTurn({
  signal,
  getToken,
  onListening,
  onMicrophone,
  onLevel,
  onCommitted,
  stream: existingStream,
}: {
  signal: AbortSignal;
  stream?: MediaStream;
  getToken: () => Promise<string>;
  onListening: () => void;
  onMicrophone?: (stream: MediaStream) => void;
  onLevel?: (level: number) => void;
  onCommitted?: (timing: VoiceTurnTiming) => void;
}): Promise<string> {
  if (turnPredictionUnavailable)
    return listenOnce(SILENCE_ENDPOINT_PARAMS, {
      signal,
      getToken,
      onListening,
      onMicrophone,
      onLevel,
      onCommitted,
      stream: existingStream,
    });
  try {
    return await listenOnce(TURN_PREDICTION_PARAMS, {
      signal,
      getToken,
      onListening,
      onMicrophone,
      onLevel,
      onCommitted,
      stream: existingStream,
    });
  } catch (error) {
    // Only a refusal before the session started falls back. The first attempt
    // already stopped its microphone stream, so the second one opens its own.
    if (!(error instanceof TurnPredictionRejected) || signal.aborted) throw error;
    turnPredictionUnavailable = true;
    return listenOnce(SILENCE_ENDPOINT_PARAMS, {
      signal,
      getToken,
      onListening,
      onMicrophone,
      onLevel,
      onCommitted,
    });
  }
}

class TurnPredictionRejected extends Error {}

async function listenOnce(
  params: Readonly<Record<string, string>>,
  {
    signal,
    getToken,
    onListening,
    onMicrophone,
    onLevel,
    onCommitted,
    stream: existingStream,
  }: {
    signal: AbortSignal;
    stream?: MediaStream;
    getToken: () => Promise<string>;
    onListening: () => void;
    onMicrophone?: (stream: MediaStream) => void;
    onLevel?: (level: number) => void;
    onCommitted?: (timing: VoiceTurnTiming) => void;
  },
): Promise<string> {
  const turnPrediction = params.commit_strategy === "turn_prediction";
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined")
    throw new Error("Live Voice needs a browser with microphone and Web Audio support.");

  let stream: MediaStream | undefined = existingStream;
  let context: AudioContext | undefined;
  let socket: WebSocket | undefined;
  let capture: AudioWorkletNode | undefined;
  const stopTracks = () => stream?.getTracks().forEach((track) => track.stop());
  signal.addEventListener("abort", stopTracks, { once: true });
  try {
    signal.throwIfAborted();
    stream ??= await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    signal.throwIfAborted();
    const microphone = stream.getAudioTracks()[0];
    if (!microphone) throw new Error("No microphone was found.");
    onMicrophone?.(stream);
    // Capture straight at 16 kHz where the browser allows it. Firefox cannot
    // connect a microphone to a context running at another rate, and some
    // browsers ignore the requested rate: there the worklet resamples instead.
    context = new AudioContext({ sampleRate: 16000 });
    let source: MediaStreamAudioSourceNode;
    try {
      source = context.createMediaStreamSource(stream);
    } catch {
      void context.close().catch(() => undefined);
      context = new AudioContext();
      source = context.createMediaStreamSource(stream);
    }
    const audio = context;
    if (audio.sampleRate < 16000) throw new Error("This browser could not start live audio.");
    const [, token] = await Promise.all([
      audio.audioWorklet.addModule("/worklets/voice-pcm.js"),
      getToken(),
    ]);
    signal.throwIfAborted();

    const url = new URL(REALTIME_URL);
    url.search = new URLSearchParams({ token, ...params }).toString();
    let sessionStarted = false;
    let lastSpeechAt: number | null = null;

    const connection = new WebSocket(url);
    socket = connection;
    const node = new AudioWorkletNode(audio, "kova-voice-pcm", {
      processorOptions: { inputRate: audio.sampleRate },
    });
    capture = node;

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
      const fail = (message: string, refused = false) => {
        cleanup();
        // Only an explicit refusal by the provider before the session started
        // (an error message, or a close that says the request was not accepted)
        // means turn prediction is unavailable; then it is retried once with
        // silence endpointing, as the user has said nothing yet. A slow or lost
        // connection is not a refusal and keeps turn prediction for next time.
        reject(
          turnPrediction && !sessionStarted && refused
            ? new TurnPredictionRejected(message)
            : new Error(message),
        );
      };
      const connectDeadline = setTimeout(
        () => fail("Live Voice took too long to connect."),
        15_000,
      );
      if (signal.aborted) abort();
      connection.onerror = () => fail("Live Voice lost its connection. Tap Voice to reconnect.");
      connection.onclose = (event?: { code?: number }) =>
        fail(
          "Live Voice disconnected. Tap Voice to reconnect.",
          // Unsupported data, invalid payload, policy, or an application refusal.
          [1003, 1007, 1008].includes(event?.code ?? 0) || (event?.code ?? 0) >= 4000,
        );
      connection.onmessage = ({ data }) => {
        let event: { message_type?: string; text?: string; error?: unknown };
        try {
          event = JSON.parse(data);
        } catch {
          fail("Live Voice returned an unreadable response.");
          return;
        }
        switch (event.message_type) {
          case "session_started": {
            sessionStarted = true;
            // A context that never starts (no sound output device, or the
            // browser holding audio back) would otherwise leave Voice on
            // "Starting" until the connect deadline.
            let startDeadline: ReturnType<typeof setTimeout> | undefined;
            void Promise.race([
              audio.resume(),
              new Promise<never>((_, rejectStart) => {
                startDeadline = setTimeout(
                  () => rejectStart(new Error("audio start timeout")),
                  AUDIO_START_TIMEOUT_MS,
                );
              }),
            ])
              .finally(() => clearTimeout(startDeadline))
              .then(() => {
                if (signal.aborted || connection.readyState !== WebSocket.OPEN) return;
                clearTimeout(connectDeadline);
                source.connect(node).connect(audio.destination);
                onListening();
              })
              .catch(() =>
                fail(
                  "This browser could not start live audio. Check that a sound output is available.",
                ),
              );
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
                /invalid_request|unsupported/u.test(String(event.message_type ?? "")),
              );
        }
      };
      node.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        if (connection.readyState !== WebSocket.OPEN || signal.aborted || !microphone.enabled)
          return;
        if (connection.bufferedAmount > 128 * 1024) {
          fail("Your connection is too slow for Live Voice. Try again.");
          return;
        }
        if (data.byteLength > 0) {
          const pcm = new Int16Array(data);
          let energy = 0;
          let block = 0;
          let lastLoudEnd = -1;
          for (let i = 0; i < pcm.length; i++) {
            const power = (pcm[i] / 32768) ** 2;
            energy += power;
            block += power;
            // 10 ms blocks at 16 kHz; the end of the last loud one is when speech stopped.
            if ((i + 1) % 160 === 0 || i === pcm.length - 1) {
              if (Math.sqrt(block / ((i % 160) + 1)) >= SPEECH_LEVEL) lastLoudEnd = i + 1;
              block = 0;
            }
          }
          const level = Math.sqrt(energy / pcm.length);
          // A chunk arrives when it ends, so count back from arrival to the
          // last loud block; timing from arrival would flatter every answer.
          if (lastLoudEnd >= 0)
            lastSpeechAt = performance.now() - ((pcm.length - lastLoudEnd) / 16_000) * 1000;
          onLevel?.(level);
        }
        const bytes = new Uint8Array(data);
        connection.send(
          JSON.stringify({
            message_type: "input_audio_chunk",
            audio_base_64: btoa(String.fromCharCode(...bytes)),
            sample_rate: 16000,
          }),
        );
      };
    });
  } finally {
    signal.removeEventListener("abort", stopTracks);
    stopTracks();
    if (socket) {
      socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
    }
    if (capture) capture.port.close();
    if (context) void context.close().catch(() => undefined);
  }
}
