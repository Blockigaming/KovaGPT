import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { KeyRound, Loader2 } from "lucide-react";
import { resolveLegacyAuthContext, verifyLegacyAuthMfa } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type TotpFactor = { id: string; friendly_name?: string | null };

export function MfaChallengeDialog({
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
  const [factor, setFactor] = useState<TotpFactor | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const latest = useRef({ open, session, onVerified, onCancel });
  latest.current = { open, session, onVerified, onCancel };
  type Lifetime = { controller: AbortController; ownerId: string; accessToken: string };
  const lifetime = useRef<Lifetime | null>(null);
  const submitting = useRef<AbortController | null>(null);
  const current = useCallback((attempt: Lifetime) => {
    return (
      lifetime.current === attempt &&
      !attempt.controller.signal.aborted &&
      latest.current.open &&
      latest.current.session?.user.id === attempt.ownerId &&
      latest.current.session.access_token === attempt.accessToken
    );
  }, []);
  const ownerId = session?.user.id;
  const accessToken = session?.access_token;

  useEffect(() => {
    if (!open || !ownerId || !accessToken) return;
    const attempt = {
      controller: new AbortController(),
      ownerId,
      accessToken,
    };
    lifetime.current = attempt;
    setFactor(null);
    setClosed(false);
    setCode("");
    setError(null);
    setLoading(true);
    void (async () => {
      const context = await resolveLegacyAuthContext();
      if (!current(attempt)) return;
      context.assertCurrent();
      const before = await context.auth.getSession();
      if (!current(attempt)) return;
      context.assertCurrent();
      if (
        before.error ||
        before.data.session?.user.id !== attempt.ownerId ||
        before.data.session.access_token !== attempt.accessToken
      )
        throw new Error("mfa_owner_changed");
      const { data, error: factorError } = await context.auth.mfa.listFactors();
      if (!current(attempt)) return;
      context.assertCurrent();
      const after = await context.auth.getSession();
      if (!current(attempt)) return;
      context.assertCurrent();
      if (
        after.error ||
        after.data.session?.user.id !== attempt.ownerId ||
        after.data.session.access_token !== attempt.accessToken
      )
        throw new Error("mfa_owner_changed");
      const first = data?.totp?.[0] as TotpFactor | undefined;
      if (factorError || !first) {
        setError("Your authenticator could not be loaded. Try signing in again.");
        return;
      }
      setFactor(first);
    })()
      .catch(() => {
        if (current(attempt)) {
          setError("Your authenticator could not be loaded. Try signing in again.");
        }
      })
      .finally(() => {
        if (current(attempt)) setLoading(false);
      });
    return () => {
      attempt.controller.abort();
      if (lifetime.current === attempt) lifetime.current = null;
      if (submitting.current === attempt.controller) submitting.current = null;
    };
  }, [open, ownerId, accessToken, current]);

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    const attempt = lifetime.current;
    if (!attempt || !current(attempt) || submitting.current || !factor || !/^\d{6}$/.test(code))
      return;
    submitting.current = attempt.controller;
    setLoading(true);
    setError(null);
    try {
      const context = await resolveLegacyAuthContext();
      if (!current(attempt)) return;
      context.assertCurrent();
      const { data, error: verifyError } = await verifyLegacyAuthMfa(
        context,
        {
          ownerId: attempt.ownerId,
          access_token: attempt.accessToken,
          factorId: factor.id,
          code,
        },
        attempt.controller.signal,
      );
      if (!current(attempt)) return;
      context.assertCurrent();
      if (verifyError || !data || data.user.id !== attempt.ownerId) {
        setError("That code was not accepted. Check your authenticator and try again.");
        return;
      }
      latest.current.onVerified({
        ...data,
        expires_at: Math.round(Date.now() / 1000) + data.expires_in,
      });
    } catch {
      if (current(attempt))
        setError("Two-factor verification is temporarily unavailable. Please try again.");
    } finally {
      if (submitting.current === attempt.controller) {
        submitting.current = null;
        if (current(attempt)) setLoading(false);
      }
    }
  }
  function cancel() {
    const attempt = lifetime.current;
    if (!attempt || !current(attempt)) return;
    setClosed(true);
    attempt.controller.abort();
    lifetime.current = null;
    if (submitting.current === attempt.controller) submitting.current = null;
    latest.current.onCancel();
  }

  return (
    <Dialog
      open={open && !closed}
      onOpenChange={(next) => {
        if (!next) cancel();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-foreground text-background">
            <KeyRound className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center">Two-factor verification</DialogTitle>
          <DialogDescription className="text-center">
            Enter the 6-digit code from your authenticator app to finish signing in.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p
            className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive"
            role="alert"
          >
            {error}
          </p>
        )}
        <form onSubmit={verify} className="space-y-3">
          <Input
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            aria-label="Authenticator code"
            placeholder="123456"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            disabled={loading || !factor}
            className="text-center font-mono tracking-[0.35em]"
          />
          <Button
            className="w-full"
            type="submit"
            disabled={loading || !factor || code.length !== 6}
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Verify
          </Button>
          <Button className="w-full" type="button" variant="ghost" onClick={cancel}>
            Cancel sign in
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
