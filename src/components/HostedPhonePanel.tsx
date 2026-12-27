import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthProviders } from "@/hooks/useAuthProviders";
import {
  beginHostedPhoneAssociation,
  finishHostedPhoneAssociation,
  hostedPhoneAssociationEnabled,
  hostedPhoneEnabled,
  normalizeHostedPhone,
} from "@/lib/hosted-phone-auth";

export function HostedPhonePanel() {
  const providers = useAuthProviders(true);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [association, setAssociation] = useState<Awaited<
    ReturnType<typeof beginHostedPhoneAssociation>
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  if (!hostedPhoneAssociationEnabled(providers)) return null;
  const signInAvailable = hostedPhoneEnabled(providers);

  async function submit() {
    if (pending.current) return;
    const number = normalizeHostedPhone(phone);
    if (!association && !number) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("");
    setSuccess(false);
    try {
      if (association) {
        await finishHostedPhoneAssociation(association, code, controller.signal);
        controller.signal.throwIfAborted();
        setAssociation(null);
        setPhone("");
        setCode("");
        setSuccess(true);
      } else {
        const next = await beginHostedPhoneAssociation(number, controller.signal);
        controller.signal.throwIfAborted();
        setAssociation(next);
        setCode("");
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          error instanceof Error && error.message === "phone_already_linked"
            ? "That phone number is already verified on this account."
            : "Could not link the number. Sign in again, check the code or try another method.",
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card/60 p-5 space-y-3">
      <h3 className="text-sm font-semibold">
        {signInAvailable ? "Phone sign-in" : "Verify phone number"}
      </h3>
      <p className="text-xs text-muted-foreground">
        Link or change the phone number on this account. A recent sign-in and SMS verification are
        required.
      </p>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {association ? (
          <>
            <p className="text-sm text-muted-foreground break-words">
              We requested a verification code for {association.phone}.
            </p>
            <label htmlFor="kova-link-phone-code" className="block text-sm">
              SMS verification code
            </label>
            <Input
              id="kova-link-phone-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/gu, "").slice(0, 10))}
              disabled={busy}
            />
          </>
        ) : (
          <>
            <label htmlFor="kova-link-phone-number" className="block text-sm">
              Phone number
            </label>
            <Input
              id="kova-link-phone-number"
              type="tel"
              autoComplete="tel"
              value={phone}
              maxLength={30}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+1 555 010 1234"
              disabled={busy}
            />
          </>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={
              busy || (association ? !/^\d{6,10}$/u.test(code) : !normalizeHostedPhone(phone))
            }
          >
            {busy ? "Please wait…" : association ? "Verify number" : "Send verification code"}
          </Button>
          {association && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setAssociation(null);
                setCode("");
                setMessage("");
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </form>
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      {success && (
        <p role="status" className="text-sm">
          Phone number verified.{signInAvailable && " You can now sign in with it."}
        </p>
      )}
    </section>
  );
}
