import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  hostedCaptchaRequired,
  hostedCaptchaSiteKey,
  loadHostedTurnstile,
} from "@/lib/hosted-auth-captcha";

type Pending = {
  key: string;
  resolve: (token: string) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
};

function Challenge({
  pending,
  complete,
}: {
  pending: Pending;
  complete: (pending: Pending, token?: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let widget: string | undefined;
    let api: Awaited<ReturnType<typeof loadHostedTurnstile>> | undefined;
    const fail = () => {
      if (!disposed) complete(pending);
    };
    const timer = window.setTimeout(fail, 120_000);
    void loadHostedTurnstile()
      .then((loaded) => {
        if (disposed || !container.current) return;
        api = loaded;
        widget = api.render(container.current, {
          sitekey: pending.key,
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
          size: "flexible",
          retry: "never",
          "refresh-expired": "never",
          callback: (token) => {
            if (!disposed) complete(pending, token);
          },
          "error-callback": fail,
          "expired-callback": fail,
          "timeout-callback": fail,
        });
      })
      .catch(fail);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (widget !== undefined) {
        try {
          api?.remove(widget);
        } catch {
          /* Widget already removed. */
        }
      }
    };
  }, [pending, complete]);
  return (
    <section
      aria-label="Security check"
      className="my-3 min-w-0 space-y-2 rounded-xl border border-border p-3"
    >
      <p role="status" className="text-sm text-muted-foreground">
        Complete the security check to continue.
      </p>
      <div ref={container} className="min-w-0 max-w-full" />
      <Button type="button" variant="ghost" className="w-full" onClick={() => complete(pending)}>
        Cancel security check
      </Button>
    </section>
  );
}

/** One fresh token for one SDK request. Never persists, caches, or reuses challenge tokens. */
export function useHostedAuthCaptcha() {
  const current = useRef<Pending | null>(null);
  const [active, setActive] = useState<Pending | null>(null);
  const complete = useCallback((pending: Pending, token?: string) => {
    if (current.current !== pending) return;
    current.current = null;
    if (pending.onAbort) pending.signal?.removeEventListener("abort", pending.onAbort);
    setActive(null);
    if (
      !pending.signal?.aborted &&
      typeof token === "string" &&
      token.length > 0 &&
      token.length <= 2048
    )
      pending.resolve(token);
    else pending.reject(new Error("captcha_not_completed"));
  }, []);
  const cancel = useCallback(() => {
    if (current.current) complete(current.current);
  }, [complete]);
  useEffect(
    () => () => {
      const pending = current.current;
      current.current = null;
      if (pending) {
        if (pending.onAbort) pending.signal?.removeEventListener("abort", pending.onAbort);
        pending.reject(new Error("captcha_cancelled"));
      }
    },
    [],
  );
  const request = useCallback(
    async (signal?: AbortSignal): Promise<string | undefined> => {
      signal?.throwIfAborted();
      const key = hostedCaptchaSiteKey();
      if (!key) return undefined;
      if (current.current) throw new Error("captcha_in_progress");
      return new Promise<string>((resolve, reject) => {
        const pending: Pending = { key, resolve, reject, signal };
        pending.onAbort = () => complete(pending);
        current.current = pending;
        signal?.addEventListener("abort", pending.onAbort, { once: true });
        if (signal?.aborted) {
          complete(pending);
          return;
        }
        setActive(pending);
      });
    },
    [complete],
  );
  return {
    required: hostedCaptchaRequired(),
    request,
    cancel,
    challenge: active ? <Challenge pending={active} complete={complete} /> : null,
  };
}
