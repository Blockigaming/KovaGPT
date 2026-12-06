import { z } from "zod";

const MAX_SOURCE = 16_000;
const MAX_RESULT = 12_000;

const controlId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/);
const controlLabel = z.string().trim().min(1).max(100);
const button = z.strictObject({ id: controlId, label: controlLabel, type: z.literal("button") });
const slider = z
  .strictObject({
    id: controlId,
    label: controlLabel,
    type: z.literal("range"),
    min: z.number().min(-1_000_000).max(1_000_000),
    max: z.number().min(-1_000_000).max(1_000_000),
    step: z.number().min(0.000001).max(1_000_000),
    value: z.number().min(-1_000_000).max(1_000_000),
  })
  .refine(
    ({ min, max, step, value }) => max > min && step <= max - min && value >= min && value <= max,
  );
const input = z.strictObject({
  id: controlId,
  label: controlLabel,
  type: z.literal("text"),
  value: z.string().max(240),
});
const view = z
  .strictObject({
    state: z.json(),
    text: z.string().max(3000),
    controls: z.array(z.union([button, slider, input])).max(12),
  })
  .refine(({ controls }) => new Set(controls.map(({ id }) => id)).size === controls.length);

export type InlineAppView = z.output<typeof view>;
export type InlineAppEvent =
  | { type: "start" }
  | { type: "button"; id: string }
  | { type: "range"; id: string; value: number }
  | { type: "text"; id: string; value: string };

export function inlineAppSource(source: string) {
  return source.trim().length > 0 && source.length <= MAX_SOURCE ? source : null;
}

export function parseInlineAppView(result: unknown): InlineAppView | null {
  if (typeof result !== "string" || result.length > MAX_RESULT) return null;
  try {
    const raw = JSON.parse(result) as unknown;
    // Bound depth before recursively parsing JSON state.
    const queue = [{ value: raw, depth: 0 }];
    for (let i = 0; i < queue.length; i++) {
      const { value, depth } = queue[i];
      if (depth > 14 || queue.length > 1500) return null;
      if (value !== null && typeof value === "object") {
        for (const child of Object.values(value)) queue.push({ value: child, depth: depth + 1 });
      }
    }
    const parsed = view.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Generated source arrives only through a private port. It never becomes frame HTML.
export const INLINE_APP_DOCUMENT = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"><script>
(() => {
  const workerMain = function (scope) {
    const object = ({}).constructor;
    const receive = scope.addEventListener.bind(scope);
    const send = scope.postMessage.bind(scope);
    const stringify = scope.JSON.stringify.bind(scope.JSON);
    const read = object.getOwnPropertyDescriptor;
    const getPrototype = object.getPrototypeOf;
    const define = object.defineProperty;
    const isForbidden = ["Worker", "SharedWorker", "importScripts", "postMessage", "indexedDB",
      "caches", "fetch", "WebSocket", "WebTransport", "XMLHttpRequest", "BroadcastChannel",
      "setTimeout", "setInterval", "requestAnimationFrame"];
    for (const key of isForbidden) {
      for (let owner = scope; owner; owner = getPrototype(owner)) {
        const descriptor = read(owner, key);
        if (descriptor && !descriptor.configurable) {
          send({ error: true });
          scope.close();
          return;
        }
        if (descriptor) delete owner[key];
      }
      define(scope, key, { value: undefined });
    }

    receive("message", (event) => {
      const { state, action } = event.data;
      try {
        if (typeof scope.kovaApp !== "function") throw null;
        const text = stringify(scope.kovaApp(state, action));
        if (typeof text !== "string" || text.length > ${MAX_RESULT}) throw null;
        send({ text });
      } catch {
        send({ error: true });
      }
    }, { once: true });
  };

  window.addEventListener("message", function bind(event) {
    if (event.source !== window.parent || event.data !== "kova-app-bind" || event.ports.length !== 1) return;
    window.removeEventListener("message", bind);
    const port = event.ports[0];
    let running = false;
    port.onmessage = ({ data }) => {
      if (running || typeof data?.source !== "string" || data.source.length > ${MAX_SOURCE}) return;
      running = true;
      // Keep source in its own script statement space following the closed callback.
      // A blob worker may execute its initial bytes without allowing script imports.
      const bootstrap = URL.createObjectURL(new Blob(
        ["(" + workerMain.toString() + ")(this);\\n", data.source],
        { type: "text/javascript" }
      ));
      let worker;
      let done = false;
      const timer = setTimeout(() => finish({ error: true }), 750);
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        worker?.terminate();
        URL.revokeObjectURL(bootstrap);
        running = false;
        port.postMessage(result);
      }
      try {
        worker = new Worker(bootstrap);
        worker.onmessage = ({ data }) => finish(
          typeof data?.text === "string" && data.text.length <= ${MAX_RESULT} ? { text: data.text } : { error: true }
        );
        worker.onerror = () => finish({ error: true });
        worker.postMessage({ state: data.state, action: data.action });
      } catch {
        finish({ error: true });
      }
    };
    port.postMessage({ ready: true });
  });
})();
</script>`;

// The server's nonce is for the fixed frame bootstrap. Generated source never enters HTML.
export function withInlineAppNonce(nonce: string | undefined) {
  return nonce && /^[A-Za-z0-9+/]{22}==$/.test(nonce)
    ? INLINE_APP_DOCUMENT.replace("<script>", `<script nonce="${nonce}">`)
    : INLINE_APP_DOCUMENT;
}

export const INLINE_CUSTOM_APP_INSTRUCTION =
  "For explicitly requested custom JavaScript inline apps, emit a complete fenced kova-app block " +
  "containing only JavaScript. Assign a synchronous function to globalThis.kovaApp. Kova runs it " +
  "in an isolated worker only when the user starts the app or uses a control. It receives JSON " +
  "state (null at first) and an event ({type:'start'} or {type:'button'|'range'|'text',id,value?}). " +
  "Return {state:<JSON>,text:<plain display text>,controls:[{id,label,type:'button'}, " +
  "{id,label,type:'range',min,max,step,value}, or {id,label,type:'text',value}]}. " +
  "There is no DOM, fetch, persistent storage, time-based animation, or external SDK. " +
  "Use this only for local interactive computation. Keep normal kova-interactive for built-in controls.";
