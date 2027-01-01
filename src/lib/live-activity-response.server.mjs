import { activityHostname } from "./activity-display.mjs";

/**
 * Release the chat response when the first real operation starts. Ordinary
 * requests and preflight failures keep their original HTTP status and headers.
 * Once a stream is open, later failures use the existing chat error envelope.
 */
export function createLiveActivityResponse(sourceSignal, requestId) {
  const cancellation = new AbortController();
  const signal = AbortSignal.any([sourceSignal, cancellation.signal]);
  const encoder = new TextEncoder();
  let controller;
  let reader;
  let response;
  let closed = false;
  let events = 0;
  let wake;
  let resolveStarted;
  const started = new Promise((resolve) => {
    resolveStarted = resolve;
  });
  const frame = (delta) => encoder.encode(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
  const done = () => encoder.encode("data: [DONE]\n\n");
  const notify = () => {
    wake?.();
    wake = undefined;
  };
  const close = () => {
    if (closed) return;
    closed = true;
    notify();
    signal.removeEventListener("abort", abort);
    try {
      controller?.close();
    } catch {
      /* The reader may have canceled. */
    }
  };
  const abort = () => {
    void reader?.cancel(signal.reason).catch(() => undefined);
    close();
  };
  signal.addEventListener("abort", abort, { once: true });

  const open = () => {
    if (response) return;
    const body = new ReadableStream(
      {
        start(value) {
          controller = value;
        },
        pull() {
          notify();
        },
        cancel(reason) {
          cancellation.abort(reason);
          close();
        },
      },
      { highWaterMark: 64 * 1024, size: (chunk) => chunk.byteLength },
    );
    response = new Response(body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
        "X-Request-Id": requestId,
      },
    });
    resolveStarted(response);
  };

  const emit = (activity) => {
    if (closed || signal.aborted || events >= 128) return;
    const hostname = activityHostname(activity.hostname);
    // Only accept the projected display fields. Never serialize tool args,
    // raw provider output, credentials or internal model reasoning into this feed.
    const delta = {
      kind: "activity",
      activity_id: String(activity.activity_id ?? "").slice(0, 160),
      tool: String(activity.tool ?? "").slice(0, 100),
      label: String(activity.label ?? "").slice(0, 200),
      status: activity.status,
      ...(activity.status === "done" && activity.results?.length
        ? {
            results: activity.results
              .slice(0, 12)
              .filter(
                (card) =>
                  typeof card?.title === "string" &&
                  typeof card.url === "string" &&
                  card.url.length <= 2048,
              )
              .map(({ title, url, subtitle }) => ({
                title: title.slice(0, 160),
                url: url.slice(0, 2048),
                subtitle: typeof subtitle === "string" ? subtitle.slice(0, 90) : undefined,
              })),
          }
        : {}),
      ...(Number.isSafeInteger(activity.duration_ms) && activity.duration_ms >= 0
        ? { duration_ms: activity.duration_ms }
        : {}),
      ...(activity.parent_id ? { parent_id: String(activity.parent_id).slice(0, 160) } : {}),
      ...(hostname ? { hostname } : {}),
    };
    if (
      !delta.activity_id ||
      !delta.tool ||
      !delta.label ||
      !["running", "done", "failed", "canceled", "paused", "queued", "partial", "skipped"].includes(
        delta.status,
      )
    )
      return;
    events += 1;
    open();
    controller.enqueue(frame(delta));
  };

  const sendError = (error, status = 502) => {
    if (closed || signal.aborted) return;
    controller.enqueue(
      frame({
        kind: "error",
        error:
          typeof error?.error === "string"
            ? error.error.slice(0, 600)
            : "KovaGPT could not complete this response. Please retry.",
        code: typeof error?.code === "string" ? error.code.slice(0, 100) : "chat_stream_failed",
        category:
          typeof error?.category === "string"
            ? error.category.slice(0, 100)
            : "model_provider_failure",
        retryable: typeof error?.retryable === "boolean" ? error.retryable : status >= 500,
        status,
        request_id: requestId,
      }),
    );
    controller.enqueue(done());
  };

  const relay = async (result) => {
    if (closed || signal.aborted) {
      await result.body?.cancel().catch(() => undefined);
      return;
    }
    if (
      !result.ok ||
      !result.headers.get("Content-Type")?.includes("text/event-stream") ||
      !result.body
    ) {
      let error;
      if (result.body && result.headers.get("Content-Type")?.includes("application/json")) {
        const errorReader = result.body.getReader();
        let text = "";
        const decoder = new TextDecoder();
        try {
          while (text.length <= 64 * 1024) {
            const chunk = await errorReader.read();
            if (chunk.done) break;
            text += decoder.decode(chunk.value, { stream: true });
          }
          if (text.length <= 64 * 1024) error = JSON.parse(text + decoder.decode());
        } catch {
          /* Return a public error if the envelope cannot be decoded. */
        } finally {
          await errorReader.cancel().catch(() => undefined);
        }
      } else await result.body?.cancel().catch(() => undefined);
      sendError(error, result.status >= 400 && result.status <= 599 ? result.status : 502);
      close();
      return;
    }
    reader = result.body.getReader();
    try {
      while (!closed && !signal.aborted) {
        // Respect the browser's read rate while relaying the bounded provider
        // stream. Status events themselves are separately capped above.
        if (controller.desiredSize <= 0) {
          await new Promise((resolve) => {
            wake = resolve;
          });
          continue;
        }
        const next = await reader.read();
        if (next.done) break;
        if (!closed) controller.enqueue(next.value);
      }
    } catch {
      sendError(undefined);
    } finally {
      reader.releaseLock();
      reader = undefined;
      close();
    }
  };

  return {
    signal,
    emit,
    async run(execute) {
      const completed = Promise.resolve()
        .then(execute)
        .then(
          async (result) => {
            if (!response) {
              closed = true;
              signal.removeEventListener("abort", abort);
              return result;
            }
            await relay(result);
            return response;
          },
          (error) => {
            if (!response) {
              close();
              throw error;
            }
            sendError(undefined);
            close();
            return response;
          },
        );
      return Promise.race([started, completed]);
    },
  };
}
