import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { nativeAppleSignInBridge, startNativeAppleSignIn } from "@/lib/apple-sign-in-browser";
import { getSafePostAuthRedirect, rememberPostAuthRedirect } from "@/lib/oauth-session";
import { cn } from "@/lib/utils";

export function AppleSignInButton({
  disabled = false,
  onStart,
  onEnd,
  className,
}: {
  disabled?: boolean;
  onStart: () => boolean;
  onEnd: () => void;
  className?: string;
}) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const completion = useRef(onEnd);
  completion.current = onEnd;
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    if (nativeAppleSignInBridge())
      void fetch("/api/auth/apple/options", {
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      })
        .then(async (response) => {
          const result = response.ok ? await response.json() : null;
          if (!controller.signal.aborted) setAvailable(result?.available === true);
        })
        .catch(() => undefined);
    return () => {
      mounted.current = false;
      controller.abort();
      const active = request.current;
      request.current = null;
      if (active) {
        active.abort();
        // The dialog can close while its parent stays mounted. Release its
        // submit guard now; a late native result cannot release a newer attempt.
        completion.current();
      }
    };
  }, []);

  if (!available) return null;

  const signIn = async () => {
    if (request.current || disabled || !onStart()) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      rememberPostAuthRedirect();
      const result = await startNativeAppleSignIn(controller.signal);
      if (controller.signal.aborted || result.status === "cancelled") return;
      window.location.replace(getSafePostAuthRedirect());
    } catch (error) {
      if (!controller.signal.aborted) {
        toast.error(
          error instanceof Error && !error.message.startsWith("apple_")
            ? error.message
            : "Apple sign-in could not finish. Please try again.",
        );
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (mounted.current) setBusy(false);
        completion.current();
      }
    }
  };

  return (
    <button
      type="button"
      onClick={() => void signIn()}
      disabled={disabled || busy}
      aria-busy={busy}
      style={{
        backgroundColor: "#fff",
        color: "#000",
        borderColor: "#000",
        height: 48,
        minHeight: 48,
        gap: 0,
        padding: "0 20px",
        fontSize: 20,
      }}
      className={cn(
        "flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border bg-foreground px-4 text-base font-medium text-background disabled:opacity-60",
        className,
      )}
    >
      <span
        className="inline-flex h-12 w-[34px] shrink-0 items-center justify-center"
        aria-hidden="true"
      >
        {busy ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <img src="/brand/apple-sign-in-logo-black.svg" alt="" className="h-12 w-auto" />
        )}
      </span>
      Continue with Apple
    </button>
  );
}
