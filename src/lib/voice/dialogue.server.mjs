// A segment already carries its complete signed text. Closing immediately flushes
// short answers without waiting for the provider's word threshold.
export function turboDialogue({
  connect,
  voiceId,
  apiKey,
  text,
  outputFormat,
  outputType,
  signal,
  maxBytes,
}) {
  signal.throwIfAborted();
  const socket = connect(
    "wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input?model_id=eleven_v4_turbo&output_format=" +
      outputFormat,
  );
  let ended = false,
    bytes = 0,
    controller;
  const finish = (failed, canceled = false) => {
    if (ended) return;
    ended = true;
    signal.removeEventListener("abort", abort);
    socket.close();
    if (canceled) return;
    if (failed || !bytes) controller.error(new Error("speech_dialogue_failed"));
    else controller.close();
  };
  const abort = () => finish(true);
  const stream = new ReadableStream({
    start(target) {
      controller = target;
      signal.addEventListener("abort", abort, { once: true });
      socket.onerror = socket.onclose = abort;
      socket.onopen = () => {
        if (ended) return;
        try {
          socket.send(JSON.stringify({ voices: [voiceId], xi_api_key: apiKey }));
          socket.send(JSON.stringify({ inputs: [{ text, voice_id: voiceId, new_turn: false }] }));
          socket.send(JSON.stringify({ close_socket: true }));
        } catch {
          abort();
        }
      };
      socket.onmessage = ({ data }) => {
        if (ended) return;
        try {
          if (typeof data !== "string" || data.length > maxBytes * 2) return abort();
          const frame = JSON.parse(data);
          if (frame.error || frame.detail) return abort();
          if (frame.audio) {
            const chunk = Buffer.from(frame.audio, "base64");
            bytes += chunk.length;
            if (!chunk.length || bytes > maxBytes || chunk.toString("base64") !== frame.audio)
              return abort();
            target.enqueue(chunk);
          }
          if (frame.is_final === true) finish(false);
        } catch {
          abort();
        }
      };
      if (signal.aborted) abort();
    },
    cancel() {
      finish(false, true);
    },
  });
  return new Response(stream, { headers: { "Content-Type": outputType } });
}
