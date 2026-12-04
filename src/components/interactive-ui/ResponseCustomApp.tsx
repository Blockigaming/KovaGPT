import { useEffect, useRef, useState } from "react";
import {
  withInlineAppNonce,
  inlineAppSource,
  parseInlineAppView,
  type InlineAppEvent,
  type InlineAppView,
} from "@/lib/inline-custom-app";

function AppRunner({ source }: { source: string }) {
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [view, setView] = useState<InlineAppView | null>(null);
  const [inputs, setInputs] = useState(new Map<string, string>());
  const transport = useRef<MessagePort | null>(null);
  const pending = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  function close() {
    const port = transport.current;
    transport.current = null;
    if (port) {
      port.onmessage = null;
      port.onmessageerror = null;
      port.close();
    }
    window.clearTimeout(timer.current);
    pending.current = false;
  }

  useEffect(() => close, []);

  function fail() {
    close();
    setRunning(false);
    setBusy(false);
    setError(true);
  }

  function send(action: InlineAppEvent, state: InlineAppView["state"] = view?.state ?? null) {
    if (!transport.current || pending.current) return;
    pending.current = true;
    setBusy(true);
    timer.current = window.setTimeout(fail, 2000);
    try {
      transport.current.postMessage({ source, state, action });
    } catch {
      fail();
    }
  }

  function bind(frame: HTMLIFrameElement) {
    if (!frame.contentWindow || transport.current) return;
    const channel = new MessageChannel();
    const port = channel.port1;
    transport.current = port;
    let ready = false;
    port.onmessage = ({ data }) => {
      if (transport.current !== port) return;
      if (data?.ready === true) {
        if (ready) return fail();
        ready = true;
        window.clearTimeout(timer.current);
        send({ type: "start" }, null);
        return;
      }
      if (!ready || !pending.current) return fail();
      window.clearTimeout(timer.current);
      pending.current = false;
      if (data?.error === true) return fail();
      const next = parseInlineAppView(data?.text);
      if (!next) return fail();
      setView(next);
      setInputs(new Map());
      setBusy(false);
    };
    port.onmessageerror = () => {
      if (transport.current === port) fail();
    };
    try {
      frame.contentWindow.postMessage("kova-app-bind", "*", [channel.port2]);
    } catch {
      channel.port2.close();
      fail();
    }
  }

  return (
    <section className="my-4 grid gap-3 text-sm" aria-label="Interactive JavaScript app">
      {running && (
        <iframe
          hidden
          sandbox="allow-scripts"
          srcDoc={withInlineAppNonce(
            document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.content,
          )}
          title="Isolated JavaScript app runtime"
          onLoad={(event) => bind(event.currentTarget)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <button
            type="button"
            className="kova-preview-action"
            onClick={() => {
              close();
              setRunning(false);
              setBusy(false);
              setView(null);
              setInputs(new Map());
            }}
          >
            Stop app
          </button>
        ) : (
          <button
            type="button"
            className="kova-preview-action"
            onClick={() => {
              setError(false);
              setRunning(true);
              setBusy(true);
              setView(null);
              setInputs(new Map());
              timer.current = window.setTimeout(fail, 2500);
            }}
          >
            {error ? "Restart app" : "Run JavaScript app"}
          </button>
        )}
        {busy && <span role="status">Working…</span>}
      </div>
      {error && <p role="alert">The app stopped before returning a valid result.</p>}
      {running && view && (
        <>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" aria-live="polite">
            {view.text}
          </p>
          <div className="grid max-w-full gap-2">
            {view.controls.map((control) => {
              if (control.type === "button")
                return (
                  <button
                    key={control.id}
                    type="button"
                    className="kova-preview-action justify-self-start"
                    disabled={busy}
                    onClick={() => send({ type: "button", id: control.id })}
                  >
                    {control.label}
                  </button>
                );
              if (control.type === "range")
                return (
                  <label key={control.id} className="grid gap-2">
                    {control.label}
                    <input
                      type="range"
                      className="w-full"
                      min={control.min}
                      max={control.max}
                      step={control.step}
                      value={Number(inputs.get(control.id) ?? control.value)}
                      disabled={busy}
                      onChange={(event) =>
                        setInputs(new Map(inputs).set(control.id, event.currentTarget.value))
                      }
                      onPointerUp={(event) =>
                        send({
                          type: "range",
                          id: control.id,
                          value: Number(event.currentTarget.value),
                        })
                      }
                      onKeyUp={(event) => {
                        if (
                          event.key.startsWith("Arrow") ||
                          ["Home", "End", "PageUp", "PageDown"].includes(event.key)
                        )
                          send({
                            type: "range",
                            id: control.id,
                            value: Number(event.currentTarget.value),
                          });
                      }}
                    />
                  </label>
                );
              return (
                <form
                  key={control.id}
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    send({
                      type: "text",
                      id: control.id,
                      value: inputs.get(control.id) ?? control.value,
                    });
                  }}
                >
                  <label className="grid min-w-0 flex-1 gap-1">
                    {control.label}
                    <input
                      className="w-full rounded-md border border-input bg-background px-2 py-2"
                      value={inputs.get(control.id) ?? control.value}
                      disabled={busy}
                      maxLength={240}
                      onChange={(event) =>
                        setInputs(new Map(inputs).set(control.id, event.currentTarget.value))
                      }
                    />
                  </label>
                  <button type="submit" className="kova-preview-action" disabled={busy}>
                    Apply
                  </button>
                </form>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

export default function ResponseCustomApp({
  source,
  interrupted,
}: {
  source: string;
  interrupted: boolean;
}) {
  if (interrupted) return <p role="status">The app code is incomplete.</p>;
  const app = inlineAppSource(source);
  if (!app) return <p role="status">The app code is missing or too large.</p>;
  return <AppRunner key={app} source={app} />;
}
