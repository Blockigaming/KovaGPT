import { Button } from "@/components/ui/button";
// Auth shim backed by Supabase auth.
//
// Historically this file wrapped Clerk; consumers across the app import
// `useUser`, `SignInButton`, `SignUpButton`, `UserButton`, `SignedIn`,
// `SignedOut`, `ClerkProvider`, and `useClerkSafe` from here. We preserve
// those exports so the rest of the app keeps working unchanged, but the
// underlying implementation now uses Supabase auth (email/password + Google)
// and renders a local <AuthDialog> for sign in/up.

import {
  cloneElement,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  createContext,
  lazy,
  Suspense,
  type ComponentProps,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import {
  getSupabaseClientConfigStatus,
  getLegacyAuthValidationClient,
  resolveLegacyAuthContext,
  cancelLegacyAuthMfa,
  signOutLegacySupabaseSession,
  supabase,
} from "@/integrations/supabase/client";
import { hostedVerification, hostedVerificationAvailable } from "@/lib/hosted-verification";
import { HostedVerificationDialog } from "@/components/auth/HostedVerification";
import { MfaChallengeDialog } from "@/components/auth/MfaChallengeDialog";
import { LogoutConfirmDialog } from "@/components/LogoutConfirmDialog";
import {
  clearOAuthResponseFromUrl,
  completeOAuthSessionFromUrl,
  hasOAuthResponseInUrl,
  markPasswordRecoveryFlow,
  OAUTH_CALLBACK_PATH,
} from "@/lib/oauth-session";
import {
  clearPrincipalBrowserStorage,
  dispatchPrincipalBrowserStorageCleared,
  purgeUnscopedPrivateBrowserStorage,
} from "@/lib/principal-browser-storage.mjs";
import {
  classifyAuthValidationResult,
  classifySessionRestoreError,
  classifyThrownAuthValidationError,
  isCurrentAuthValidation,
  retryableAuthPrincipalState,
} from "@/lib/auth-validation-policy.mjs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LogOut, User as UserIcon } from "lucide-react";
import {
  browserKovaAuthMode,
  announceKovaAuthChange,
  clearKovaAuthCache,
  KOVA_AUTH_CHANGE_KEY,
  resolveKovaSessionAuthority,
  isKovaSessionRejectedError,
  isLegacySessionValidationAllowed,
  kovaAuthGeneration,
  setLegacySessionValidationPending,
  setKovaSessionActive,
  type KovaBrowserPrincipal,
} from "@/lib/kova-auth-browser";

export const clerkEnabled = true;

const AuthDialog = lazy(() =>
  import("@/components/auth/AuthDialog").then((module) => ({ default: module.AuthDialog })),
);

function DeferredAuthDialog(props: ComponentProps<typeof AuthDialog>) {
  const [opened, setOpened] = useState(props.open);
  useEffect(() => {
    if (props.open) setOpened(true);
  }, [props.open]);
  if (!props.open && !opened) return null;
  return (
    <Suspense fallback={null}>
      <AuthDialog {...props} />
    </Suspense>
  );
}

type AuthDialogState = { open: boolean; mode: "sign-in" | "sign-up" };
type AuthIssue = "temporarily_unavailable" | "configuration_unavailable" | null;

type AuthCtx = {
  session: Session | null;
  user: SupabaseUser | null;
  isLoaded: boolean;
  authIssue: AuthIssue;
  openAuth: (mode: "sign-in" | "sign-up") => void;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthCtx | null>(null);

function isActiveBan(bannedUntil: string | undefined) {
  if (!bannedUntil) return false;
  const timestamp = Date.parse(bannedUntil);
  return !Number.isFinite(timestamp) || timestamp > Date.now();
}

type AuthProviderProps = {
  children: ReactNode;
  phonePendingSurface?: ReactNode;
  pendingSurface?: ReactNode;
  blockWhileCheckingAccount?: boolean;
};

function AuthAuthorityGate({
  pending,
  phonePendingSurface,
  pendingSurface,
}: {
  pending: boolean;
  phonePendingSurface?: ReactNode;
  pendingSurface?: ReactNode;
}) {
  const showPhonePending = pending && Boolean(phonePendingSurface);
  const dialog = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const current = dialog.current;
    if (!current) return;
    // Native top-layer modality also fences Radix portals outside the normal
    // app DOM. Keep this element mounted so the task subtree stays mounted.
    if (pending && !current.open) current.showModal();
    if (!pending) {
      if (current.open) current.close();
      window.dispatchEvent(new Event("kova-auth-surface-ready"));
    }
    return () => {
      if (current.open) current.close();
    };
  }, [pending]);
  return (
    <dialog
      ref={dialog}
      aria-label="Checking account"
      data-kova-auth-pending={pending ? "" : undefined}
      data-kova-entry-pending={showPhonePending ? "" : undefined}
      className="kova-auth-authority-loading fixed inset-0 m-0 h-dvh w-screen max-h-none max-w-none border-0 bg-background p-0 text-foreground backdrop:bg-background"
      onCancel={(event) => event.preventDefault()}
    >
      <div
        className="flex h-full"
        data-kova-entry-fallback={showPhonePending ? "" : undefined}
        aria-busy="true"
        aria-hidden="true"
      >
        {!pending ? null : showPhonePending ? (
          <div className="kova-home-startup-surface w-full">{phonePendingSurface}</div>
        ) : pendingSurface ? (
          <div className="w-full" data-kova-account-destination-loading>
            {pendingSurface}
          </div>
        ) : (
          <section className="min-h-dvh w-full bg-background" />
        )}
      </div>
    </dialog>
  );
}

function KovaClerkProvider({
  children,
  allowLegacyFallback,
  phonePendingSurface,
  pendingSurface,
  blockWhileCheckingAccount = true,
}: AuthProviderProps & { allowLegacyFallback: boolean }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [authIssue, setAuthIssue] = useState<AuthIssue>(null);
  const [useLegacy, setUseLegacy] = useState(false);
  const [authorityPending, setAuthorityPending] = useState(false);
  const [authorityRevision, setAuthorityRevision] = useState(0);
  const [legacyValidationRequired, setLegacyValidationRequired] = useState(false);
  const authorityRevisionRef = useRef(0);
  const [dialog, setDialog] = useState<AuthDialogState>({ open: false, mode: "sign-in" });
  const authReturnFocusRef = useRef<HTMLElement | null>(null);
  // The reset route removes its fragment on mount. Keep its provider in place
  // while the guest session resolves, or the remounted route loses the token.
  const ownedRecovery = useRef(
    typeof window !== "undefined" &&
      window.location.pathname === "/reset-password" &&
      /^#token=[A-Za-z0-9_-]{43,128}$/u.test(window.location.hash),
  ).current;

  const purgeOwnerlessStateFor = useCallback((userId: string | null) => {
    // Unscoped cleanup leaves account drafts and history intact. A scoped
    // reset here would discard the mounted workspace on focus and visibility.
    const result = purgeUnscopedPrivateBrowserStorage(userId);
    const failureCount = result.local.failures.length + result.session.failures.length;
    if (failureCount > 0) {
      console.warn("[KovaAuth] Transitional browser cleanup was incomplete", {
        failureCount,
      });
    }
  }, []);

  const toSession = useCallback((principal: KovaBrowserPrincipal): Session => {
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
    } as SupabaseUser;
    const expiresAt = Math.floor(Date.parse(principal.expiresAt) / 1000);
    return {
      access_token: "kova-cookie-session",
      refresh_token: "",
      token_type: "bearer",
      expires_at: Number.isFinite(expiresAt) ? expiresAt : undefined,
      expires_in: Number.isFinite(expiresAt)
        ? Math.max(0, expiresAt - Math.floor(Date.now() / 1000))
        : 0,
      user,
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let running = false;
    let repeat = false;
    let initial = true;
    let refreshingAuthority = false;
    const refresh = async () => {
      if (cancelled) return;
      if (running) {
        repeat = true;
        return;
      }
      running = true;
      try {
        const principal = await resolveKovaSessionAuthority();
        if (cancelled || repeat) return;
        if (initial) announceKovaAuthChange();
        initial = false;
        if (!principal && allowLegacyFallback && !ownedRecovery) {
          setKovaSessionActive(false);
          setAuthorityPending(false);
          setUseLegacy(true);
          return;
        }
        purgeOwnerlessStateFor(principal?.accountId ?? null);
        setKovaSessionActive(Boolean(principal) || !allowLegacyFallback || ownedRecovery);
        setUseLegacy(false);
        setLegacySessionValidationPending(false);
        setLegacyValidationRequired(false);
        setAuthorityPending(false);
        setSession(principal ? toSession(principal) : null);
        setAuthIssue(null);
        setIsLoaded(true);
      } catch (error) {
        if (cancelled || repeat) return;
        if (isKovaSessionRejectedError(error)) {
          purgeOwnerlessStateFor(null);
          setKovaSessionActive(true);
          setUseLegacy(false);
          setLegacySessionValidationPending(false);
          setLegacyValidationRequired(false);
          setAuthorityPending(false);
          setSession(null);
          setAuthIssue(null);
          setIsLoaded(true);
          return;
        }
        console.error("[KovaAuth] Kova session restore failed", {
          error: error instanceof Error ? error.name : "unknown_error",
        });
        setUseLegacy(false);
        setAuthorityPending(false);
        setSession(null);
        setAuthIssue("temporarily_unavailable");
        setIsLoaded(false);
      } finally {
        running = false;
        if (!cancelled && repeat) {
          repeat = false;
          void refresh();
        } else {
          refreshingAuthority = false;
        }
      }
    };
    const invalidate = (force = false) => {
      // Focus, visibility and pageshow often arrive together. Share the
      // current probe rather than invalidating and restarting it three times.
      // A real cross-tab credential change still invalidates an in-flight probe.
      if (cancelled || (!force && (running || refreshingAuthority))) return;
      refreshingAuthority = true;
      // Fence data dispatch synchronously, but a focus or storage hint is not
      // proof that the displayed principal changed. Keep its provider mounted
      // until the cookie probe confirms a change, so bounded tasks survive a
      // routine refresh. Legacy validation pauses while authority is unknown.
      setKovaSessionActive(true);
      setLegacySessionValidationPending(true);
      clearKovaAuthCache();
      authorityRevisionRef.current += 1;
      setAuthorityRevision(authorityRevisionRef.current);
      setLegacyValidationRequired(true);
      setAuthorityPending(true);
      void refresh();
    };
    const visible = () => {
      if (document.visibilityState === "visible") invalidate();
    };
    const refreshOnReturn = () => invalidate();
    const storage = (event: StorageEvent) => {
      if (event.key === KOVA_AUTH_CHANGE_KEY && event.newValue !== event.oldValue) invalidate(true);
    };
    window.addEventListener("focus", refreshOnReturn);
    window.addEventListener("pageshow", refreshOnReturn);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", visible);
    void refresh();
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnReturn);
      window.removeEventListener("pageshow", refreshOnReturn);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [allowLegacyFallback, ownedRecovery, purgeOwnerlessStateFor, toSession]);

  const legacyAuthorityResolved = useCallback((revision: number) => {
    if (revision !== authorityRevisionRef.current || !isLegacySessionValidationAllowed()) return;
    setLegacySessionValidationPending(false);
    setLegacyValidationRequired(false);
  }, []);

  const legacyAuthorityFailed = useCallback((revision: number) => {
    if (revision !== authorityRevisionRef.current) return;
    setLegacySessionValidationPending(true);
    setUseLegacy(false);
    setSession(null);
    setIsLoaded(false);
    setAuthIssue("temporarily_unavailable");
    setAuthorityPending(false);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const wantsSignIn = params.get("sign-in") === "1";
    const wantsSignUp = params.get("sign-up") === "1";
    if (!wantsSignIn && !wantsSignUp) return;
    setDialog({ open: true, mode: wantsSignUp ? "sign-up" : "sign-in" });
    params.delete("sign-in");
    params.delete("sign-up");
    params.delete("redirect_url");
    const qs = params.toString();
    window.history.replaceState(
      {},
      "",
      window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash,
    );
  }, []);

  const openAuth = useCallback((mode: "sign-in" | "sign-up") => {
    authReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog({ open: true, mode });
  }, []);

  const signOut = useCallback(async () => {
    if (typeof window !== "undefined") {
      await import("@/lib/pwa/apple-device")
        .then(({ clearAppleTaskPush }) => clearAppleTaskPush(session?.user.id ?? null))
        .catch(() => undefined);
    }
    if (typeof window !== "undefined" && "kovaNative" in window) {
      await import("@/lib/pwa/android-device")
        .then(({ clearAndroidTaskPush }) => clearAndroidTaskPush(session?.user.id ?? null))
        .catch(() => undefined);
    }
    // Dual mode must retire the dormant hosted-auth session first. Otherwise,
    // a reload after Kova logout could silently reveal a stale legacy account.
    if (allowLegacyFallback) {
      const { error } = await signOutLegacySupabaseSession();
      if (error) throw new Error("Legacy session sign out failed");
    }
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Kova sign out failed");
    const userId = session?.user.id ?? null;
    if (userId) {
      clearPrincipalBrowserStorage(userId);
      dispatchPrincipalBrowserStorageCleared(userId);
    }
    purgeUnscopedPrivateBrowserStorage(null);
    setKovaSessionActive(false);
    if (!allowLegacyFallback) setKovaSessionActive(true);
    setSession(null);
    setIsLoaded(true);
    announceKovaAuthChange();
    window.location.assign("/");
  }, [allowLegacyFallback, session]);

  const value = useMemo<AuthCtx>(
    () => ({
      session,
      user: session?.user ?? null,
      isLoaded,
      authIssue,
      openAuth,
      signOut,
    }),
    [session, isLoaded, authIssue, openAuth, signOut],
  );

  if (useLegacy)
    return (
      <SupabaseClerkProvider
        phonePendingSurface={phonePendingSurface}
        pendingSurface={pendingSurface}
        blockWhileCheckingAccount={blockWhileCheckingAccount}
        authorityPending={authorityPending}
        authorityRevision={authorityRevision}
        legacyValidationRequired={legacyValidationRequired}
        onAuthorityResolved={legacyAuthorityResolved}
        onAuthorityFailed={legacyAuthorityFailed}
      >
        {children}
      </SupabaseClerkProvider>
    );

  return (
    <Ctx.Provider
      key={
        ownedRecovery ? "owned-recovery" : isLoaded ? (session?.user.id ?? "guest") : "unresolved"
      }
      value={value}
    >
      <div
        style={{
          display:
            blockWhileCheckingAccount && (!isLoaded || authorityPending) ? "none" : "contents",
        }}
        inert={(blockWhileCheckingAccount && (!isLoaded || authorityPending)) || undefined}
      >
        {children}
      </div>
      <AuthAuthorityGate
        pending={blockWhileCheckingAccount && (!isLoaded || authorityPending)}
        phonePendingSurface={phonePendingSurface}
        pendingSurface={pendingSurface}
      />
      {authIssue ? (
        <div
          role="alert"
          className="fixed left-1/2 top-4 z-[120] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lg"
        >
          <span>KovaGPT could not verify your session. Your browser data was not changed.</span>
          <Button
            data-ui-reference="chatgpt.auth.session.action"
            variant="outline"
            type="button"
            className="shrink-0  border border-border px-2.5  font-medium hover:bg-accent"
            onClick={() => window.location.reload()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      <DeferredAuthDialog
        open={isLoaded && dialog.open && !authorityPending}
        mode={dialog.mode}
        returnFocusTarget={authReturnFocusRef.current}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
      />
    </Ctx.Provider>
  );
}

function SupabaseClerkProvider({
  children,
  phonePendingSurface,
  pendingSurface,
  blockWhileCheckingAccount = true,
  authorityPending = false,
  authorityRevision = 0,
  legacyValidationRequired = false,
  onAuthorityResolved,
  onAuthorityFailed,
}: AuthProviderProps & {
  authorityPending?: boolean;
  authorityRevision?: number;
  legacyValidationRequired?: boolean;
  onAuthorityResolved?: (revision: number) => void;
  onAuthorityFailed?: (revision: number) => void;
}) {
  const authorityUnresolved = authorityPending || legacyValidationRequired;
  const [session, setSession] = useState<Session | null>(null);
  const [pendingMfaSession, setPendingMfaSession] = useState<Session | null>(null);
  const [additionalRequired, setAdditionalRequired] = useState(false);
  const PendingChallenge = additionalRequired ? HostedVerificationDialog : MfaChallengeDialog;
  const pendingMfaSessionRef = useRef<Session | null>(null);
  pendingMfaSessionRef.current = pendingMfaSession;
  const [isLoaded, setIsLoaded] = useState(false);
  const [authIssue, setAuthIssue] = useState<AuthIssue>(null);
  const [dialog, setDialog] = useState<AuthDialogState>({
    open: false,
    mode: "sign-in",
  });
  const authReturnFocusRef = useRef<HTMLElement | null>(null);
  const sessionValidationRef = useRef(0);
  // `undefined` is unresolved, `null` is a confirmed guest, and a string is a
  // validated account.
  const browserStorageUserIdRef = useRef<string | null | undefined>(undefined);
  // `undefined` means there is no account awaiting validation. Keep this
  // distinct from `null`, which is the real guest principal understood by the
  // storage cleanup helpers.
  const pendingValidationUserIdRef = useRef<string | undefined>(undefined);
  const validatedSessionRef = useRef<Session | null>(null);

  const clearBrowserStateFor = useCallback((...userIds: (string | null | undefined)[]) => {
    const seen = new Set<string>();
    for (const userId of userIds) {
      if (userId === undefined) continue;
      const identityKey = userId === null ? "guest" : `user:${userId}`;
      if (seen.has(identityKey)) continue;
      seen.add(identityKey);
      const result = clearPrincipalBrowserStorage(userId);
      const failureCount = result.local.failures.length + result.session.failures.length;
      if (failureCount > 0) {
        console.warn("[KovaAuth] Account-local browser cleanup was incomplete", {
          failureCount,
        });
      }
      dispatchPrincipalBrowserStorageCleared(userId);
    }
  }, []);

  const purgeOwnerlessStateFor = useCallback((userId: string | null) => {
    const result = purgeUnscopedPrivateBrowserStorage(userId);
    const failureCount = result.local.failures.length + result.session.failures.length;
    if (failureCount > 0) {
      console.warn("[KovaAuth] Transitional browser cleanup was incomplete", {
        failureCount,
      });
    }
    dispatchPrincipalBrowserStorageCleared(userId);
  }, []);

  const markRetryableAuthFailure = useCallback(
    (candidate: Session | null, error: unknown, source: "returned" | "thrown" | "restore") => {
      const candidateUserId = candidate?.user.id ?? null;
      if (candidateUserId) pendingValidationUserIdRef.current = candidateUserId;
      const principalState = retryableAuthPrincipalState(
        candidateUserId,
        browserStorageUserIdRef.current,
      );
      const retainedSession =
        principalState.principalResolution === "authenticated" &&
        validatedSessionRef.current?.user.id === principalState.userId
          ? validatedSessionRef.current
          : null;
      const errorName =
        error && typeof error === "object" && "name" in error
          ? String((error as { name?: unknown }).name ?? "unknown_error")
          : "unknown_error";

      console.error("[KovaAuth] Session validation is temporarily unavailable", {
        source,
        error: errorName,
      });
      // Retryable auth is never a confirmed guest and never destructive. A
      // previously validated same-user session may remain available offline;
      // initial and account-switch failures stay principal-unresolved.
      setPendingMfaSession(null);
      setAuthIssue("temporarily_unavailable");
      setSession(retainedSession);
      setIsLoaded(Boolean(retainedSession));
    },
    [],
  );

  const acceptSession = useCallback(
    async (candidate: Session | null) => {
      if (!isLegacySessionValidationAllowed()) return;
      const authorityGeneration = kovaAuthGeneration();
      const validation = ++sessionValidationRef.current;
      const current = () =>
        validation === sessionValidationRef.current &&
        authorityGeneration === kovaAuthGeneration() &&
        isLegacySessionValidationAllowed();
      if (!candidate) {
        const previousUserId = browserStorageUserIdRef.current;
        const pendingUserId = pendingValidationUserIdRef.current;
        if (typeof previousUserId === "string" || pendingUserId) {
          // Gate mounted account stores before durable cleanup.
          setSession(null);
          setPendingMfaSession(null);
          setIsLoaded(false);
        }
        clearBrowserStateFor(
          typeof previousUserId === "string" ? previousUserId : undefined,
          pendingUserId,
        );
        // First resolution and authenticated-to-guest transitions remove only
        // ownerless transitional data, never separately scoped guest data.
        if (previousUserId !== null || pendingUserId) purgeOwnerlessStateFor(null);
        browserStorageUserIdRef.current = null;
        pendingValidationUserIdRef.current = undefined;
        validatedSessionRef.current = null;
        setSession(null);
        setPendingMfaSession(null);
        setAuthIssue(null);
        setIsLoaded(true);
        onAuthorityResolved?.(authorityRevision);
        return;
      }

      pendingValidationUserIdRef.current = candidate.user.id;
      if (
        browserStorageUserIdRef.current &&
        browserStorageUserIdRef.current !== candidate.user.id
      ) {
        // Hide the previous account while a different principal is validated.
        setSession(null);
        setIsLoaded(false);
      }

      try {
        const auth = getLegacyAuthValidationClient();
        const [{ data: userData, error: userError }, { data: assurance, error: assuranceError }] =
          await Promise.all([
            auth.getUser(candidate.access_token),
            auth.getAuthenticatorAssuranceLevel(candidate.access_token),
          ]);
        if (!current()) return;

        const validatedUser = userData.user;
        const disposition = classifyAuthValidationResult({
          userError,
          assuranceError,
          userPresent: Boolean(validatedUser),
          userIdMatches: !validatedUser || validatedUser.id === candidate.user.id,
          userDeleted: Boolean(validatedUser?.deleted_at),
          userBanned: isActiveBan(validatedUser?.banned_until),
        });
        if (disposition.kind === "retryable") {
          markRetryableAuthFailure(candidate, userError ?? assuranceError, "returned");
          onAuthorityFailed?.(authorityRevision);
          return;
        }
        if (disposition.kind === "terminal") {
          console.error("[KovaAuth] Session validation failed", {
            userStatus: userError ? "invalid" : validatedUser ? "invalid" : "missing",
            assuranceStatus: assuranceError ? "unavailable" : "valid",
          });
          setSession(null);
          setPendingMfaSession(null);
          setIsLoaded(false);
          const cleanupIds = [
            browserStorageUserIdRef.current,
            pendingValidationUserIdRef.current,
            candidate.user.id,
          ] as const;
          clearBrowserStateFor(...cleanupIds);
          await auth.signOut().catch(() => undefined);
          if (!current()) return;
          clearBrowserStateFor(...cleanupIds);
          purgeOwnerlessStateFor(null);
          browserStorageUserIdRef.current = null;
          pendingValidationUserIdRef.current = undefined;
          validatedSessionRef.current = null;
          setSession(null);
          setPendingMfaSession(null);
          setAuthIssue(null);
          setIsLoaded(true);
          onAuthorityResolved?.(authorityRevision);
          return;
        }
        if (!validatedUser || !assurance) return;

        const nativeRequired = assurance.nextLevel === "aal2" && assurance.currentLevel !== "aal2";
        // Complete native Supabase MFA first. A KovaGPT app grant can never satisfy it.
        const additional =
          !nativeRequired &&
          hostedVerificationAvailable() &&
          (await hostedVerification(candidate, "status")).required;
        if (!current()) return;
        if (nativeRequired || additional) {
          setAdditionalRequired(additional);
          if (
            browserStorageUserIdRef.current &&
            browserStorageUserIdRef.current !== candidate.user.id
          ) {
            clearBrowserStateFor(browserStorageUserIdRef.current);
          }
          if (browserStorageUserIdRef.current !== validatedUser.id) {
            purgeOwnerlessStateFor(validatedUser.id);
          }
          browserStorageUserIdRef.current = validatedUser.id;
          pendingValidationUserIdRef.current = undefined;
          validatedSessionRef.current = null;
          setSession(null);
          setPendingMfaSession(candidate);
          setDialog((current) => ({ ...current, open: false }));
          setAuthIssue(null);
          // MFA identity is known, but storage stays unresolved until the
          // challenge succeeds so no caller can fall back to guest.
          setIsLoaded(false);
          onAuthorityResolved?.(authorityRevision);
          return;
        }

        if (
          browserStorageUserIdRef.current &&
          browserStorageUserIdRef.current !== validatedUser.id
        ) {
          clearBrowserStateFor(browserStorageUserIdRef.current);
        }
        if (browserStorageUserIdRef.current !== validatedUser.id) {
          purgeOwnerlessStateFor(validatedUser.id);
        }
        const validatedSession = { ...candidate, user: validatedUser };
        browserStorageUserIdRef.current = validatedUser.id;
        pendingValidationUserIdRef.current = undefined;
        validatedSessionRef.current = validatedSession;
        setPendingMfaSession(null);
        setSession(validatedSession);
        setAuthIssue(null);
        setIsLoaded(true);
        onAuthorityResolved?.(authorityRevision);
      } catch (error) {
        if (!current()) return;
        const disposition = classifyThrownAuthValidationError(error);
        if (disposition.kind === "retryable") {
          markRetryableAuthFailure(candidate, error, "thrown");
          onAuthorityFailed?.(authorityRevision);
        }
      }
    },
    [
      authorityRevision,
      clearBrowserStateFor,
      markRetryableAuthFailure,
      onAuthorityFailed,
      onAuthorityResolved,
      purgeOwnerlessStateFor,
    ],
  );

  useEffect(() => {
    // Register listener first so we capture the SIGNED_IN that fires when
    // setSession() persists the OAuth tokens below. Missing Supabase browser
    // config must not take down the public homepage; auth becomes unavailable
    // until deployment config is repaired.
    let cancelled = false;
    const callbackController = new AbortController();
    // The parent has already fenced the shared data client. Do not let its
    // temporary Kova selection masquerade as a missing hosted-auth session.
    if (authorityPending) {
      sessionValidationRef.current += 1;
      return () => {
        cancelled = true;
        sessionValidationRef.current += 1;
        callbackController.abort();
      };
    }
    const authorityGeneration = kovaAuthGeneration();
    const current = (validation: number) =>
      isCurrentAuthValidation(validation, sessionValidationRef.current, cancelled) &&
      authorityGeneration === kovaAuthGeneration() &&
      isLegacySessionValidationAllowed();
    const config = getSupabaseClientConfigStatus();
    if (!config.configured) {
      console.warn(`[KovaAuth] Supabase auth unavailable. Missing: ${config.missing.join(", ")}`);
      setSession(null);
      setAuthIssue("configuration_unavailable");
      // Missing deployment config cannot prove that this browser is a guest.
      setIsLoaded(false);
      onAuthorityFailed?.(authorityRevision);
      return () => {
        cancelled = true;
      };
    }

    if (!isLegacySessionValidationAllowed()) return;
    const auth = getLegacyAuthValidationClient();
    const { data: sub } = auth.onAuthStateChange((event, newSession) => {
      if (cancelled || !isLegacySessionValidationAllowed()) return;
      if (!newSession && hasOAuthResponseInUrl()) return;
      if (event === "PASSWORD_RECOVERY" && newSession) {
        markPasswordRecoveryFlow(newSession.user.id);
      }
      // Invalidate hydration and older queued events synchronously. Deferring
      // the validation itself must not leave a window where stale getSession()
      // success can commit first (especially a destructive null session).
      const eventValidation = ++sessionValidationRef.current;
      // Supabase warns against awaiting auth methods while its auth-state lock
      // is held. Schedule the authoritative user/MFA validation after this
      // callback returns.
      window.setTimeout(() => {
        if (current(eventValidation)) {
          void acceptSession(newSession);
        }
      }, 0);
    });

    const isReturningOAuth = () =>
      hasOAuthResponseInUrl() &&
      window.location.pathname !== OAUTH_CALLBACK_PATH &&
      window.location.pathname !== "/reset-password";

    async function hydrateSession() {
      const hydrationValidation = sessionValidationRef.current;
      try {
        if (isReturningOAuth()) {
          // The exchange handler scrubs credentials before consuming them.
          const oauthSession = await completeOAuthSessionFromUrl(
            "app bootstrap",
            callbackController.signal,
          );
          clearOAuthResponseFromUrl();
          if (!current(hydrationValidation)) return;
          if (oauthSession) {
            await acceptSession(oauthSession);
            return;
          }
        }

        const { data, error } = await auth.getSession();
        if (error) {
          if (current(hydrationValidation)) {
            const disposition = classifySessionRestoreError(error);
            if (disposition.kind === "terminal") {
              const cleanupIds = [
                browserStorageUserIdRef.current,
                pendingValidationUserIdRef.current,
                undefined,
              ] as const;
              setSession(null);
              setPendingMfaSession(null);
              setIsLoaded(false);
              clearBrowserStateFor(...cleanupIds);
              await auth.signOut().catch(() => undefined);
              if (!current(hydrationValidation)) return;
              clearBrowserStateFor(...cleanupIds);
              purgeOwnerlessStateFor(null);
              browserStorageUserIdRef.current = null;
              pendingValidationUserIdRef.current = undefined;
              validatedSessionRef.current = null;
              setAuthIssue(null);
              setIsLoaded(true);
              onAuthorityResolved?.(authorityRevision);
            } else {
              markRetryableAuthFailure(data.session, error, "restore");
              onAuthorityFailed?.(authorityRevision);
            }
          }
          return;
        }
        if (!current(hydrationValidation)) return;
        await acceptSession(data.session);
      } catch (error) {
        if (current(hydrationValidation)) {
          markRetryableAuthFailure(null, error, "restore");
          onAuthorityFailed?.(authorityRevision);
        }
      }
    }

    // A provider may return to the home page. Defer that one-use exchange
    // so effect replay can cancel before the first mount scrubs its URL.
    const callbackStart = isReturningOAuth()
      ? window.setTimeout(() => void hydrateSession(), 0)
      : undefined;
    if (callbackStart === undefined) void hydrateSession();

    return () => {
      cancelled = true;
      if (callbackStart !== undefined) window.clearTimeout(callbackStart);
      sessionValidationRef.current += 1;
      callbackController.abort();
      sub.subscription.unsubscribe();
    };
  }, [
    acceptSession,
    authorityPending,
    authorityRevision,
    clearBrowserStateFor,
    markRetryableAuthFailure,
    onAuthorityFailed,
    onAuthorityResolved,
    purgeOwnerlessStateFor,
  ]);

  // Support ?sign-in=1 / ?sign-up=1 deep links (legacy behavior).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const wantsSignIn = params.get("sign-in") === "1";
    const wantsSignUp = params.get("sign-up") === "1";
    if (!wantsSignIn && !wantsSignUp) return;
    setDialog({ open: true, mode: wantsSignUp ? "sign-up" : "sign-in" });
    params.delete("sign-in");
    params.delete("sign-up");
    params.delete("redirect_url");
    const qs = params.toString();
    window.history.replaceState(
      {},
      "",
      window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash,
    );
  }, []);

  const openAuth = useCallback((mode: "sign-in" | "sign-up") => {
    authReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog({ open: true, mode });
  }, []);

  const signOut = useCallback(async () => {
    // Normal sign-out is intentionally device-local. "Sign out other
    // sessions" remains a separate, explicit security action.
    const browserStorageUserId = browserStorageUserIdRef.current;
    const pendingValidationUserId = pendingValidationUserIdRef.current;
    if (typeof window !== "undefined") {
      await import("@/lib/pwa/apple-device")
        .then(({ clearAppleTaskPush }) => clearAppleTaskPush(browserStorageUserId ?? null))
        .catch(() => undefined);
    }
    if (typeof window !== "undefined" && "kovaNative" in window) {
      await import("@/lib/pwa/android-device")
        .then(({ clearAndroidTaskPush }) => clearAndroidTaskPush(browserStorageUserId ?? null))
        .catch(() => undefined);
    }
    sessionValidationRef.current += 1;
    setSession(null);
    setPendingMfaSession(null);
    setIsLoaded(false);
    clearBrowserStateFor(browserStorageUserId, pendingValidationUserId);
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    clearBrowserStateFor(browserStorageUserId, pendingValidationUserId);
    purgeOwnerlessStateFor(null);
    browserStorageUserIdRef.current = null;
    pendingValidationUserIdRef.current = undefined;
    validatedSessionRef.current = null;
    setSession(null);
    setPendingMfaSession(null);
    setAuthIssue(null);
    setIsLoaded(true);
    // Hard reload drops any in-memory React-Query / router caches too.
    if (typeof window !== "undefined") window.location.assign("/");
  }, [clearBrowserStateFor, purgeOwnerlessStateFor]);

  const value = useMemo<AuthCtx>(
    () => ({
      session,
      user: session?.user ?? null,
      isLoaded,
      authIssue,
      openAuth,
      signOut,
    }),
    [session, isLoaded, authIssue, openAuth, signOut],
  );

  return (
    // Resolving the initial public session must preserve the SSR subtree.
    // isLoaded still gates all principal access; per-account keys discard
    // private child state immediately when a validated account is cleared.
    <Ctx.Provider
      key={
        typeof window !== "undefined" && window.location.pathname === "/reset-password"
          ? "hosted-password-recovery"
          : (session?.user.id ?? "guest")
      }
      value={value}
    >
      <div
        style={{
          display:
            blockWhileCheckingAccount && (!isLoaded || authorityUnresolved) ? "none" : "contents",
        }}
        inert={(blockWhileCheckingAccount && (!isLoaded || authorityUnresolved)) || undefined}
      >
        {children}
      </div>
      <AuthAuthorityGate
        pending={blockWhileCheckingAccount && (!isLoaded || authorityUnresolved)}
        phonePendingSurface={phonePendingSurface}
        pendingSurface={pendingSurface}
      />
      {authIssue ? (
        <div
          role="alert"
          className="fixed left-1/2 top-4 z-[120] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lg"
        >
          <span>
            {authIssue === "configuration_unavailable"
              ? "Sign-in is temporarily unavailable because authentication is not configured."
              : "KovaGPT could not verify your session. Your browser data was not changed."}
          </span>
          <Button
            data-ui-reference="chatgpt.auth.session.action"
            variant="outline"
            type="button"
            className="shrink-0  border border-border px-2.5  font-medium hover:bg-accent"
            onClick={() => window.location.reload()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      <DeferredAuthDialog
        open={isLoaded && dialog.open && !authorityUnresolved}
        mode={dialog.mode}
        returnFocusTarget={authReturnFocusRef.current}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
      <PendingChallenge
        key={pendingMfaSession?.user.id ?? "no-mfa-owner"}
        open={Boolean(pendingMfaSession) && !authorityUnresolved}
        session={pendingMfaSession}
        onVerified={(verifiedSession) => {
          const pending = pendingMfaSessionRef.current;
          if (
            pending &&
            pending.user.id === verifiedSession.user.id &&
            pending.access_token === pendingMfaSession?.access_token
          )
            void acceptSession(verifiedSession);
        }}
        onCancel={() => {
          const pending = pendingMfaSessionRef.current;
          if (
            pending &&
            pending.user.id === pendingMfaSession?.user.id &&
            pending.access_token === pendingMfaSession.access_token
          ) {
            const stillPending = () =>
              pendingMfaSessionRef.current?.user.id === pending.user.id &&
              pendingMfaSessionRef.current.access_token === pending.access_token;
            void (async () => {
              try {
                const context = await resolveLegacyAuthContext();
                if (!stillPending()) return;
                const removed = await cancelLegacyAuthMfa(context, {
                  ownerId: pending.user.id,
                  access_token: pending.access_token,
                });
                // The normal hosted listener owns cleanup after exact removal.
                // If authority already changed, hydrate that current session
                // instead of signing it out through an old dialog callback.
                if (!removed && stillPending()) {
                  const result = await context.auth.getSession();
                  context.assertCurrent();
                  if (result.error) throw result.error;
                  if (stillPending()) void acceptSession(result.data.session);
                }
              } catch {
                if (!stillPending()) return;
                setPendingMfaSession(null);
                setAuthIssue("temporarily_unavailable");
                setIsLoaded(false);
              }
            })();
          }
        }}
      />
    </Ctx.Provider>
  );
}

export function ClerkProvider(props: AuthProviderProps) {
  const mode = browserKovaAuthMode();
  if (mode === "supabase") return <SupabaseClerkProvider {...props} />;
  return <KovaClerkProvider allowLegacyFallback={mode === "dual"} {...props} />;
}

function useAuthCtx(): AuthCtx {
  const ctx = useContext(Ctx);
  if (ctx) return ctx;
  // Safe fallback for SSR / out-of-provider usage.
  return {
    session: null,
    user: null,
    isLoaded: false,
    authIssue: null,
    openAuth: () => {},
    signOut: async () => {},
  };
}

// ---- Hook compat surface --------------------------------------------------

type UserShape = {
  id: string;
  email?: string;
  firstName?: string | null;
  fullName?: string | null;
  imageUrl?: string | null;
  username?: string | null;
  primaryEmailAddress?: {
    emailAddress?: string;
    verification?: { status: "verified" | "unverified" };
  };
  emailAddresses?: Array<{ emailAddress?: string }>;
} | null;

function adaptUser(u: SupabaseUser | null): UserShape {
  if (!u) return null;
  const email = u.email ?? undefined;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const fullName =
    (meta.full_name as string | undefined) ?? (meta.name as string | undefined) ?? null;
  const firstName = fullName ? fullName.split(" ")[0] : null;
  const imageUrl =
    (meta.avatar_url as string | undefined) ?? (meta.picture as string | undefined) ?? null;
  return {
    id: u.id,
    email,
    firstName,
    fullName,
    username:
      (meta.user_name as string | undefined) ??
      (meta.preferred_username as string | undefined) ??
      null,
    imageUrl,
    primaryEmailAddress: email
      ? {
          emailAddress: email,
          verification: { status: u.email_confirmed_at ? "verified" : "unverified" },
        }
      : undefined,
    emailAddresses: email ? [{ emailAddress: email }] : [],
  };
}

export function useUser() {
  const { user, isLoaded, authIssue } = useAuthCtx();
  const adapted = adaptUser(user);
  return { user: adapted, isSignedIn: !!user, isLoaded, authError: authIssue };
}

// Compat with previous `useClerkSafe()?.openUserProfile()` / openSignIn /
// signOut callsites.
export function useClerkSafe() {
  const { openAuth, signOut } = useAuthCtx();
  return {
    openUserProfile: () => openAuth("sign-in"),
    openSignIn: () => openAuth("sign-in"),
    openSignUp: () => openAuth("sign-up"),
    signOut: () => signOut(),
  };
}

// ---- Button / gate components --------------------------------------------

export function SignedIn({ children }: { children: ReactNode }) {
  const { user, isLoaded } = useAuthCtx();
  if (!isLoaded || !user) return null;
  return <>{children}</>;
}

export function SignedOut({ children }: { children: ReactNode }) {
  const { user, isLoaded } = useAuthCtx();
  if (!isLoaded || user) return null;
  return <>{children}</>;
}

function AuthTrigger({
  children,
  variant,
}: {
  children?: ReactNode;
  variant: "sign-in" | "sign-up";
}) {
  const { openAuth } = useAuthCtx();
  const handleClick = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    openAuth(variant);
  };

  if (isValidElement(children)) {
    const child = children as ReactElement<{
      onClick?: (e: MouseEvent<HTMLElement>) => void;
    }>;

    return cloneElement(child, {
      onClick: (e: MouseEvent<HTMLElement>) => {
        child.props.onClick?.(e);
        if (e.defaultPrevented) return;
        handleClick(e);
      },
    });
  }

  return (
    <Button
      data-ui-reference="chatgpt.auth.session.action"
      variant="ghost"
      type="button"
      onClick={handleClick}
    >
      {children ?? (variant === "sign-in" ? "Log in" : "Sign up")}
    </Button>
  );
}

export function SignInButton({ children }: { children?: ReactNode; mode?: "modal" | "redirect" }) {
  return <AuthTrigger variant="sign-in">{children}</AuthTrigger>;
}

export function SignUpButton({ children }: { children?: ReactNode; mode?: "modal" | "redirect" }) {
  return <AuthTrigger variant="sign-up">{children}</AuthTrigger>;
}

// ---- UserButton -----------------------------------------------------------

export function UserButton(_props?: {
  afterSignOutUrl?: string;
  appearance?: { elements?: { avatarBox?: string } };
}) {
  const { user, signOut } = useAuthCtx();
  const adapted = adaptUser(user);
  const avatar = adapted?.imageUrl;
  const label = adapted?.fullName || adapted?.email || "Account";
  const initial = (adapted?.fullName || adapted?.email || "?").trim().charAt(0).toUpperCase();
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!user) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-xs font-medium text-foreground hover:opacity-90"
          aria-label="Account menu"
        >
          {avatar ? (
            <img src={avatar} alt={label} className="h-full w-full object-cover" />
          ) : (
            <span>{initial}</span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="truncate">{label}</DropdownMenuLabel>
          {adapted?.email && adapted.email !== label && (
            <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
              {adapted.email}
            </DropdownMenuLabel>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("kova-open-settings"));
              }
            }}
          >
            <UserIcon className="mr-2 h-4 w-4" /> Profile &amp; settings
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault();
              setConfirmOpen(true);
            }}
          >
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <LogoutConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onConfirm={() => signOut()}
      />
    </>
  );
}
