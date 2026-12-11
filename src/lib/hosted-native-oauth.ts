import { createClient, type Session } from "@supabase/supabase-js";
import { SUPABASE_BROWSER_CONFIG } from "@/integrations/supabase/config";
import { adoptLegacyAuthSession, resolveLegacyAuthContext } from "@/integrations/supabase/client";
import { browserKovaAuthMode } from "@/lib/kova-auth-browser";
import { nativeKovaPlatform } from "@/lib/kova-native";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";

export type NativeHostedOAuthProvider = "google" | "github";
export type NativeHostedOAuthResult = { status: "signed-in" | "cancelled" };

type OAuthBridge = {
  postMessage(
    message: Record<string, string>,
  ): Promise<{ status: "authorized"; callbackURL: string } | { status: "cancelled" }>;
};

const CALLBACK = "kovagpt-native://oauth/callback";
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;
const SAFE_OPAQUE = /^[\x21-\x7e]+$/u;
let pendingAttempt: AbortController | null = null;

function nativeReply<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    if (signal.aborted) aborted();
    else signal.addEventListener("abort", aborted, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", aborted));
  });
}

/** Older native builds must fail visibly instead of opening an unusable web redirect. */
export function usesNativeHostedOAuth(): boolean {
  return nativeKovaPlatform() === "ios" && browserKovaAuthMode() !== "kova";
}

function nativeBridge(): OAuthBridge | undefined {
  if (!usesNativeHostedOAuth()) return;
  return (
    window as Window & {
      webkit?: { messageHandlers?: { kovaHostedOAuth?: OAuthBridge } };
    }
  ).webkit?.messageHandlers?.kovaHostedOAuth;
}

function callbackURL(raw: unknown, state: string, response: boolean): URL {
  if (typeof raw !== "string" || raw.length > 8192 || !SAFE_OPAQUE.test(raw))
    throw new Error("The sign-in callback was invalid. Please try again.");
  const url = new URL(raw);
  const allowed = response
    ? new Set(["state", "code", "error", "error_code", "error_description"])
    : new Set(["state"]);
  if (
    url.protocol !== "kovagpt-native:" ||
    url.hostname !== "oauth" ||
    url.pathname !== "/callback" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.searchParams.get("state") !== state ||
    [...url.searchParams.keys()].some(
      (key) => !allowed.has(key) || url.searchParams.getAll(key).length !== 1,
    )
  )
    throw new Error("The sign-in callback did not match this request. Please try again.");
  return url;
}

function authorizeURL(raw: string, origin: string, provider: string, redirect: string): string {
  if (raw.length > 8192 || !SAFE_OPAQUE.test(raw))
    throw new Error("Sign-in could not start. Please try again.");
  const url = new URL(raw);
  const allowed = new Set(["provider", "redirect_to", "code_challenge", "code_challenge_method"]);
  if (
    url.origin !== origin ||
    url.pathname !== "/auth/v1/authorize" ||
    url.username ||
    url.password ||
    url.hash ||
    url.searchParams.get("provider") !== provider ||
    url.searchParams.get("redirect_to") !== redirect ||
    url.searchParams.get("code_challenge_method")?.toLowerCase() !== "s256" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(url.searchParams.get("code_challenge") ?? "") ||
    [...url.searchParams.keys()].some(
      (key) => !allowed.has(key) || url.searchParams.getAll(key).length !== 1,
    )
  )
    throw new Error("Sign-in could not start securely. Please try again.");
  return url.toString();
}

function validSession(session: Session | null): session is Session {
  return Boolean(
    session &&
    typeof session.access_token === "string" &&
    session.access_token.length <= 32768 &&
    SAFE_OPAQUE.test(session.access_token) &&
    typeof session.refresh_token === "string" &&
    session.refresh_token.length <= 8192 &&
    SAFE_OPAQUE.test(session.refresh_token) &&
    session.token_type === "bearer" &&
    Number.isSafeInteger(session.expires_in) &&
    session.expires_in > 0 &&
    Number.isSafeInteger(session.expires_at) &&
    session.expires_at! > Date.now() / 1000 &&
    session.user &&
    UUID.test(session.user.id),
  );
}

export async function startNativeHostedOAuth(
  provider: NativeHostedOAuthProvider,
  parentSignal: AbortSignal,
): Promise<NativeHostedOAuthResult> {
  const bridge = nativeBridge();
  if (!bridge) throw new Error("Update the KovaGPT iOS app to continue with this sign-in.");
  if (provider !== "google" && provider !== "github")
    throw new Error("Unsupported sign-in provider.");
  parentSignal.throwIfAborted();
  if (pendingAttempt) throw new Error("Another sign-in is still open. Finish or cancel it first.");

  const lifetime = new AbortController();
  pendingAttempt = lifetime;
  const signal = AbortSignal.any([parentSignal, lifetime.signal, AbortSignal.timeout(180_000)]);
  const id = crypto.randomUUID();
  let unsubscribe: (() => void) | undefined;
  let isolated: ReturnType<typeof createClient> | null = null;
  let issuedAccessToken: string | null = null;
  let revokeURL: string | null = null;
  let adopted = false;
  let adopting: Session | null = null;
  const cancel = () => void bridge.postMessage({ action: "cancel", id }).catch(() => undefined);
  const leave = () => lifetime.abort();
  signal.addEventListener("abort", cancel, { once: true });
  window.addEventListener("pagehide", leave);

  try {
    const { url: configuredURL, publishableKey } = SUPABASE_BROWSER_CONFIG;
    const authority = new URL(configuredURL);
    if (
      authority.protocol !== "https:" ||
      authority.username ||
      authority.password ||
      authority.search ||
      authority.hash ||
      authority.pathname !== "/" ||
      !publishableKey
    )
      throw new Error("Sign-in is not configured for this app.");
    revokeURL = `${authority.origin}/auth/v1/logout?scope=local`;
    const context = await resolveLegacyAuthContext();
    signal.throwIfAborted();
    context.assertCurrent();
    const subscription = context.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" && !session) return;
      if (
        event === "SIGNED_IN" &&
        adopting &&
        session?.user.id === adopting.user.id &&
        session.access_token === adopting.access_token &&
        session.refresh_token === adopting.refresh_token
      ) {
        // The SDK emits this only after the guarded storage write committed.
        // A subsequent close must not revoke an already accepted login.
        adopted = true;
        return;
      }
      lifetime.abort();
    });
    unsubscribe = () => subscription.data.subscription.unsubscribe();
    const assertSignedOut = async () => {
      signal.throwIfAborted();
      context.assertCurrent();
      const { data, error } = await context.auth.getSession();
      signal.throwIfAborted();
      context.assertCurrent();
      if (error || data.session)
        throw new Error("Sign out before continuing with another account.");
    };
    await assertSignedOut();

    // This client keeps its verifier and unaccepted session only in memory. It
    // has no shared storage or auth listener that can announce a sign-in.
    isolated = createClient(authority.origin, publishableKey, {
      auth: {
        flowType: "pkce",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: `kova-native-oauth-${id}`,
      },
      global: {
        fetch: async (input, init) => {
          signal.throwIfAborted();
          context.assertCurrent();
          const target = new URL(input instanceof Request ? input.url : String(input));
          if (target.origin !== authority.origin || !target.pathname.startsWith("/auth/v1/"))
            throw new Error("Unexpected sign-in endpoint.");
          const requestSignal = AbortSignal.any([
            signal,
            AbortSignal.timeout(30_000),
            ...(init?.signal ? [init.signal] : []),
          ]);
          const response = await fetch(input, {
            ...init,
            redirect: "error",
            credentials: "omit",
            cache: "no-store",
            signal: requestSignal,
          });
          const bytes = await readResponseBytesBounded(response, 128 * 1024, {
            signal: requestSignal,
          });
          signal.throwIfAborted();
          context.assertCurrent();
          return new Response(new Uint8Array(bytes), {
            status: response.status,
            headers: response.headers,
          });
        },
      },
    });
    const initialization = await isolated.auth.initialize();
    signal.throwIfAborted();
    context.assertCurrent();
    if (initialization.error) throw new Error("Sign-in could not start. Please try again.");
    const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const redirect = `${CALLBACK}?state=${state}`;
    const started = await isolated.auth.signInWithOAuth({
      provider,
      options: { redirectTo: redirect, skipBrowserRedirect: true },
    });
    signal.throwIfAborted();
    context.assertCurrent();
    if (
      started.error ||
      started.data.provider !== provider ||
      typeof started.data.url !== "string" ||
      typeof started.data.flowId !== "string" ||
      !/^[A-Za-z0-9_-]{8,64}$/u.test(started.data.flowId)
    )
      throw new Error("Sign-in could not start. Please try again.");
    callbackURL(redirect, state, false);
    const url = authorizeURL(started.data.url, authority.origin, provider, redirect);
    await assertSignedOut();
    const result = await nativeReply(
      bridge.postMessage({ action: "start", id, provider, url, callbackURL: redirect }),
      signal,
    );
    signal.throwIfAborted();
    context.assertCurrent();
    if (result?.status === "cancelled") return { status: "cancelled" };
    if (result?.status !== "authorized")
      throw new Error("Sign-in did not finish. Please try again.");
    const callback = callbackURL(result.callbackURL, state, true);
    const code = callback.searchParams.get("code");
    const error = callback.searchParams.get("error");
    if (!code) {
      if (error === "access_denied") return { status: "cancelled" };
      throw new Error("The provider could not complete sign-in. Please try again.");
    }
    if (
      code.length > 4096 ||
      !SAFE_OPAQUE.test(code) ||
      error ||
      callback.searchParams.has("error_code") ||
      callback.searchParams.has("error_description")
    )
      throw new Error("The sign-in response was invalid. Please try again.");
    await assertSignedOut();
    const exchanged = await isolated.auth.exchangeCodeForSession(code, {
      flowId: started.data.flowId,
    });
    const accessToken = exchanged.data.session?.access_token;
    if (
      typeof accessToken === "string" &&
      accessToken.length <= 32768 &&
      SAFE_OPAQUE.test(accessToken)
    )
      issuedAccessToken = accessToken;
    const issuedSession = validSession(exchanged.data.session) ? exchanged.data.session : null;
    signal.throwIfAborted();
    context.assertCurrent();
    if (exchanged.error || !issuedSession)
      throw new Error("Sign-in did not finish. Please try again.");
    const [{ data: userData, error: userError }, { data: claimsData, error: claimsError }] =
      await Promise.all([
        isolated.auth.getUser(issuedSession.access_token),
        isolated.auth.getClaims(issuedSession.access_token),
      ]);
    signal.throwIfAborted();
    context.assertCurrent();
    const user = userData?.user;
    const claims = claimsData?.claims;
    if (
      userError ||
      claimsError ||
      !user ||
      !claims ||
      user.id !== issuedSession.user.id ||
      claims.sub !== user.id ||
      claims.iss !== `${authority.origin}/auth/v1` ||
      claims.role !== "authenticated" ||
      claims.aud !== "authenticated" ||
      Object.hasOwn(claims, "kova_auth") ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp !== issuedSession.expires_at ||
      !Number.isSafeInteger(claims.iat) ||
      claims.exp <= claims.iat ||
      claims.iat > Date.now() / 1000 + 60 ||
      !UUID.test(String(claims.session_id ?? "")) ||
      !["aal1", "aal2"].includes(String(claims.aal)) ||
      user.deleted_at ||
      (user.banned_until && Date.parse(user.banned_until) > Date.now()) ||
      !user.identities?.some(
        (identity) => identity.provider === provider && identity.user_id === user.id,
      )
    )
      throw new Error("This account could not be verified. Please try again.");
    await assertSignedOut();
    adopting = issuedSession;
    const acceptance = await adoptLegacyAuthSession(
      context,
      {
        ownerId: user.id,
        access_token: issuedSession.access_token,
        refresh_token: issuedSession.refresh_token,
      },
      signal,
    );
    signal.throwIfAborted();
    context.assertCurrent();
    if (
      acceptance.error ||
      acceptance.data.session?.user.id !== user.id ||
      acceptance.data.session.access_token !== issuedSession.access_token
    )
      throw new Error("Sign-in did not finish. Please try again.");
    adopted = true;
    // The shared hosted provider validates AAL and shows its existing MFA
    // challenge before authenticated application data becomes available.
    return { status: "signed-in" };
  } finally {
    unsubscribe?.();
    signal.removeEventListener("abort", cancel);
    window.removeEventListener("pagehide", leave);
    lifetime.abort();
    if (isolated) await isolated.auth.dispose().catch(() => undefined);
    if (pendingAttempt === lifetime) pendingAttempt = null;
    if (issuedAccessToken && revokeURL && !adopted) {
      // A failed or abandoned attempt may only revoke its own issued session.
      // This independent bounded cleanup cannot remove a later browser login.
      void fetch(revokeURL, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: {
          apikey: SUPABASE_BROWSER_CONFIG.publishableKey,
          Authorization: `Bearer ${issuedAccessToken}`,
        },
        signal: AbortSignal.timeout(5000),
      })
        .then((response) => response.body?.cancel())
        .catch(() => undefined);
    }
  }
}
