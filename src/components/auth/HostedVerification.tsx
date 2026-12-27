import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { resolveLegacyAuthContext } from "@/integrations/supabase/client";
import { hostedVerification, type VerificationStatus } from "@/lib/hosted-verification";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Scope = { ownerId?: string; accessToken?: string };
type Attempt = {
  scope: Scope;
  controller: AbortController;
  busy: boolean;
  token?: string;
  sent?: boolean;
  unsubscribe?: () => void;
};
type View = {
  scope: Scope;
  busy: boolean;
  error?: string;
  status?: VerificationStatus;
  codes?: string[];
  request?: { id: string; code: string };
  sent?: boolean;
  closed?: boolean;
};
const normalized = (code: string) => code.replace(/[\s-]/gu, "").toLowerCase();
const recoveryFormat = /^[a-f0-9]{32}$/u;
const sixDigits = /^\d{6}$/u;
const changed = "Your sign-in changed. Reopen this screen to continue.";

function recoveryCodes(codes?: string[]) {
  if (
    !Array.isArray(codes) ||
    codes.length !== 8 ||
    !codes.every((code) => typeof code === "string" && recoveryFormat.test(normalized(code))) ||
    new Set(codes.map(normalized)).size !== codes.length
  )
    throw new Error("invalid_recovery_codes");
  return codes;
}

// Pin all requests and disclosures to one hosted session, including status reads
// after a mutation. Nothing from a previous account is rendered during a switch.
function useVerification(
  ownerId?: string,
  accessToken?: string,
  onVerified?: (session: Session) => void,
) {
  const scope = useMemo(() => ({ ownerId, accessToken }), [ownerId, accessToken]);
  const latest = useRef({ scope, onVerified });
  latest.current = { scope, onVerified };
  const active = useRef<Attempt | null>(null);
  const [view, setView] = useState<View>({ scope, busy: true });

  const run = useCallback(
    async (action: string, input?: { id?: string; code?: string }) => {
      const attempt = active.current;
      if (
        !attempt ||
        attempt.scope !== scope ||
        attempt.busy ||
        latest.current.scope !== scope ||
        (action === "send" && attempt.sent)
      )
        return;
      const { signal } = attempt.controller;
      const current = () =>
        active.current === attempt && latest.current.scope === scope && !signal.aborted;
      if (!current()) return;
      attempt.busy = true;
      setView((old) => ({ ...old, busy: true, error: undefined }));
      const invalidate = () => {
        if (!current()) return;
        attempt.controller.abort();
        setView({ scope, busy: false, error: changed });
      };
      let refreshing = false;
      try {
        const context = await resolveLegacyAuthContext();
        if (!current()) return;
        const readSession = async () => {
          signal.throwIfAborted();
          context.assertCurrent();
          const { data, error } = await context.auth.getSession();
          const session = data.session;
          if (
            !current() ||
            error ||
            !session?.access_token ||
            session.user.id !== scope.ownerId ||
            (attempt.token && session.access_token !== attempt.token)
          ) {
            invalidate();
            throw new Error("session_changed");
          }
          context.assertCurrent();
          attempt.token = session.access_token;
          return session;
        };
        let session = await readSession();
        if (!attempt.unsubscribe) {
          const { data } = context.auth.onAuthStateChange((_event, next) => {
            if (next?.user.id !== scope.ownerId || next?.access_token !== attempt.token)
              invalidate();
          });
          attempt.unsubscribe = () => data.subscription.unsubscribe();
        }
        if (!current()) return;
        if (action !== "status") {
          const result = await hostedVerification(session, action, input, signal);
          session = await readSession();
          if (!current() || result.ok !== true) throw new Error("verification_failed");
          if (action === "enable" || action === "rotate") {
            const codes = recoveryCodes(result.codes);
            setView((old) => ({ ...old, codes }));
          } else if (action === "request") {
            const { id, code } = result;
            if (!id || typeof code !== "string" || !sixDigits.test(code))
              throw new Error("invalid_request");
            setView((old) => ({ ...old, request: { id, code } }));
          } else if (action === "send") {
            attempt.sent = true;
            setView((old) => ({ ...old, sent: true }));
          }
          refreshing = true;
        }
        const status = await hostedVerification(session, "status", undefined, signal);
        session = await readSession();
        if (!current() || status.ok !== true || typeof status.required !== "boolean")
          throw new Error("invalid_status");
        if (latest.current.onVerified && status.required === false) {
          attempt.controller.abort();
          setView({ scope, busy: false, closed: true });
          latest.current.onVerified(session);
          return;
        }
        const pending = status.required && ["recover", "verify", "check"].includes(action);
        setView((old) => ({
          ...old,
          status,
          error: pending
            ? "Sign-in is still pending. Check your verification method and try again."
            : undefined,
        }));
      } catch {
        if (current()) {
          const error =
            refreshing || action === "status"
              ? "Could not refresh your verification status. Try again."
              : action === "check"
                ? "Approval was not confirmed. Check the other device or request a new code."
                : ["verify", "recover", "approve"].includes(action)
                  ? "That code could not be verified. Check the code and try again."
                  : action === "send"
                    ? "We couldn’t send the text. Try another sign-in method."
                    : "This change could not be confirmed. Sign in again and retry.";
          setView((old) => ({ ...old, error, status: refreshing ? undefined : old.status }));
        }
      } finally {
        attempt.busy = false;
        if (current()) setView((old) => ({ ...old, busy: false }));
      }
    },
    [scope],
  );

  useEffect(() => {
    setView({ scope, busy: Boolean(scope.ownerId) });
    if (!scope.ownerId) return;
    const attempt: Attempt = {
      scope,
      controller: new AbortController(),
      busy: false,
      token: scope.accessToken,
    };
    active.current = attempt;
    void run("status");
    return () => {
      attempt.controller.abort();
      attempt.unsubscribe?.();
      if (active.current === attempt) active.current = null;
    };
  }, [scope, run]);

  const cancel = () => {
    const attempt = active.current;
    if (attempt?.scope !== scope || latest.current.scope !== scope) return false;
    attempt.controller.abort();
    active.current = null;
    setView({ scope, busy: false, closed: true });
    return true;
  };
  const hideCodes = () => setView((old) => ({ ...old, codes: undefined }));
  const clearError = () => setView((old) => ({ ...old, error: undefined }));
  return {
    view: view.scope === scope ? view : ({ scope, busy: true } as View),
    run,
    cancel,
    hideCodes,
    clearError,
  };
}

const confirmations = {
  enable: {
    label: "Turn on additional check",
    prompt:
      "This device will be trusted. Save the recovery codes after you turn this on. You’ll need a code or a trusted device for future sign-ins.",
    confirm: "Confirm and turn on",
  },
  rotate: {
    label: "Replace recovery codes",
    prompt: "All previous recovery codes will stop working immediately.",
    confirm: "Confirm replacement",
  },
  disable: {
    label: "Turn off additional check",
    prompt:
      "You’ll lose these recovery codes and trusted device approvals. Your authenticator settings stay the same.",
    confirm: "Confirm and turn off",
  },
};

export function HostedVerificationPanel({ ownerId }: { ownerId: string }) {
  const { view, run, hideCodes } = useVerification(ownerId);
  const { status, busy, error, codes } = view;
  const [confirm, setConfirm] = useState<keyof typeof confirmations | null>(null);
  const [answer, setAnswer] = useState({ id: "", code: "" });
  useEffect(() => {
    setConfirm(null);
    setAnswer({ id: "", code: "" });
  }, [ownerId]);
  const canChange = status?.enabled ? status.canManage === true : status?.fresh === true;
  const actions = status?.enabled ? (["rotate", "disable"] as const) : (["enable"] as const);
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-card/60 p-5 text-sm">
      <h3 className="font-semibold">Additional sign-in check</h3>
      <p className="text-muted-foreground">
        Approve sign-ins on a trusted device or use a single-use recovery code. An eligible linked
        phone is included automatically at setup. If you use an authenticator app, it’s still
        required.
      </p>
      {status && !status.required && !canChange && !codes && (
        <p>
          To change these settings, sign in again with a password, a connected provider or a
          passkey. Use a trusted device or an eligible text message instead of a recovery code.
        </p>
      )}
      {busy && <p role="status">Checking…</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {codes ? (
        <div className="space-y-3">
          <p>Save these codes somewhere private. You can only see them once.</p>
          <ul className="space-y-1 rounded-lg bg-muted p-3 font-mono text-xs break-all select-text">
            {codes.map((code, index) => (
              <li key={index}>{code}</li>
            ))}
          </ul>
          <Button type="button" onClick={hideCodes}>
            I saved my codes
          </Button>
        </div>
      ) : (
        status &&
        !status.required &&
        (confirm ? (
          <div className="space-y-2">
            <p>{confirmations[confirm].prompt}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || !canChange}
                onClick={() => {
                  setConfirm(null);
                  void run(confirm);
                }}
              >
                {confirmations[confirm].confirm}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            {status.enabled && (
              <>
                <p>{status.remaining} recovery codes left</p>
                {status.sms && <p>Text messages enabled {status.maskedPhone}</p>}
                <h4 className="font-medium">Trusted devices</h4>
                <p className="text-muted-foreground">
                  Only trust a device you control. Adding one requires a recent sign-in with a
                  password, a connected provider or a passkey.
                </p>
                {!status.trusted && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || !canChange}
                    onClick={() => void run("trust")}
                  >
                    Trust this device
                  </Button>
                )}
                {status.devices?.map(({ id, current }) => (
                  <div key={id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {current ? "This device" : "Trusted device"} · {id.slice(0, 8)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || !canChange}
                      aria-label={`Revoke device ${id.slice(0, 8)}`}
                      onClick={() => void run("revoke", { id })}
                    >
                      Revoke device
                    </Button>
                  </div>
                ))}
                {status.trusted && (
                  <>
                    <h4 className="font-medium">Sign-in requests</h4>
                    <p>
                      Only approve a sign-in you started. Enter the code displayed on your other
                      device.
                    </p>
                    {!status.pending?.length && (
                      <p className="text-muted-foreground">No pending requests</p>
                    )}
                    {status.pending?.map(({ id, expiresAt }) => {
                      const code = answer.id === id ? answer.code : "";
                      return (
                        <div key={id} className="space-y-2 rounded-lg border border-border p-3">
                          <label htmlFor={`approval-${id}`}>
                            Request {id.slice(0, 8)} · Expires{" "}
                            {new Date(expiresAt).toLocaleTimeString()}
                          </label>
                          <Input
                            id={`approval-${id}`}
                            value={code}
                            inputMode="numeric"
                            autoComplete="off"
                            disabled={busy}
                            placeholder="6-digit code"
                            onChange={(event) =>
                              setAnswer({
                                id,
                                code: event.target.value.replace(/\D/gu, "").slice(0, 6),
                              })
                            }
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              disabled={busy || !sixDigits.test(code)}
                              onClick={() => {
                                setAnswer({ id: "", code: "" });
                                void run("approve", { id, code });
                              }}
                            >
                              Approve
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                setAnswer({ id: "", code: "" });
                                void run("deny", { id });
                              }}
                            >
                              Deny
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {actions.map((key) => (
                <Button
                  type="button"
                  key={key}
                  variant={status.enabled ? "outline" : "default"}
                  disabled={busy || !canChange}
                  onClick={() => setConfirm(key)}
                >
                  {confirmations[key].label}
                </Button>
              ))}
            </div>
          </>
        ))
      )}
      {status?.required && <p>Complete the additional sign-in check to manage your settings.</p>}
      {!codes && !confirm && error !== changed && (
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void run("status")}>
          {status?.trusted ? "Refresh requests" : "Refresh status"}
        </Button>
      )}
    </section>
  );
}

export function HostedVerificationDialog({
  open,
  session,
  onVerified,
  onCancel,
}: {
  open: boolean;
  session: Session | null;
  onVerified: (session: Session) => void;
  onCancel: () => void;
}) {
  const token = open ? session?.access_token : undefined;
  const ownerId = token ? session?.user.id : undefined;
  const { view, run, cancel, clearError } = useVerification(ownerId, token, onVerified);
  const { status, request, busy, sent, error } = view;
  const [method, setMethod] = useState<"recover" | "verify" | "check" | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => {
    setCode("");
    setMethod(null);
  }, [ownerId, token]);
  const close = () => {
    if (!cancel()) return;
    setCode("");
    onCancel();
  };
  if (!ownerId || view.closed) return null;
  const recovery = method === "recover";
  const valid = recovery ? recoveryFormat.test(normalized(code)) : sixDigits.test(code);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="sm:max-w-md" closeLabel="Cancel sign in">
        <DialogHeader>
          <DialogTitle>Additional sign-in check</DialogTitle>
          <DialogDescription>
            Confirm this sign-in with a trusted device, a recovery code
            {status?.sms ? " or a text message" : ""}. Any required authenticator check still
            applies.
          </DialogDescription>
        </DialogHeader>
        {busy && (
          <p role="status" className="text-sm">
            Checking…
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!status && !busy && error !== changed && (
          <Button type="button" variant="outline" onClick={() => void run("status")}>
            Try again
          </Button>
        )}
        {status?.required && (
          <div className="space-y-3">
            {!method ? (
              <>
                <Button
                  type="button"
                  className="w-full"
                  disabled={busy}
                  onClick={() => {
                    setMethod("check");
                    if (!request) void run("request");
                  }}
                >
                  Use a trusted device
                </Button>
                {status.sms && (
                  <Button
                    type="button"
                    className="w-full"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setMethod("verify");
                      if (!sent) void run("send");
                    }}
                  >
                    {sent ? "Enter SMS code" : `Text me a code ${status.maskedPhone ?? ""}`.trim()}
                  </Button>
                )}
                <Button
                  type="button"
                  className="w-full"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setMethod("recover")}
                >
                  Use a recovery code
                </Button>
              </>
            ) : method === "check" ? (
              <>
                {request && (
                  <>
                    <p className="text-sm">
                      On your trusted device, open Security settings and refresh sign-in requests.
                      Enter this code for request {request.id.slice(0, 8)}.
                    </p>
                    <p className="text-center font-mono text-2xl tracking-[0.25em] select-text">
                      {request.code}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Never share this code with anyone.
                    </p>
                    <Button
                      type="button"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void run("check", request)}
                    >
                      Check approval
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  className="w-full"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run("request")}
                >
                  Request a new code
                </Button>
              </>
            ) : recovery || (sent && status.sms) ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!valid || busy) return;
                  void run(method, { code: recovery ? normalized(code) : code });
                  setCode("");
                }}
              >
                <label htmlFor="hosted-verification-code" className="text-sm">
                  {recovery
                    ? "Single-use recovery code"
                    : `SMS code sent to ${status.maskedPhone ?? "your linked phone"}`}
                </label>
                <Input
                  id="hosted-verification-code"
                  value={code}
                  type={recovery ? "password" : "text"}
                  autoComplete={recovery ? "off" : "one-time-code"}
                  autoCapitalize="none"
                  spellCheck={false}
                  inputMode={recovery ? "text" : "numeric"}
                  maxLength={recovery ? 80 : 6}
                  disabled={busy}
                  onChange={(event) =>
                    setCode(
                      recovery
                        ? event.target.value
                        : event.target.value.replace(/\D/gu, "").slice(0, 6),
                    )
                  }
                />
                <Button type="submit" className="w-full" disabled={busy || !valid}>
                  Verify and sign in
                </Button>
              </form>
            ) : (
              !busy &&
              status.sms && (
                <Button
                  type="button"
                  className="w-full"
                  variant="outline"
                  onClick={() => void run("send")}
                >
                  Try sending again
                </Button>
              )
            )}
            {method && (
              <Button
                type="button"
                className="w-full"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setCode("");
                  clearError();
                  setMethod(null);
                }}
              >
                Other verification methods
              </Button>
            )}
          </div>
        )}
        <Button type="button" className="w-full" variant="ghost" onClick={close}>
          Cancel sign in
        </Button>
      </DialogContent>
    </Dialog>
  );
}
