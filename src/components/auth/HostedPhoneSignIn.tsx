import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  normalizeHostedPhone,
  requestHostedPhoneCode,
  verifyHostedPhoneCode,
} from "@/lib/hosted-phone-auth";
import { getSafePostAuthRedirect } from "@/lib/oauth-session";
import { useHostedAuthCaptcha } from "@/components/auth/useHostedAuthCaptcha";

export function HostedPhoneSignIn({ onBack }: { onBack: () => void }) {
  const [phone, setPhone] = useState("");
  const [destination, setDestination] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const captcha = useHostedAuthCaptcha();
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function requestCode() {
    const number = destination || normalizeHostedPhone(phone);
    if (!number || cooldown || pending.current) return;
    setError("");
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const token = await captcha.request(controller.signal);
      await requestHostedPhoneCode(number, controller.signal, token);
      if (controller.signal.aborted) return;
      setDestination(number);
      setCode("");
      setCooldown(60);
    } catch {
      if (!controller.signal.aborted)
        setError("A text could not be requested. Check the number or use another sign-in method.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }

  async function verifyCode() {
    if (!destination || !/^\d{6,10}$/u.test(code) || pending.current) return;
    setError("");
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      await verifyHostedPhoneCode(destination, code, controller.signal);
      controller.signal.throwIfAborted();
      setCode("");
      window.location.replace(getSafePostAuthRedirect());
    } catch {
      if (!controller.signal.aborted)
        setError("That code could not be verified. Check the text or use another sign-in method.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <div className="space-y-3">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void (destination ? verifyCode() : requestCode());
        }}
      >
        {destination ? (
          <>
            <p className="text-sm text-muted-foreground break-words">
              We requested a sign-in code for {destination}.
            </p>
            <label htmlFor="kova-phone-code" className="block text-sm">
              SMS verification code
            </label>
            <Input
              id="kova-phone-code"
              autoComplete="one-time-code"
              inputMode="numeric"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/gu, "").slice(0, 10))}
              disabled={busy}
              className="h-12 rounded-full text-center text-base"
            />
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Use the verified phone number linked to your existing account, including its country
              code.
            </p>
            <label htmlFor="kova-phone-number" className="block text-sm">
              Phone number
            </label>
            <Input
              id="kova-phone-number"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              maxLength={30}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              disabled={busy}
              placeholder="+1 555 010 1234"
              className="h-12 rounded-full text-base"
            />
          </>
        )}
        {captcha.challenge}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          className="h-12 w-full rounded-full"
          disabled={
            busy ||
            (destination ? !/^\d{6,10}$/u.test(code) : !normalizeHostedPhone(phone) || cooldown > 0)
          }
        >
          {busy ? "Please wait…" : destination ? "Verify and sign in" : "Text me a code"}
        </Button>
      </form>
      {destination ? (
        <>
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full rounded-full"
            disabled={busy || cooldown > 0}
            onClick={() => void requestCode()}
          >
            {cooldown ? `Resend in ${cooldown}s` : "Resend SMS"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full"
            disabled={busy}
            onClick={() => {
              setDestination("");
              setCode("");
              setError("");
            }}
          >
            Use a different number
          </Button>
        </>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        className="h-11 w-full"
        disabled={busy}
        onClick={onBack}
      >
        Other sign-in methods
      </Button>
    </div>
  );
}
