import { createFileRoute, redirect, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { AppleSignInButton } from "@/components/auth/AppleSignInButton";
import { NovaLogo } from "@/components/NovaLogo";
import { ForgotPasswordDialog } from "@/components/auth/ForgotPasswordDialog";
import { HostedPhoneSignIn } from "@/components/auth/HostedPhoneSignIn";
import { hostedPhoneEnabled } from "@/lib/hosted-phone-auth";
import { useHostedAuthCaptcha } from "@/components/auth/useHostedAuthCaptcha";
import { resolveLegacyAuthContext, supabase } from "@/integrations/supabase/client";
import {
  getEmailAuthRedirectUri,
  getOAuthRedirectUri,
  getSafePostAuthRedirect,
  peekPostAuthRedirect,
  rememberPostAuthRedirect,
} from "@/lib/oauth-session";
import {
  browserKovaAuthEnabled,
  browserKovaAuthMode,
  kovaPublicAuthJson,
} from "@/lib/kova-auth-browser";
import { signInWithKovaPasskey } from "@/lib/kova-auth-passkey-browser";
import { browserSupportsPasskeys } from "@/lib/passkey-support";
import { cn } from "@/lib/utils";
import { authRetryDelay } from "@/lib/auth-retry-delay.mjs";
import { useUser } from "@/components/auth/ClerkSafe";
import { isOwnedGoogleConfigured, startGoogleOAuth } from "@/lib/google-oauth-browser";
import { isPublicThinkingAuthReturn } from "@/lib/public-model-launch.mjs";
import { useAuthProviders } from "@/hooks/useAuthProviders";
import githubLogo from "@/assets/plugins/github.svg";
import { validateHostedGitHubLoginRedirect } from "@/lib/hosted-github-login-redirect.mjs";
import { SUPABASE_BROWSER_CONFIG } from "@/integrations/supabase/config";
import { BREACHED_PASSWORD_MESSAGE } from "@/lib/breached-password.mjs";
import { checkPasswordAgainstBreaches } from "@/lib/breached-password-client";
import { startNativeHostedOAuth, usesNativeHostedOAuth } from "@/lib/hosted-native-oauth";

type AuthSearch = {
  email?: string;
  mode?: "sign-in" | "sign-up";
  googleMfa?: boolean;
  returnTo?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    email: typeof search.email === "string" ? search.email.trim() : undefined,
    mode: search.mode === "sign-up" ? "sign-up" : "sign-in",
    googleMfa: search.google_mfa === "1",
    returnTo:
      typeof search.return_to === "string"
        ? search.return_to
        : isPublicThinkingAuthReturn(search.returnTo)
          ? search.returnTo
          : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (search.email && isValidEmail(search.email)) return;
    throw redirect({
      href: `/?${search.mode === "sign-up" ? "sign-up" : "sign-in"}=1`,
      replace: true,
      reloadDocument: true,
      statusCode: 302,
    });
  },
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "KovaGPT Account" },
      {
        name: "description",
        content: "Sign in or create your KovaGPT account securely.",
      },
      { property: "og:title", content: "KovaGPT Account" },
      {
        property: "og:description",
        content: "Sign in or create your KovaGPT account securely.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

const RESEND_COOLDOWN_SECONDS = 45;

function isValidEmail(value: string) {
  const normalized = value.trim();
  return (
    normalized.length >= 1 &&
    normalized.length <= 320 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  );
}

function AuthPage() {
  const search = useSearch({ from: "/auth" });
  const navigate = useNavigate();
  const isSignUp = search.mode === "sign-up";
  const thinkingReturn = isPublicThinkingAuthReturn(search.returnTo) ? search.returnTo : undefined;
  const finishSignIn = () => window.location.replace(getSafePostAuthRedirect(thinkingReturn));
  const continueAfterVerification = () => {
    if (thinkingReturn) {
      window.location.replace(`/login?return_to=${encodeURIComponent(thinkingReturn)}`);
      return;
    }
    void navigate({ to: "/" });
  };
  const useKovaAuth = browserKovaAuthEnabled();
  const providers = useAuthProviders();
  const captcha = useHostedAuthCaptcha();
  const { cancel: cancelCaptcha } = captcha;
  const { isLoaded } = useUser();
  const authMode = browserKovaAuthMode();
  const githubAvailable =
    browserKovaAuthMode() !== "kova" && providers.resolved && providers.github;
  const googleAvailable = useKovaAuth
    ? isOwnedGoogleConfigured()
    : providers.resolved && providers.google;
  const existingGoogleAvailable =
    authMode === "dual" && !isSignUp && providers.resolved && providers.google;
  const minimumPasswordLength = useKovaAuth ? 12 : 6;

  const [email, setEmail] = useState(search.email ?? "");
  const [editingEmail, setEditingEmail] = useState(!search.email);
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState<"google" | "existing" | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [magicSent, setMagicSent] = useState(false);
  const [magicEmail, setMagicEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaMethod, setMfaMethod] = useState<"totp" | "recovery">("totp");
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const nativeOAuthRequest = useRef<AbortController | null>(null);
  const initialFocusDone = useRef(false);
  useEffect(
    () => () => {
      const request = nativeOAuthRequest.current;
      nativeOAuthRequest.current = null;
      if (request) {
        request.abort();
        submittingRef.current = false;
        setLoading(false);
        setGoogleLoading(null);
        setGithubLoading(false);
      }
    },
    [email, search.email, search.mode, forgotOpen, magicSent],
  );
  useEffect(() => {
    if (!isLoaded || initialFocusDone.current) return;
    let frame = 0;
    const focus = () => {
      frame = requestAnimationFrame(() => {
        if (document.querySelector('dialog[aria-label="Checking account"][open]')) return;
        const target = search.email ? passwordInputRef.current : emailInputRef.current;
        if (!target || initialFocusDone.current) return;
        target.focus({ preventScroll: true });
        initialFocusDone.current = true;
      });
    };
    focus();
    window.addEventListener("kova-auth-surface-ready", focus);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("kova-auth-surface-ready", focus);
    };
  }, [isLoaded, search.email]);
  const authFeedbackRef = useRef<{
    toastId?: string | number;
    field?: "password";
    revision: number;
    active: boolean;
  }>({ revision: 0, active: true });

  useEffect(() => {
    const feedback = authFeedbackRef.current;
    feedback.active = true;
    return () => {
      // A pending request must not restore account feedback after leaving its context.
      feedback.active = false;
      feedback.revision += 1;
      cancelCaptcha();
      if (feedback.toastId !== undefined) toast.dismiss(feedback.toastId);
      feedback.toastId = undefined;
      feedback.field = undefined;
    };
  }, [
    email,
    search.email,
    search.mode,
    search.googleMfa,
    mfaMethod,
    mfaChallengeToken,
    magicSent,
    forgotOpen,
    cancelCaptcha,
  ]);

  const clearAuthError = () => {
    const feedback = authFeedbackRef.current;
    feedback.revision += 1;
    if (feedback.toastId !== undefined) toast.dismiss(feedback.toastId);
    // Sonner queues dismissals; do not let an old dismissal remove a fast retry's error.
    feedback.toastId = undefined;
    feedback.field = undefined;
  };
  const showAuthError = (message: string, revision?: number, field?: "password") => {
    const feedback = authFeedbackRef.current;
    if (!feedback.active || (revision !== undefined && revision !== feedback.revision)) return;
    // Synchronous validation replaces the previous attempt, just like an accepted retry.
    if (revision === undefined) feedback.revision += 1;
    feedback.field = field;
    feedback.toastId = toast.error(message, {
      id: feedback.toastId,
      duration: Infinity,
      closeButton: true,
      onDismiss: (dismissed) => {
        if (feedback.toastId === dismissed.id) {
          feedback.toastId = undefined;
          feedback.field = undefined;
        }
      },
    });
  };

  useEffect(() => {
    setPasskeySupported(browserSupportsPasskeys());
  }, []);

  useEffect(() => {
    setEmail(search.email ?? "");
    setEditingEmail(!search.email);
    setEmailTouched(false);
    setPasswordTouched(false);
    setMfaChallengeToken(null);
    setMfaCode("");
    setMfaMethod("totp");
    setMagicSent(false);
    setMagicEmail("");
    setEmailCode("");
    setCooldown(0);
  }, [search.email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const showPasskey =
    !isSignUp && passkeySupported && (useKovaAuth || (providers.resolved && providers.passkeys));
  const showPhone = !isSignUp && providers.phone === true && hostedPhoneEnabled(providers);
  const hasAlternativeSignIn =
    googleAvailable || existingGoogleAvailable || githubAvailable || showPasskey || showPhone;
  const emailValid = isValidEmail(email);
  const hasMfaChallenge = Boolean(mfaChallengeToken) || search.googleMfa === true;
  const showEmailError = editingEmail && emailTouched && !emailValid;
  const showPasswordError = passwordTouched && password.length < minimumPasswordLength;

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const request = nativeOAuthRequest.current;
      nativeOAuthRequest.current = null;
      request?.abort();
      submittingRef.current = false;
      setLoading(false);
      setGoogleLoading(null);
      setGithubLoading(false);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  const guard = () => {
    if (submittingRef.current || githubLoading) return false;
    clearAuthError();
    submittingRef.current = true;
    setLoading(true);
    return true;
  };
  const release = () => {
    submittingRef.current = false;
    setLoading(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setEmailTouched(true);
    setPasswordTouched(true);
    if (!emailValid) {
      showAuthError("Please enter a valid email address.");
      return;
    }
    if (password.length < minimumPasswordLength) {
      showAuthError(
        `Password must be at least ${minimumPasswordLength} characters.`,
        undefined,
        "password",
      );
      return;
    }
    if (!guard()) return;
    const feedbackRevision = authFeedbackRef.current.revision;
    const normalizedEmail = email.trim().toLowerCase();
    try {
      if (isSignUp) {
        const breach = await checkPasswordAgainstBreaches(password);
        if (breach.status === "breached") {
          showAuthError(BREACHED_PASSWORD_MESSAGE, feedbackRevision, "password");
          return;
        }
      }
      if (useKovaAuth) {
        const response = await kovaPublicAuthJson(
          isSignUp ? "/api/auth/signup" : "/api/auth/login",
          {
            email: normalizedEmail,
            password,
            ...(isSignUp && fullName.trim() ? { displayName: fullName.trim() } : {}),
            ...(isSignUp && thinkingReturn ? { return_to: thinkingReturn } : {}),
          },
        );
        const payload = (await response.json().catch(() => ({}))) as {
          error?: unknown;
          mfaRequired?: unknown;
          challengeToken?: unknown;
        };
        if (!response.ok) {
          showAuthError(
            typeof payload.error === "string"
              ? payload.error
              : "Authentication could not be completed. Please try again.",
            feedbackRevision,
          );
          return;
        }
        if (isSignUp) {
          toast.success("If this address can be registered, check your inbox to continue.");
          continueAfterVerification();
          return;
        }
        if (payload.mfaRequired === true && typeof payload.challengeToken === "string") {
          setMfaChallengeToken(payload.challengeToken);
          setMfaCode("");
          setMfaMethod("totp");
          return;
        }
        toast.success("Welcome back.");
        finishSignIn();
        return;
      }
      const captchaToken = captcha.required ? await captcha.request() : undefined;
      if (!authFeedbackRef.current.active || authFeedbackRef.current.revision !== feedbackRevision)
        return;
      if (isSignUp) {
        const metadata: Record<string, string> = {};
        if (fullName.trim()) metadata.full_name = fullName.trim();
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: getEmailAuthRedirectUri(thinkingReturn),
            data: metadata,
            captchaToken,
          },
        });
        if (error) throw error;
        if (data.session) {
          toast.success("Welcome to KovaGPT.");
          finishSignIn();
          return;
        }
        toast.success("If this address can be registered, check your inbox to continue.");
        continueAfterVerification();
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
        ...(captchaToken ? { options: { captchaToken } } : {}),
      });
      if (error) {
        console.error("[KovaAuth] Password authentication was rejected", {
          error: error.name || "auth_error",
        });
        showAuthError("That email and password could not be verified.", feedbackRevision);
        return;
      }
      toast.success("Welcome back.");
      finishSignIn();
    } catch (err) {
      console.error("[KovaAuth] Email authentication failed", {
        error: err instanceof Error ? err.name : "unknown_error",
      });
      showAuthError("Authentication could not be completed. Please try again.", feedbackRevision);
    } finally {
      release();
    }
  };

  const submitMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    const mfaInputValid = mfaMethod === "totp" ? /^\d{6}$/u.test(mfaCode) : mfaCode.length > 0;
    if (!hasMfaChallenge || !mfaInputValid || !guard()) return;
    const feedbackRevision = authFeedbackRef.current.revision;
    try {
      const response = await kovaPublicAuthJson("/api/auth/login", {
        ...(search.googleMfa ? { googleMfa: true } : { challengeToken: mfaChallengeToken }),
        ...(mfaMethod === "totp" ? { code: mfaCode } : { recoveryCode: mfaCode }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: unknown };
      if (!response.ok) {
        showAuthError(
          typeof payload.error === "string"
            ? payload.error
            : "Two-factor verification could not be completed.",
          feedbackRevision,
        );
        return;
      }
      toast.success("Welcome back.");
      window.location.replace(
        getSafePostAuthRedirect(search.googleMfa ? search.returnTo : thinkingReturn),
      );
    } catch (error) {
      console.error("[KovaAuth] MFA authentication failed", {
        error: error instanceof Error ? error.name : "unknown_error",
      });
      showAuthError("Two-factor verification could not be completed.", feedbackRevision);
    } finally {
      release();
    }
  };

  const submitGoogle = async (existing = false) => {
    if (githubLoading || hasMfaChallenge || magicSent) return;
    if (!(existing ? existingGoogleAvailable : googleAvailable) || !guard()) return;
    setGoogleLoading(existing ? "existing" : "google");
    const request =
      (existing || !useKovaAuth) && usesNativeHostedOAuth() ? new AbortController() : null;
    if (request) nativeOAuthRequest.current = request;
    const current = () =>
      !request || (nativeOAuthRequest.current === request && !request.signal.aborted);
    let redirecting = false;
    try {
      if (existing) {
        if (request) {
          rememberPostAuthRedirect();
          const result = await startNativeHostedOAuth("google", request.signal);
          if (current() && result.status === "signed-in") finishSignIn();
          return;
        }
        const context = await resolveLegacyAuthContext();
        context.assertCurrent();
        const { data, error } = await context.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: getOAuthRedirectUri(), skipBrowserRedirect: true },
        });
        context.assertCurrent();
        if (error || !data?.url) throw new Error("hosted_google_redirect_missing");
        window.location.assign(data.url);
        redirecting = true;
      } else {
        const result = await startGoogleOAuth(
          useKovaAuth,
          useKovaAuth ? (thinkingReturn ?? peekPostAuthRedirect()) : undefined,
          request?.signal,
        );
        if (!current()) return;
        if ("nativeResult" in result && result.nativeResult) {
          if (result.nativeResult === "signed-in") finishSignIn();
          return;
        }
        if (!result.redirected) throw new Error("google_redirect_missing");
        redirecting = true;
      }
    } catch (error) {
      if (current() && !(error instanceof Error && error.name === "AbortError"))
        showAuthError("Google sign in could not start. Please try again.");
    } finally {
      if ((!request || nativeOAuthRequest.current === request) && !redirecting) {
        if (request) nativeOAuthRequest.current = null;
        setGoogleLoading(null);
        release();
      }
    }
  };

  const submitGitHub = async () => {
    if (submittingRef.current || loading || githubLoading || !githubAvailable || hasMfaChallenge)
      return;
    submittingRef.current = true;
    clearAuthError();
    setGithubLoading(true);
    const request = usesNativeHostedOAuth() ? new AbortController() : null;
    if (request) nativeOAuthRequest.current = request;
    const current = () =>
      !request || (nativeOAuthRequest.current === request && !request.signal.aborted);
    let redirecting = false;
    try {
      if (request) {
        rememberPostAuthRedirect();
        const result = await startNativeHostedOAuth("github", request.signal);
        if (current() && result.status === "signed-in") finishSignIn();
        return;
      }
      // Hosted GitHub authority is supported only while hosted auth is enabled.
      // Never exchange GitHub connector credentials or forge a Kova-owned session.
      const context = await resolveLegacyAuthContext();
      context.assertCurrent();
      rememberPostAuthRedirect();
      const { data, error } = await context.auth.signInWithOAuth({
        provider: "github",
        options: {
          redirectTo: getOAuthRedirectUri(),
          skipBrowserRedirect: true,
        },
      });
      context.assertCurrent();
      if (error || !data?.url) throw new Error("github_login_unavailable");
      const destination = validateHostedGitHubLoginRedirect(data.url, SUPABASE_BROWSER_CONFIG.url);
      window.location.assign(destination);
      redirecting = true;
    } catch (error) {
      if (current() && !(error instanceof Error && error.name === "AbortError"))
        showAuthError("GitHub sign in could not start. Please try again.");
    } finally {
      if ((!request || nativeOAuthRequest.current === request) && !redirecting) {
        if (request) nativeOAuthRequest.current = null;
        setGithubLoading(false);
        release();
      }
    }
  };

  const submitPasskey = async () => {
    if (!showPasskey || !browserSupportsPasskeys() || !guard()) return;
    const feedbackRevision = authFeedbackRef.current.revision;
    try {
      if (useKovaAuth) {
        await signInWithKovaPasskey();
      } else {
        const context = await resolveLegacyAuthContext();
        context.assertCurrent();
        const captchaToken = captcha.required ? await captcha.request() : undefined;
        context.assertCurrent();
        const { data, error } = captchaToken
          ? await context.auth.signInWithPasskey({ options: { captchaToken } })
          : await context.auth.signInWithPasskey();
        context.assertCurrent();
        if (error || !data.session) throw new Error("hosted_passkey_not_verified");
      }
      setPassword("");
      setMfaCode("");
      setMfaChallengeToken(null);
      setMfaMethod("totp");
      finishSignIn();
    } catch {
      showAuthError("Passkey sign-in was cancelled or could not be completed.", feedbackRevision);
    } finally {
      release();
    }
  };

  const sendMagicLink = async (resend = false) => {
    if (useKovaAuth || !emailValid) {
      showAuthError("Enter a valid email first.");
      return;
    }
    if (cooldown > 0) return;
    if (!guard()) return;
    const feedbackRevision = authFeedbackRef.current.revision;
    try {
      const address = resend ? magicEmail : email.trim().toLowerCase();
      const captchaToken = captcha.required ? await captcha.request() : undefined;
      if (!authFeedbackRef.current.active || authFeedbackRef.current.revision !== feedbackRevision)
        return;
      const { error } = await supabase.auth.signInWithOtp({
        email: address,
        options: {
          emailRedirectTo: getEmailAuthRedirectUri(thinkingReturn),
          shouldCreateUser: isSignUp,
          captchaToken,
        },
      });
      if (error) throw error;
      if (!authFeedbackRef.current.active || authFeedbackRef.current.revision !== feedbackRevision)
        return;
      setMagicEmail(address);
      setEmailCode("");
      setPassword("");
      setShowPassword(false);
      setMagicSent(true);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      if (resend) toast.success("Another email was requested.");
    } catch (err) {
      console.error("[KovaAuth] Magic-link request failed", {
        error: err instanceof Error ? err.name : "unknown_error",
      });
      showAuthError(
        "The sign-in email could not be requested. Please try again.",
        feedbackRevision,
      );
    } finally {
      release();
    }
  };

  // Email links and numeric codes share the hosted provider's single-use OTP
  // challenge. The provider, not this browser, verifies the code and establishes
  // the session; the existing MFA gate still controls access after verification.
  const submitEmailCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (useKovaAuth || !magicSent || !magicEmail || !/^\d{6,10}$/u.test(emailCode) || !guard())
      return;
    const feedbackRevision = authFeedbackRef.current.revision;
    try {
      const context = await resolveLegacyAuthContext();
      context.assertCurrent();
      const { data, error } = await context.auth.verifyOtp({
        email: magicEmail,
        token: emailCode,
        type: "email",
      });
      context.assertCurrent();
      if (error || !data.session) throw new Error("email_code_not_verified");
      if (!authFeedbackRef.current.active || authFeedbackRef.current.revision !== feedbackRevision)
        return;
      setEmailCode("");
      finishSignIn();
    } catch {
      showAuthError(
        "That code could not be verified. Check the email or request a new one.",
        feedbackRevision,
      );
    } finally {
      release();
    }
  };

  const resendVerification = async () => {
    if (!emailValid || cooldown > 0 || !guard()) return;
    const feedbackRevision = authFeedbackRef.current.revision;
    try {
      const response = await kovaPublicAuthJson("/api/auth/verify/resend", {
        email: email.trim().toLowerCase(),
      });
      const retryDelay = authRetryDelay(response.headers.get("Retry-After"));
      if (retryDelay !== null) setCooldown(retryDelay);
      if (!response.ok) throw new Error("verification_unavailable");
      if (retryDelay === null) setCooldown(60);
      toast.success("If verification is available for this address, check your inbox.");
    } catch {
      showAuthError("Verification could not be requested. Please try again.", feedbackRevision);
    } finally {
      release();
    }
  };

  if (phoneOpen && showPhone && !hasMfaChallenge && !magicSent)
    return (
      <main
        id="main-content"
        className="mx-auto flex min-h-screen max-w-[400px] flex-col justify-center gap-5 px-4"
      >
        <h1 className="text-center text-3xl font-medium">Log in with your phone</h1>
        <HostedPhoneSignIn onBack={() => setPhoneOpen(false)} />
      </main>
    );
  return (
    <div
      data-ui-reference="chatgpt-auth-form"
      className="kova-auth-page min-h-screen bg-background"
    >
      <header className="flex h-14 items-center px-4">
        <button
          type="button"
          onClick={() => void navigate({ to: "/" })}
          className="inline-flex h-11 items-center gap-2 rounded-full px-3 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-[400px] flex-col">
        <div className="mb-7 flex flex-col items-center text-center">
          <NovaLogo mark className="mb-6 h-8 w-8 text-foreground" />
          <h1 className="text-[32px] font-medium leading-[38px] tracking-[-0.02em]">
            {hasMfaChallenge
              ? "Two-factor verification"
              : magicSent
                ? "Check your email"
                : isSignUp
                  ? "Create your Kova account"
                  : "Log in to Kova"}
          </h1>
          {hasMfaChallenge ? (
            <p className="mt-3 text-base text-muted-foreground">
              {mfaMethod === "totp"
                ? "Enter the 6-digit code from your authenticator app to finish signing in."
                : "Enter one of the recovery codes you saved when you enabled two-factor authentication."}
            </p>
          ) : null}
          {magicSent ? (
            <p className="mt-3 text-base text-muted-foreground">
              We asked our email provider to send sign-in instructions to {magicEmail}. Open the
              link on this device, or enter the one-time code if your email includes one.
            </p>
          ) : null}
        </div>

        {!hasMfaChallenge && !magicSent && (
          <AppleSignInButton
            disabled={loading || githubLoading}
            onStart={guard}
            onEnd={release}
            className="mb-3"
          />
        )}
        {!hasMfaChallenge && !magicSent && hasAlternativeSignIn && (
          <div className="mb-6 grid gap-3">
            {googleAvailable && (
              <Button
                type="button"
                variant="outline"
                disabled={loading || githubLoading}
                aria-busy={googleLoading === "google"}
                onClick={() => void submitGoogle()}
                className="h-12 w-full gap-3 rounded-full text-base"
              >
                <GoogleIcon />
                {googleLoading === "google" ? "Connecting to Google…" : "Continue with Google"}
              </Button>
            )}
            {existingGoogleAvailable && (
              <Button
                type="button"
                variant="outline"
                disabled={loading || githubLoading}
                aria-busy={googleLoading === "existing"}
                onClick={() => void submitGoogle(true)}
                className="h-12 w-full gap-3 rounded-full text-base"
              >
                <GoogleIcon />
                {googleLoading === "existing"
                  ? "Connecting to Google…"
                  : "Log in with existing Google"}
              </Button>
            )}
            {githubAvailable && (
              <Button
                type="button"
                variant="outline"
                disabled={loading || githubLoading}
                aria-busy={githubLoading}
                onClick={() => void submitGitHub()}
                className="h-12 w-full gap-3 rounded-full text-base"
              >
                <img src={githubLogo} alt="" aria-hidden="true" className="h-5 w-5 dark:invert" />
                {githubLoading ? "Connecting to GitHub…" : "Continue with GitHub"}
              </Button>
            )}
            {showPhone && (
              <Button
                type="button"
                variant="outline"
                disabled={loading || githubLoading}
                onClick={() => {
                  setPassword("");
                  setPhoneOpen(true);
                }}
                className="h-12 w-full rounded-full text-base"
              >
                Continue with phone
              </Button>
            )}
            {showPasskey && (
              <Button
                type="button"
                variant="outline"
                disabled={loading || githubLoading}
                onClick={submitPasskey}
                className="h-12 w-full rounded-full text-base"
              >
                Continue with a passkey
              </Button>
            )}
            <div className="flex items-center gap-3 pt-1 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              or
            </div>
          </div>
        )}
        {hasMfaChallenge ? (
          <form onSubmit={submitMfa} className="space-y-3">
            <Label htmlFor="kova-auth-page-mfa" className="sr-only">
              {mfaMethod === "totp" ? "Authenticator code" : "Recovery code"}
            </Label>
            <Input
              id="kova-auth-page-mfa"
              autoFocus
              autoComplete={mfaMethod === "totp" ? "one-time-code" : "off"}
              inputMode={mfaMethod === "totp" ? "numeric" : "text"}
              aria-label={mfaMethod === "totp" ? "Authenticator code" : "Recovery code"}
              placeholder={mfaMethod === "totp" ? "123456" : "Recovery code"}
              value={mfaCode}
              onChange={(event) =>
                setMfaCode(
                  mfaMethod === "totp"
                    ? event.target.value.replace(/\D/g, "").slice(0, 6)
                    : event.target.value.slice(0, 256),
                )
              }
              disabled={loading}
              spellCheck={false}
              className={cn(
                "h-12 rounded-full text-center font-mono text-lg",
                mfaMethod === "totp" && "tracking-[0.35em]",
              )}
            />
            <Button
              type="submit"
              disabled={
                loading || (mfaMethod === "totp" ? mfaCode.length !== 6 : mfaCode.length === 0)
              }
              className="h-12 w-full rounded-full text-base"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify and sign in"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={loading}
              className="h-12 w-full rounded-full text-sm text-muted-foreground"
              onClick={() => {
                setMfaMethod((method) => (method === "totp" ? "recovery" : "totp"));
                setMfaCode("");
              }}
            >
              {mfaMethod === "totp" ? "Use a recovery code" : "Use an authenticator code"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={loading}
              className="h-12 w-full rounded-full text-sm text-muted-foreground"
              onClick={() => {
                setMfaChallengeToken(null);
                setMfaCode("");
                setMfaMethod("totp");
                setPassword("");
                setPasswordTouched(false);
                setShowPassword(false);
                if (search.googleMfa) void navigate({ to: "/" });
                else window.requestAnimationFrame(() => passwordInputRef.current?.focus());
              }}
            >
              {search.googleMfa ? "Cancel" : "Back to password"}
            </Button>
          </form>
        ) : magicSent ? (
          <div className="space-y-3">
            <form onSubmit={submitEmailCode} className="space-y-3">
              <Label htmlFor="kova-auth-email-code">Email verification code</Label>
              <Input
                id="kova-auth-email-code"
                autoComplete="one-time-code"
                inputMode="numeric"
                value={emailCode}
                onChange={(event) =>
                  setEmailCode(event.target.value.replace(/\D/g, "").slice(0, 10))
                }
                disabled={loading}
                spellCheck={false}
                className="h-12 rounded-full text-center font-mono text-lg"
                placeholder="Enter code"
              />
              <Button
                type="submit"
                disabled={loading || !/^\d{6,10}$/u.test(emailCode)}
                className="h-12 w-full rounded-full text-base"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify email code"}
              </Button>
            </form>
            <Button
              variant="outline"
              disabled={loading || cooldown > 0}
              className="h-12 w-full rounded-full text-base"
              onClick={() => void sendMagicLink(true)}
            >
              {cooldown > 0 ? `Retry in ${cooldown}s (local delay)` : "Resend email"}
            </Button>
            <Button
              variant="ghost"
              className="h-12 w-full rounded-full text-sm text-muted-foreground"
              disabled={loading}
              onClick={() => {
                setMagicSent(false);
                setMagicEmail("");
                setEmailCode("");
                setCooldown(0);
                setEditingEmail(true);
                setEmailTouched(false);
                setPassword("");
                setPasswordTouched(false);
                window.requestAnimationFrame(() => emailInputRef.current?.focus());
              }}
            >
              Use a different email
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="kova-auth-page-email" className="px-1 text-sm leading-5">
                Email address
              </Label>
              <div className="relative">
                <Input
                  ref={emailInputRef}
                  id="kova-auth-page-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  readOnly={!editingEmail}
                  onChange={(event) => setEmail(event.target.value)}
                  onBlur={() => setEmailTouched(true)}
                  maxLength={320}
                  placeholder="Email address"
                  aria-invalid={showEmailError}
                  aria-describedby={showEmailError ? "kova-auth-page-email-error" : undefined}
                  className={cn(
                    "h-12 rounded-full px-4 pr-16 text-base",
                    !editingEmail && "text-muted-foreground",
                  )}
                />
                {!editingEmail ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEmail(true);
                      setEmailTouched(false);
                      window.requestAnimationFrame(() => emailInputRef.current?.focus());
                    }}
                    className="absolute right-1.5 top-1/2 inline-flex h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg px-2 text-sm font-medium text-foreground underline underline-offset-2 transition hover:bg-accent"
                  >
                    Edit
                  </button>
                ) : null}
              </div>
              {showEmailError ? (
                <p id="kova-auth-page-email-error" className="px-1 text-xs text-destructive">
                  Enter a valid email address.
                </p>
              ) : null}
            </div>

            {isSignUp ? (
              <div className="grid gap-2">
                <Label htmlFor="kova-auth-page-name" className="px-1 text-sm leading-5">
                  Name <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="kova-auth-page-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Your name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  maxLength={80}
                  className="h-12 rounded-full px-4 text-base"
                />
              </div>
            ) : null}

            <div className="grid gap-2">
              <Label htmlFor="kova-auth-page-password" className="px-1 text-sm leading-5">
                Password
              </Label>
              <div className="relative">
                <Input
                  ref={passwordInputRef}
                  id="kova-auth-page-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  autoFocus
                  placeholder="Password"
                  value={password}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPassword(value);
                    if (
                      value.length >= minimumPasswordLength &&
                      authFeedbackRef.current.field === "password"
                    ) {
                      clearAuthError();
                    }
                  }}
                  onBlur={() => {
                    if (password.length > 0) setPasswordTouched(true);
                  }}
                  minLength={minimumPasswordLength}
                  maxLength={1024}
                  aria-invalid={showPasswordError}
                  aria-describedby="kova-auth-page-password-requirement"
                  className="h-12 rounded-full px-4 pr-14 text-base"
                />
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setShowPassword((value) => !value);
                    passwordInputRef.current?.focus();
                  }}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p
                id="kova-auth-page-password-requirement"
                className={cn(
                  "px-1 text-xs",
                  showPasswordError ? "text-destructive" : "text-muted-foreground",
                )}
              >
                Use at least {minimumPasswordLength} characters.
              </p>
            </div>

            {!isSignUp ? (
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="inline-flex min-h-11 w-fit items-center rounded-lg px-1 text-sm font-medium text-foreground underline underline-offset-2"
              >
                Forgot password?
              </button>
            ) : null}

            <Button
              type="submit"
              disabled={loading || !emailValid || password.length < minimumPasswordLength}
              className="h-12 w-full rounded-full text-base font-medium"
            >
              {loading && !googleLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSignUp ? "Create account" : "Log in"}
            </Button>

            {useKovaAuth ? (
              <button
                type="button"
                onClick={() => void resendVerification()}
                disabled={loading || !emailValid || cooldown > 0}
                className="h-12 w-full rounded-full text-sm text-muted-foreground transition hover:text-foreground"
              >
                {cooldown > 0 ? `Retry in ${cooldown}s (local delay)` : "Resend verification email"}
              </button>
            ) : null}
            {!useKovaAuth ? (
              <button
                type="button"
                onClick={() => void sendMagicLink(false)}
                disabled={loading || !emailValid}
                className="h-12 w-full rounded-full text-sm text-muted-foreground transition hover:text-foreground"
              >
                Email me a code or link
              </button>
            ) : null}
          </form>
        )}
        {captcha.challenge}
        <nav
          aria-label="Account policies"
          className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
        >
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            aria-label="Terms of Service (opens in a new tab)"
          >
            Terms of Service
          </a>
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            aria-label="Privacy Policy (opens in a new tab)"
          >
            Privacy Policy
          </a>
        </nav>
      </main>

      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} initialEmail={email} />
    </div>
  );
}
