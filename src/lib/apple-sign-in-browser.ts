import { browserKovaAuthMode } from "./kova-auth-browser";
import { adoptLegacyAuthSession, resolveLegacyAuthContext } from "@/integrations/supabase/client";

type AppleCredential = {
  status: "authorized";
  identityToken: string;
  authorizationCode: string;
  displayName?: string;
};
type AppleBridge = {
  postMessage(message: Record<string, string>): Promise<AppleCredential | { status: "cancelled" }>;
};

export function nativeAppleSignInBridge(): AppleBridge | undefined {
  if (typeof window === "undefined" || browserKovaAuthMode() === "kova") return;
  return (window as Window & { webkit?: { messageHandlers?: { kovaAppleSignIn?: AppleBridge } } })
    .webkit?.messageHandlers?.kovaAppleSignIn;
}

async function appleJson(path: string, body: Record<string, unknown>, signal: AbortSignal) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      response.status === 409
        ? "This sign-in could not be completed. Use your existing sign-in method or try again."
        : response.status === 429
          ? "Too many sign-in attempts. Wait a few minutes and try again."
          : "Apple sign-in could not be completed. Please try again.",
    );
  }
  return payload;
}

export async function startNativeAppleSignIn(
  parentSignal: AbortSignal,
): Promise<{ status: "cancelled" } | { status: "signed-in" } | { status: "mfa" }> {
  const bridge = nativeAppleSignInBridge();
  if (!bridge) throw new Error("Apple sign-in is available in the KovaGPT iOS app.");
  parentSignal.throwIfAborted();
  const context = await resolveLegacyAuthContext();
  const lifetime = new AbortController();
  const signal = AbortSignal.any([parentSignal, lifetime.signal]);
  let adoptingUserId: string | null = null;
  const { data: listener } = context.auth.onAuthStateChange((event, session) => {
    // A native sheet may outlive a logout or another completed sign-in. Never
    // let its late credentials replace the account selected in the meantime.
    if (event === "INITIAL_SESSION" && !session) return;
    if (event === "SIGNED_IN" && session?.user.id === adoptingUserId) return;
    lifetime.abort();
  });
  const assertSignedOut = async () => {
    signal.throwIfAborted();
    context.assertCurrent();
    const { data, error } = await context.auth.getSession();
    signal.throwIfAborted();
    context.assertCurrent();
    if (error || data.session) throw new Error("Sign out before continuing with Apple.");
  };
  const id = crypto.randomUUID();
  const cancel = () => void bridge.postMessage({ action: "cancel", id }).catch(() => undefined);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await assertSignedOut();
    const options = await appleJson("/api/auth/apple/options", {}, signal);
    signal.throwIfAborted();
    if (
      typeof options.challenge !== "string" ||
      !/^[A-Za-z0-9_-]{43,128}$/u.test(options.challenge) ||
      typeof options.nonce !== "string" ||
      !/^[A-Za-z0-9_-]{43,128}$/u.test(options.nonce)
    ) {
      throw new Error("Apple sign-in could not start. Please try again.");
    }
    const credential = await bridge.postMessage({
      action: "start",
      id,
      challenge: options.challenge,
      nonce: options.nonce,
    });
    signal.throwIfAborted();
    if (credential?.status === "cancelled") return { status: "cancelled" };
    if (
      credential?.status !== "authorized" ||
      typeof credential.identityToken !== "string" ||
      !credential.identityToken ||
      credential.identityToken.length > 16_384 ||
      typeof credential.authorizationCode !== "string" ||
      !credential.authorizationCode ||
      credential.authorizationCode.length > 4096
    ) {
      throw new Error("Apple did not return a valid sign-in. Please try again.");
    }
    await assertSignedOut();
    const result = await appleJson(
      "/api/auth/apple/verify",
      {
        challenge: options.challenge,
        identityToken: credential.identityToken,
        authorizationCode: credential.authorizationCode,
        ...(typeof credential.displayName === "string"
          ? { displayName: credential.displayName.slice(0, 120) }
          : {}),
      },
      signal,
    );
    const session = result.session as Record<string, unknown> | undefined;
    const user = session?.user as Record<string, unknown> | undefined;
    if (
      result.authProvider !== "supabase" ||
      typeof result.mfaRequired !== "boolean" ||
      !session ||
      Array.isArray(session) ||
      typeof session.access_token !== "string" ||
      !session.access_token ||
      session.access_token.length > 32_768 ||
      typeof session.refresh_token !== "string" ||
      !session.refresh_token ||
      session.refresh_token.length > 8192 ||
      session.token_type !== "bearer" ||
      typeof session.expires_in !== "number" ||
      !Number.isSafeInteger(session.expires_in) ||
      session.expires_in <= 0 ||
      typeof session.expires_at !== "number" ||
      !Number.isSafeInteger(session.expires_at) ||
      session.expires_at <= Date.now() / 1000 ||
      !user ||
      typeof user.id !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(user.id)
    ) {
      throw new Error("Apple sign-in did not finish. Please try again.");
    }
    await assertSignedOut();
    adoptingUserId = user.id;
    const adopted = await adoptLegacyAuthSession(
      context,
      {
        ownerId: user.id,
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      },
      signal,
    );
    signal.throwIfAborted();
    context.assertCurrent();
    if (adopted.error || adopted.data.session?.user.id !== adoptingUserId)
      throw new Error("Apple sign-in did not finish. Please try again.");
    // The existing hosted provider independently validates the user and AAL.
    // Its MFA dialog blocks account data until the second factor succeeds.
    return { status: result.mfaRequired ? "mfa" : "signed-in" };
  } finally {
    listener.subscription.unsubscribe();
    signal.removeEventListener("abort", cancel);
  }
}
