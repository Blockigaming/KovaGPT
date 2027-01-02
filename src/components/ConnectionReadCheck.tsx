import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { checkConnectionRead, type CheckTarget } from "@/lib/connection-check.functions";

const services = {
  gmail: "Gmail search",
  "google-calendar": "Calendar search",
  "google-drive": "Drive search",
  "google-docs": "Docs search through Drive",
  github: "Repository metadata",
};
const failures = {
  plan: "This check requires Kova Plus or Pro.",
  access: "Access changed or was denied. Refresh status and review permissions.",
  limited: "The check limit was reached. Try again later.",
  unavailable: "Couldn’t verify read access. Try again later.",
};

type ReadCheckProps = { owner: string; target: CheckTarget; disabled: boolean; label: string };

export function ConnectionReadCheck(props: ReadCheckProps) {
  // A service, account, user or grant change invalidates all previous feedback.
  return <AccountReadCheck key={JSON.stringify([props.owner, props.target])} {...props} />;
}

function AccountReadCheck({ owner, target, disabled, label }: ReadCheckProps) {
  const verify = useServerFn(checkConnectionRead);
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "verified" | keyof typeof failures>(
    "idle",
  );
  useEffect(() => {
    setState("idle");
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [disabled]);
  async function run() {
    if (disabled || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setState("checking");
    const timeout = window.setTimeout(() => {
      if (pending.current === request) {
        pending.current = null;
        request.abort();
        setState("unavailable");
      }
    }, 20000);
    try {
      const result = await verify({
        data: target,
        headers: { "X-Kova-Owner": owner },
        signal: request.signal,
      });
      if (pending.current === request)
        setState(
          result?.verified === true
            ? "verified"
            : result?.verified === false && Object.hasOwn(failures, result.reason)
              ? result.reason
              : "unavailable",
        );
    } catch {
      if (pending.current === request) setState("unavailable");
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === request) pending.current = null;
    }
  }
  const scope = services[target.service];
  return (
    <div className="min-w-0 max-w-full">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 text-sm"
        disabled={disabled || state === "checking"}
        aria-label={`Check read access for ${label}`}
        onClick={() => void run()}
      >
        {state === "checking" ? "Checking access…" : "Check read access"}
      </Button>
      <div role="status" className="max-w-sm text-xs text-muted-foreground">
        {disabled || state === "idle"
          ? null
          : state === "verified"
            ? scope + " verified for this request."
            : state === "checking"
              ? "Checking " + scope.toLowerCase() + "…"
              : failures[state]}
      </div>
    </div>
  );
}
