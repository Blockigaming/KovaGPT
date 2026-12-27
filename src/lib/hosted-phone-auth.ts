import { createClient } from "@supabase/supabase-js";
import { adoptLegacyAuthSession, resolveLegacyAuthContext } from "@/integrations/supabase/client";
import { SUPABASE_BROWSER_CONFIG } from "@/integrations/supabase/config";
import { browserKovaAuthMode } from "@/lib/kova-auth-browser";
import { hostedCaptchaConfigured } from "@/lib/hosted-auth-captcha";

/** Login is available only in the hosted authority after explicit deployment qualification. */
export function hostedPhoneEnabled(provider: { resolved: boolean; phone?: boolean }) {
  return (
    browserKovaAuthMode() === "supabase" &&
    import.meta.env.VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED === "true" &&
    hostedCaptchaConfigured() &&
    provider.resolved &&
    provider.phone === true
  );
}

/** Permit enrollment rehearsal independently of the public sign-in option. */
export function hostedPhoneAssociationEnabled(provider: { resolved: boolean; phone?: boolean }) {
  return (
    hostedPhoneEnabled(provider) ||
    (import.meta.env.VITE_KOVA_STAGING_PHONE_ASSOCIATION === "true" &&
      browserKovaAuthMode() === "supabase" &&
      hostedCaptchaConfigured() &&
      provider.resolved &&
      provider.phone === true)
  );
}

export function normalizeHostedPhone(value: string) {
  const normalized = value.trim().replace(/[\s().-]/gu, "");
  return /^\+[1-9]\d{7,14}$/u.test(normalized) ? normalized : "";
}

async function ephemeralHostedAuth(signal: AbortSignal) {
  // The isolated SDK client never writes the live storage until a verified
  // provider session is explicitly adopted into the original authority.
  const context = await resolveLegacyAuthContext();
  context.assertCurrent();
  signal.throwIfAborted();
  const { url, publishableKey } = SUPABASE_BROWSER_CONFIG;
  if (!url || !publishableKey || browserKovaAuthMode() !== "supabase")
    throw new Error("phone_unavailable");
  const client = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "kova-ephemeral-phone-auth",
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
        }),
    },
  });
  return { context, auth: client.auth };
}

export async function requestHostedPhoneCode(
  phone: string,
  signal: AbortSignal,
  captchaToken?: string,
) {
  if (normalizeHostedPhone(phone) !== phone) throw new Error("invalid_phone");
  if (!hostedCaptchaConfigured() || !captchaToken) throw new Error("captcha_required");
  const { context, auth } = await ephemeralHostedAuth(signal);
  const { error } = await auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: false, channel: "sms", captchaToken },
  });
  context.assertCurrent();
  signal.throwIfAborted();
  if (error) throw new Error("phone_request_failed");
}

export async function verifyHostedPhoneCode(phone: string, token: string, signal: AbortSignal) {
  if (normalizeHostedPhone(phone) !== phone || !/^\d{6,10}$/u.test(token))
    throw new Error("invalid_code");
  const { context, auth } = await ephemeralHostedAuth(signal);
  const { data, error } = await auth.verifyOtp({ phone, token, type: "sms" });
  context.assertCurrent();
  signal.throwIfAborted();
  if (error || !data.session || !data.user?.email || !data.user.email_confirmed_at)
    throw new Error("phone_verification_failed");
  const adopted = await adoptLegacyAuthSession(
    context,
    {
      ownerId: data.user.id,
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    },
    signal,
  );
  if (adopted.error || !adopted.data.session) throw new Error("phone_verification_failed");
}

type PhoneAssociation = { ownerId: string; accessToken: string; phone: string };

async function associationContext(signal: AbortSignal, expected?: PhoneAssociation) {
  const { context, auth } = await ephemeralHostedAuth(signal);
  const { data, error } = await context.auth.getSession();
  const session = data.session;
  context.assertCurrent();
  signal.throwIfAborted();
  if (
    error ||
    !session ||
    !session.expires_at ||
    session.expires_at <= Date.now() / 1000 + 120 ||
    (expected &&
      (session.user.id !== expected.ownerId || session.access_token !== expected.accessToken))
  )
    throw new Error("fresh_sign_in_required");
  const { data: userData, error: userError } = await context.auth.getUser(session.access_token);
  const { data: verified, error: claimsError } = await context.auth.getClaims(session.access_token);
  const claims = verified?.claims;
  const user = userData.user;
  const now = Date.now() / 1000;
  // A freshly verified sign-in (not merely a refreshed access token) is needed
  // to attach a new primary sign-in method. Existing MFA must have been met.
  const fresh =
    Array.isArray(claims?.amr) &&
    claims.amr.some(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        "timestamp" in entry &&
        typeof entry.timestamp === "number" &&
        entry.timestamp <= now &&
        entry.timestamp >= now - 600,
    );
  if (
    userError ||
    claimsError ||
    !user?.email ||
    !user.email_confirmed_at ||
    user.id !== session.user.id ||
    !fresh ||
    (user.factors?.some((factor) => factor.status === "verified") && claims?.aal !== "aal2")
  )
    throw new Error("fresh_sign_in_required");
  const current = await context.auth.getSession();
  context.assertCurrent();
  signal.throwIfAborted();
  if (current.error || current.data.session?.access_token !== session.access_token)
    throw new Error("account_changed");
  const seeded = await auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (seeded.error || seeded.data.session?.user.id !== user.id) throw new Error("account_changed");
  return { context, auth, session, user };
}

export async function beginHostedPhoneAssociation(
  phone: string,
  signal: AbortSignal,
): Promise<PhoneAssociation> {
  if (normalizeHostedPhone(phone) !== phone) throw new Error("invalid_phone");
  const { context, auth, session, user } = await associationContext(signal);
  context.assertCurrent();
  signal.throwIfAborted();
  const { error } = await auth.updateUser({ phone });
  context.assertCurrent();
  signal.throwIfAborted();
  if (error) throw new Error("phone_association_failed");
  return { ownerId: user.id, accessToken: session.access_token, phone };
}

export async function finishHostedPhoneAssociation(
  association: PhoneAssociation,
  token: string,
  signal: AbortSignal,
) {
  if (!/^\d{6,10}$/u.test(token)) throw new Error("invalid_code");
  const { context, auth, user } = await associationContext(signal, association);
  const { data, error } = await auth.verifyOtp({
    phone: association.phone,
    token,
    type: "phone_change",
  });
  context.assertCurrent();
  signal.throwIfAborted();
  if (
    error ||
    data.user?.id !== user.id ||
    normalizeHostedPhone("+" + (data.user.phone ?? "").replace(/^\+/u, "")) !== association.phone ||
    !data.user.phone_confirmed_at
  )
    throw new Error("phone_association_failed");
  const current = await context.auth.getSession();
  context.assertCurrent();
  signal.throwIfAborted();
  if (current.error || current.data.session?.access_token !== association.accessToken)
    throw new Error("account_changed");
}
