import { readProviderText } from "../provider-response.server.mjs";

const encoder = new TextEncoder();

export function createSearchProgressStream(
  signal: AbortSignal,
  requestId: string,
  encodeEvent: (event: Record<string, unknown>) => string,
) {
  const cancellation = new AbortController();
  let markStarted: () => void;
  const started = new Promise<true>((resolve) => {
    markStarted = () => resolve(true);
  });
  const activityId = `${requestId}:search`;
  let reported = false;
  let sink: ReadableStreamDefaultController<Uint8Array> | undefined;
  let buffered: Uint8Array[] = [];

  function emit(event: Record<string, unknown>) {
    if (cancellation.signal.aborted) return;
    const bytes = encoder.encode(encodeEvent(event));
    if (sink) sink.enqueue(bytes);
    else buffered.push(bytes);
  }

  return {
    signal: AbortSignal.any([signal, cancellation.signal]),
    get reported() {
      return reported;
    },
    start() {
      if (reported || signal.aborted) return;
      reported = true;
      emit({
        kind: "activity",
        activity_id: activityId,
        tool: "search_web",
        label: "Searching the web",
        status: "running",
      });
      markStarted();
    },
    complete(result: { status: string; kovaSources: readonly unknown[] } | undefined) {
      if (!reported) return;
      const count = result?.kovaSources.length ?? 0;
      const completed = result?.status === "ok" || result?.status === "empty";
      emit({
        kind: "activity",
        activity_id: activityId,
        tool: "search_web",
        label: count
          ? `Searched ${count} ${count === 1 ? "source" : "sources"}`
          : completed
            ? "Web search found no sources"
            : "Web search failed",
        status: completed ? "done" : "failed",
        ...(completed ? { count } : {}),
      });
    },
    async attach(pending: Promise<Response>): Promise<Response> {
      const first = await Promise.race([started, pending]);
      if (first !== true) return first;
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          sink = controller;
          for (const chunk of buffered) controller.enqueue(chunk);
          buffered = [];
        },
        async pull(controller) {
          if (!reader) {
            const response = await pending;
            if (cancellation.signal.aborted) {
              await response.body?.cancel().catch(() => undefined);
              return;
            }
            if (
              !response.ok ||
              !response.body ||
              !response.headers.get("content-type")?.startsWith("text/event-stream")
            ) {
              const details = await readProviderText(response, 65536)
                .then((text) => JSON.parse(text))
                .catch(() => null);
              if (cancellation.signal.aborted) return;
              emit({
                kind: "error",
                error:
                  typeof details?.error === "string"
                    ? details.error
                    : "KovaGPT could not complete this response.",
                code: typeof details?.code === "string" ? details.code : "chat_request_failed",
                category: typeof details?.category === "string" ? details.category : "server",
                status: response.ok ? 502 : response.status,
                retryable:
                  typeof details?.retryable === "boolean"
                    ? details.retryable
                    : response.status === 429 || response.status >= 500,
                request_id: requestId,
              });
              controller.close();
              return;
            }
            reader = response.body.getReader();
          }
          const next = await reader.read();
          if (cancellation.signal.aborted) return;
          if (next.done) {
            reader.releaseLock();
            controller.close();
          } else {
            controller.enqueue(next.value);
          }
        },
        cancel(reason) {
          cancellation.abort(reason);
          if (reader) void reader.cancel(reason).catch(() => undefined);
        },
      });
      return new Response(body, {
        headers: { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" },
      });
    },
  };
}
