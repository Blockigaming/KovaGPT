// Browser Supabase client. Sessions are kept in the browser's own localStorage;
// there is no editor/preview session brokerage of any kind.
import { AuthRetryableFetchError, createClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { SUPABASE_BROWSER_CONFIG } from "./config";
import {
  browserKovaAuthMode,
  getCachedKovaSession,
  getKovaCompatibilityToken,
  isKovaSessionActive,
  setKovaSessionActive,
  kovaAuthGeneration,
  resolveKovaSessionAuthority,
  kovaPublicAuthJson,
  announceKovaAuthChange,
  isLegacySessionValidationAllowed,
} from "@/lib/kova-auth-browser";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { createKovaDataFetch } from "@/lib/kova-auth-data-fetch";

type LegacySessionAdoption = {
  ownerId: string;
  access_token: string;
  refresh_token: string;
};

type LegacySessionWrite = {
  ownerId: string;
  baselineAccessToken: string | null;
  tokens?: Pick<LegacySessionAdoption, "access_token" | "refresh_token">;
};

function guardedLegacySessionStorage(storage: Storage, sessionKey: string, authUrl: URL) {
  let revision = 0;
  type Write = LegacySessionWrite & {
    baseline: string | null;
    revision: number;
    assertCurrent: () => void;
    signal: AbortSignal;
    failure?: unknown;
  };
  const pending = new Map<string, Write>();
  let removal: { revision: number; replaced: boolean } | null = null;
  const read = (value: string | null): Partial<Session> | null => {
    try {
      return value ? (JSON.parse(value) as Partial<Session>) : null;
    } catch {
      return null;
    }
  };

  return {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      const token = headers.get("authorization")?.replace(/^Bearer /iu, "");
      const guardedRequest =
        url.startsWith(authUrl.href) &&
        (path === `${authUrl.pathname}user` ||
          (path.startsWith(`${authUrl.pathname}factors/`) &&
            /\/(?:challenge|verify)$/u.test(path)));
      const operation = guardedRequest
        ? [...pending.values()].find(
            (value) =>
              token &&
              (token === value.tokens?.access_token || token === value.baselineAccessToken),
          )
        : undefined;
      if (!operation) return fetch(input, init);
      operation.assertCurrent();
      const response = await fetch(input, {
        ...init,
        signal: AbortSignal.any([
          operation.signal,
          ...(init?.signal ? [init.signal] : []),
          AbortSignal.timeout(30_000),
        ]),
      });
      operation.assertCurrent();
      if (!response.ok && path === `${authUrl.pathname}user`) {
        // The SDK treats session_not_found from a user lookup as permission to
        // clear its current storage. An external credential's failed lookup
        // must not sign out a different account that arrived while it waited.
        void response.body?.cancel().catch(() => undefined);
        throw new AuthRetryableFetchError(
          "The pending sign-in could not be verified.",
          response.status,
        );
      }
      return response;
    },
    storage: {
      // A scoped cancellation already removed its exact session. Its following
      // SDK signOut must not discover and revoke a newly arriving account.
      getItem: (key: string) => (key === sessionKey && removal ? null : storage.getItem(key)),
      removeItem: (key: string) => {
        if (
          key === sessionKey &&
          removal &&
          (revision !== removal.revision || storage.getItem(sessionKey) !== null)
        ) {
          removal.replaced = true;
          throw new AuthRetryableFetchError("The current sign-in must be preserved.", 0);
        }
        storage.removeItem(key);
        if (key === sessionKey) revision++;
      },
      setItem: (key: string, value: string) => {
        if (key === sessionKey) {
          const candidate = read(value);
          for (const operation of pending.values()) {
            if (
              candidate &&
              (candidate.user?.id === operation.ownerId ||
                (operation.tokens &&
                  (candidate.access_token === operation.tokens.access_token ||
                    candidate.refresh_token === operation.tokens.refresh_token)))
            ) {
              try {
                // setSession() performs a user lookup before persisting. Fence
                // the actual synchronous write, before its SIGNED_IN event.
                operation.assertCurrent();
                if (
                  candidate.user?.id !== operation.ownerId ||
                  (operation.tokens &&
                    (candidate.access_token !== operation.tokens.access_token ||
                      candidate.refresh_token !== operation.tokens.refresh_token)) ||
                  revision !== operation.revision ||
                  storage.getItem(sessionKey) !== operation.baseline
                ) {
                  throw new Error("Your sign-in changed. Please try again.");
                }
              } catch (error) {
                operation.failure = error;
                // This SDK category preserves existing storage and resolves its
                // refresh waiters. The helper rethrows the original fence error.
                throw new AuthRetryableFetchError(
                  "The sign-in context changed before it was saved.",
                  0,
                );
              }
            }
          }
        }
        storage.setItem(key, value);
        if (key === sessionKey) revision++;
      },
    },
    begin(candidate: LegacySessionWrite, assertCurrent: () => void, signal: AbortSignal) {
      assertCurrent();
      if (pending.has(candidate.ownerId))
        throw new Error("Another sign-in is still finishing. Please try again.");
      const baseline = storage.getItem(sessionKey);
      if (candidate.baselineAccessToken === null) {
        if (baseline !== null) throw new Error("Sign out before continuing with Apple.");
      } else {
        const previous = read(baseline);
        if (
          previous?.user?.id !== candidate.ownerId ||
          previous?.access_token !== candidate.baselineAccessToken
        ) {
          throw new Error("Your sign-in changed. Please try again.");
        }
      }
      const operation: Write = { ...candidate, baseline, revision, assertCurrent, signal };
      pending.set(candidate.ownerId, operation);
      return {
        finish() {
          if (pending.get(candidate.ownerId) === operation) pending.delete(candidate.ownerId);
        },
        assertCurrent() {
          assertCurrent();
          if (operation.failure) throw operation.failure;
        },
      };
    },
    removePending(candidate: Pick<LegacySessionAdoption, "ownerId" | "access_token">) {
      const previous = read(storage.getItem(sessionKey));
      if (
        previous?.user?.id !== candidate.ownerId ||
        previous?.access_token !== candidate.access_token
      )
        return null;
      storage.removeItem(sessionKey);
      revision++;
      const operation = { revision, replaced: false };
      removal = operation;
      return {
        get replaced() {
          return operation.replaced;
        },
        finish() {
          if (removal === operation) removal = null;
        },
      };
    },
    ignoreSignOutEvent() {
      return Boolean(removal && storage.getItem(sessionKey) !== null);
    },
  };
}

let legacySessionStorage: ReturnType<typeof guardedLegacySessionStorage> | undefined;

export function getSupabaseClientConfigStatus() {
  const { url, publishableKey } = SUPABASE_BROWSER_CONFIG;
  return {
    configured: Boolean(url && publishableKey),
    missing: [
      !url ? "VITE_SUPABASE_URL" : null,
      !publishableKey ? "VITE_SUPABASE_PUBLISHABLE_KEY" : null,
    ].filter(Boolean) as string[],
  };
}

function createSupabaseClient(kind: "legacy" | "kova") {
  const { url, publishableKey } = SUPABASE_BROWSER_CONFIG;

  if (!url || !publishableKey) {
    const missing = [
      !url ? "VITE_SUPABASE_URL" : null,
      !publishableKey ? "VITE_SUPABASE_PUBLISHABLE_KEY" : null,
    ].filter(Boolean);
    const message = `Supabase browser auth is unavailable because deployment configuration is missing: ${missing.join(", ")}.`;
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }

  if (kind === "kova") {
    // Supabase remains the data plane during this migration. A short-lived
    // Kova-signed JWT supplies the stable UUID to RLS, while the authoritative
    // browser credential stays in the HttpOnly Kova session cookie.
    return createClient<Database>(url, publishableKey, {
      accessToken: getKovaCompatibilityToken,
      global: { fetch: createKovaDataFetch(url) },
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  // Preserve Supabase's default key so existing hosted sessions are unchanged.
  const storageKey = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  legacySessionStorage =
    typeof window === "undefined"
      ? undefined
      : guardedLegacySessionStorage(
          window.localStorage,
          storageKey,
          new URL("auth/v1/", url.endsWith("/") ? url : `${url}/`),
        );
  return createClient<Database>(url, publishableKey, {
    global: { fetch: legacySessionStorage?.fetch },
    auth: {
      // Undefined on the server: supabase-js then keeps the session in memory,
      // which is what SSR needs.
      storage: legacySessionStorage?.storage,
      storageKey,
      persistSession: true,
      autoRefreshToken: true,
      // The callback handler owns the single exchange after authority selection.
      // Do not let SDK initialization race it or consume a returning URL early.
      detectSessionInUrl: false,
      // Required by supabase-js for the experimental WebAuthn passkey API.
      // The UI still verifies /auth/v1/settings before advertising support.
      experimental: { passkey: true },
    },
  });
}

let _legacySupabase: ReturnType<typeof createSupabaseClient> | undefined;
let _kovaSupabase: ReturnType<typeof createSupabaseClient> | undefined;

export async function resolveLegacyAuthContext() {
  const mode = browserKovaAuthMode();
  if (mode === "kova") throw new Error("hosted_auth_unavailable");
  if (mode === "dual") {
    const principal = await resolveKovaSessionAuthority();
    if (principal || !isLegacySessionValidationAllowed())
      throw new Error("hosted_auth_unavailable");
  }
  const generation = kovaAuthGeneration();
  const assertCurrent = () => {
    if (
      browserKovaAuthMode() !== mode ||
      !isLegacySessionValidationAllowed() ||
      kovaAuthGeneration() !== generation
    ) {
      throw new Error("auth_authority_changed");
    }
  };
  assertCurrent();
  if (!_legacySupabase) _legacySupabase = createSupabaseClient("legacy");
  return { auth: _legacySupabase.auth, assertCurrent };
}

async function beginLegacySessionWrite(
  context: Awaited<ReturnType<typeof resolveLegacyAuthContext>>,
  candidate: LegacySessionWrite,
  signal: AbortSignal,
) {
  const assertCurrent = () => {
    signal.throwIfAborted();
    context.assertCurrent();
    if (context.auth !== _legacySupabase?.auth || !legacySessionStorage)
      throw new Error("Your sign-in changed. Please try again.");
  };
  assertCurrent();
  const { data, error } = await context.auth.getSession();
  assertCurrent();
  if (
    error ||
    (candidate.baselineAccessToken === null
      ? data.session !== null
      : data.session?.user.id !== candidate.ownerId ||
        data.session?.access_token !== candidate.baselineAccessToken)
  ) {
    throw new Error("Your sign-in changed. Please try again.");
  }
  return legacySessionStorage!.begin(candidate, assertCurrent, signal);
}

/** Adopt a native provider result only while its signed-out context is current. */
export async function adoptLegacyAuthSession(
  context: Awaited<ReturnType<typeof resolveLegacyAuthContext>>,
  candidate: LegacySessionAdoption,
  signal: AbortSignal,
) {
  const { finish, assertCurrent } = await beginLegacySessionWrite(
    context,
    { ownerId: candidate.ownerId, baselineAccessToken: null, tokens: candidate },
    signal,
  );
  try {
    const result = await context.auth.setSession({
      access_token: candidate.access_token,
      refresh_token: candidate.refresh_token,
    });
    assertCurrent();
    return result;
  } finally {
    finish();
  }
}

/** A delayed MFA response cannot replace the account selected while it waited. */
export async function verifyLegacyAuthMfa(
  context: Awaited<ReturnType<typeof resolveLegacyAuthContext>>,
  candidate: {
    ownerId: string;
    access_token: string;
    factorId: string;
    code: string;
  },
  signal: AbortSignal,
) {
  const { finish, assertCurrent } = await beginLegacySessionWrite(
    context,
    { ownerId: candidate.ownerId, baselineAccessToken: candidate.access_token },
    signal,
  );
  try {
    const result = await context.auth.mfa.challengeAndVerify({
      factorId: candidate.factorId,
      code: candidate.code,
    });
    assertCurrent();
    return result;
  } finally {
    finish();
  }
}

/** Cancel only this pending MFA session, including when another login arrives. */
export async function cancelLegacyAuthMfa(
  context: Awaited<ReturnType<typeof resolveLegacyAuthContext>>,
  candidate: Pick<LegacySessionAdoption, "ownerId" | "access_token">,
) {
  context.assertCurrent();
  if (context.auth !== _legacySupabase?.auth || !legacySessionStorage)
    throw new Error("Your sign-in changed. Please try again.");
  const removal = legacySessionStorage.removePending(candidate);
  if (!removal) return false;
  try {
    // The exact local session is already gone. The adapter supplies null to
    // this SDK cleanup and refuses to remove a subsequent owner's write.
    await context.auth.signOut({ scope: "local" });
  } catch (error) {
    if (!removal.replaced) throw error;
  } finally {
    removal.finish();
  }
  // Revoke the captured session, never whichever account is now in storage.
  await context.auth.admin.signOut(candidate.access_token, "local").catch(() => undefined);
  return true;
}

export async function signOutLegacySupabaseSession() {
  if (!_legacySupabase) _legacySupabase = createSupabaseClient("legacy");
  return _legacySupabase.auth.signOut({ scope: "local" });
}

// Only the hosted auth provider uses this narrow bridge while normal data
// dispatch is fenced. It exposes no database, Storage, Realtime or RPC client.
export function getLegacyAuthValidationClient() {
  if (!isLegacySessionValidationAllowed()) throw new Error("auth_authority_changed");
  if (!_legacySupabase) _legacySupabase = createSupabaseClient("legacy");
  const auth = _legacySupabase.auth;
  return {
    getSession: () => auth.getSession(),
    getUser: (token: string) => auth.getUser(token),
    getAuthenticatorAssuranceLevel: (token: string) =>
      auth.mfa.getAuthenticatorAssuranceLevel(token),
    onAuthStateChange: (callback: (event: AuthChangeEvent, session: Session | null) => void) =>
      auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" && legacySessionStorage?.ignoreSignOutEvent()) return;
        callback(event, session);
      }),
    signOut: () => auth.signOut({ scope: "local" }),
  };
}

function activeSupabaseClient() {
  if (isKovaSessionActive()) {
    if (!_kovaSupabase) _kovaSupabase = createSupabaseClient("kova");
    return _kovaSupabase;
  }
  if (!_legacySupabase) _legacySupabase = createSupabaseClient("legacy");
  return _legacySupabase;
}

async function kovaSession(): Promise<Session | null> {
  const principal = await getCachedKovaSession();
  if (!principal) return null;
  const accessToken = await getKovaCompatibilityToken(principal);
  if (!accessToken) return null;
  const confirmedAt = principal.emailVerified ? new Date().toISOString() : undefined;
  const user = {
    id: principal.accountId,
    aud: "authenticated",
    role: "authenticated",
    email: principal.email,
    email_confirmed_at: confirmedAt,
    confirmed_at: confirmedAt,
    app_metadata: { provider: "kova", providers: ["kova"] },
    user_metadata: principal.displayName ? { full_name: principal.displayName } : {},
    identities: [],
    created_at: "",
    updated_at: "",
  } as User;
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  return {
    access_token: accessToken,
    refresh_token: "",
    token_type: "bearer",
    expires_in: 300,
    expires_at: expiresAt,
    user,
  };
}

const unsupportedKovaAuth = async () => ({
  data: null,
  error: new Error("This hosted-auth operation is unavailable for a Kova-owned session."),
});

const kovaAuth = {
  getSession: async () => ({ data: { session: await kovaSession() }, error: null }),
  getUser: async () => {
    const session = await kovaSession();
    return { data: { user: session?.user ?? null }, error: null };
  },
  getClaims: async () => {
    const session = await kovaSession();
    if (!session) return { data: null, error: new Error("No Kova session") };
    const payload = session.access_token.split(".")[1];
    try {
      const normalized = payload.replaceAll("-", "+").replaceAll("_", "/");
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
      return { data: { claims: JSON.parse(atob(padded)) }, error: null };
    } catch {
      return { data: null, error: new Error("Invalid Kova compatibility token") };
    }
  },
  onAuthStateChange: () => ({
    data: { subscription: { id: "kova-auth", callback: () => {}, unsubscribe: () => {} } },
  }),
  signOut: async () => {
    if (browserKovaAuthMode() === "dual") {
      const legacyResult = await signOutLegacySupabaseSession();
      if (legacyResult.error) return legacyResult;
    }
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    if (!response.ok) return { error: new Error("Kova sign out failed") };
    // Clear the short-lived compatibility-token cache even in pure Kova mode.
    setKovaSessionActive(false);
    if (browserKovaAuthMode() === "kova") setKovaSessionActive(true);
    announceKovaAuthChange();
    return { error: null };
  },
  setSession: unsupportedKovaAuth,
  updateUser: unsupportedKovaAuth,
  resetPasswordForEmail: unsupportedKovaAuth,
  signUp: unsupportedKovaAuth,
  signInWithPassword: unsupportedKovaAuth,
  signInWithOtp: unsupportedKovaAuth,
  verifyOtp: unsupportedKovaAuth,
  signInWithOAuth: unsupportedKovaAuth,
  signInWithPasskey: unsupportedKovaAuth,
  resend: async (input: { type?: string; email?: string }) => {
    if (input?.type !== "signup" || typeof input.email !== "string") return unsupportedKovaAuth();
    try {
      const response = await kovaPublicAuthJson("/api/auth/verify/resend", { email: input.email });
      return { data: null, error: response.ok ? null : new Error("Verification request failed") };
    } catch {
      return { data: null, error: new Error("Verification request failed") };
    }
  },
  mfa: {
    getAuthenticatorAssuranceLevel: async () => ({
      data: { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: [] },
      error: null,
    }),
    listFactors: async () => ({ data: { all: [], totp: [], phone: [] }, error: null }),
    enroll: unsupportedKovaAuth,
    challenge: unsupportedKovaAuth,
    verify: unsupportedKovaAuth,
    challengeAndVerify: unsupportedKovaAuth,
    unenroll: unsupportedKovaAuth,
  },
  passkey: {
    list: async () => ({ data: [], error: null }),
    register: unsupportedKovaAuth,
    update: unsupportedKovaAuth,
    delete: unsupportedKovaAuth,
  },
};

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";
export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (prop === "auth" && isKovaSessionActive()) return kovaAuth;
    return Reflect.get(activeSupabaseClient(), prop, receiver);
  },
});
