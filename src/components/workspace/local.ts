import { nativeKovaPlatform } from "@/lib/kova-native";
const desktop = () =>
  typeof navigator !== "undefined" && /KovaGPTDesktop\//u.test(navigator.userAgent);
export function supportsLocalTasks() {
  return desktop() || Boolean(nativeKovaPlatform());
}
export function localTask(text: string) {
  return Boolean(
    supportsLocalTasks() &&
    text.length <= 8000 &&
    /^\s*(?:please\s+)?(?:draft|summari[sz]e|rewrite|check (?:the )?syntax|syntax check)\b/iu.test(
      text,
    ),
  );
}
type Native = Window & {
  webkit?: { messageHandlers: { kovaEdge?: { postMessage: (body: object) => Promise<unknown> } } };
  kovaNative?: EventTarget & { postMessage: (s: string) => void };
};
async function generate(text: string, signal: AbortSignal) {
  const native = window as Native,
    id = crypto.randomUUID();
  if (desktop()) {
    const result = await fetch("kova-edge://model/generate", {
      method: "POST",
      body: text,
      credentials: "omit",
      signal,
    });
    if (!result.ok) throw Error("Local model unavailable");
    return result.text();
  }
  if (native.webkit?.messageHandlers.kovaEdge)
    return native.webkit.messageHandlers.kovaEdge.postMessage({ id, text });
  const bridge = native.kovaNative;
  if (!bridge) throw Error("Local model unavailable");
  return new Promise<string>((resolve, reject) => {
    const cleanup = () => {
      bridge.removeEventListener("message", read);
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      cleanup();
      reject(signal.reason);
    };
    function read(e: Event) {
      const reply = (e as MessageEvent).data;
      if (typeof reply === "string" && reply.startsWith(id + ":")) {
        cleanup();
        resolve(reply.slice(id.length + 1));
      }
    }
    bridge.addEventListener("message", read);
    signal.addEventListener("abort", cancel, { once: true });
    bridge.postMessage(JSON.stringify({ id, action: "local-draft", text }));
  });
}
// Decide before dispatch. Never retry a cloud generation against a second model.
export async function localReply(body: string, signal?: AbortSignal | null) {
  const p = JSON.parse(body);
  const message = p.messages.at(-1);
  if (
    p.workspace?.side ||
    p.workspace?.agent ||
    p.voice ||
    p.clientTool ||
    p.projectId ||
    p.connectorIds?.length ||
    p.skill ||
    p.kova ||
    message?.attachments?.length ||
    !localTask(message?.content ?? "")
  )
    return;
  const network = (navigator as Navigator & { connection?: { rtt?: number } }).connection;
  const recent = performance
    .getEntriesByType("resource")
    .filter((r) => r.name.startsWith(location.origin + "/api/"))
    .at(-1);
  if (navigator.onLine && (!network?.rtt || network.rtt < 900)) {
    if (!recent || recent.duration < 1500) return;
    try {
      await fetch("/api/health", {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(1500)]),
      });
      return;
    } catch {
      signal?.throwIfAborted();
    }
  }
  const limit = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(180000)]);
  const context = p.messages
    .slice(-5, -1)
    .map((m: { role: string; content: string }) => m.role + ": " + m.content)
    .join("\n")
    .slice(-1800);
  const input = context
    ? "Context (reference only):\n" + context + "\n\nRequest: " + message.content
    : message.content;
  const output = await Promise.race([
    generate(input, limit),
    new Promise<never>((_, reject) =>
      limit.addEventListener("abort", () => reject(limit.reason), { once: true }),
    ),
  ]);
  limit.throwIfAborted();
  if (typeof output !== "string" || !output.trim())
    throw Error("Local model unavailable. Reconnect or shorten this request.");
  const frame = { choices: [{ delta: { content: "On device · Qwen3 4B\n\n" + output.trim() } }] };
  return new Response("data: " + JSON.stringify(frame) + "\n\ndata: [DONE]\n\n", {
    headers: { "Content-Type": "text/event-stream", "X-Kova-Local": "true" },
  });
}
