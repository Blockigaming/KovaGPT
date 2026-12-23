import { validateHostedGitHubLoginRedirect } from "../../src/lib/hosted-github-login-redirect.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";

async function verifyCallbackReplay(explicitRedirect) {
  const timers = new Map(),
    calls = [],
    redirects = [];
  let counter = 0;
  let remembered = "/enterprise-sales?proposal=fixture";
  const f = reactFixture("src/routes/~oauth.callback.tsx", (e) => e.Route.component, {
    globals: {
      AbortController,
      window: {
        setTimeout(fn, delay) {
          const id = ++counter;
          timers.set(id, { fn, delay });
          return id;
        },
        clearTimeout(id) {
          timers.delete(id);
        },
        location: { replace: (next) => redirects.push(next) },
      },
    },
    modules: {
      "@tanstack/react-router": { createFileRoute: () => (route) => route },
      "@/components/NovaLogo": { NovaLogo: "logo" },
      "@/lib/hosted-github-login-redirect.mjs": { validateHostedGitHubLoginRedirect },
      "@/lib/oauth-session": {
        getCallbackPostAuthRedirect: () => explicitRedirect,
        peekPostAuthRedirect: () => remembered,
        completeOAuthSessionFromUrl: async (_source, signal) => {
          signal.throwIfAborted();
          calls.push("exchange");
          remembered = "/"; // Account cleanup removes transitional storage after sign-in.
          return { user: { id: "owner" } };
        },
        clearOAuthResponseFromUrl: () => calls.push("scrub"),
        getSafePostAuthRedirect: (value) => value ?? remembered,
      },
    },
  });
  await f.flush();
  assert.deepEqual(calls, [], "no synchronous consumption during the first mount");
  f.replayEffects();
  for (const [id, timer] of [...timers]) {
    if (timer.delay === 0) {
      timers.delete(id);
      timer.fn();
    }
  }
  await f.flush();
  assert.deepEqual(calls, ["exchange", "scrub"]);
  assert.deepEqual(redirects, [explicitRedirect ?? "/enterprise-sales?proposal=fixture"]);
  f.unmount();
  assert.equal(timers.size, 0);
}

test("OAuth effect replay preserves a stored proposal after account cleanup", async () => {
  await verifyCallbackReplay(null);
});

test("OAuth effect replay gives the explicit callback destination priority", async () => {
  await verifyCallbackReplay("/settings");
});

function dialogFixture({ mode = "dual", github = true, rejected = false, inline = false } = {}) {
  const calls = [],
    redirects = [];
  const f = reactFixture(
    "src/components/auth/AuthDialog.tsx",
    (e) => () =>
      e.AuthDialog({
        open: true,
        mode: "sign-in",
        inline,
        onOpenChange() {},
      }),
    {
      globals: {
        window: {
          addEventListener() {},
          removeEventListener() {},
          location: { assign: (url) => redirects.push(url) },
        },
      },
      modules: {
        "@/components/ui/dialog": {
          Dialog: "dialog",
          DialogContent: "section",
          DialogDescription: "p",
          DialogTitle: "h2",
        },
        "@tanstack/react-router": { useNavigate: () => () => {} },
        "@/components/auth/GoogleIcon": { GoogleIcon: "google-icon" },
        "@/components/auth/AppleSignInButton": { AppleSignInButton: "apple-sign-in" },
        "@/lib/hosted-native-oauth": { usesNativeHostedOAuth: () => false },
        "@/lib/google-oauth-browser": {},
        "@/components/NovaLogo": { NovaLogo: "logo" },
        "@/integrations/supabase/config": {
          SUPABASE_BROWSER_CONFIG: { url: "https://auth.example.test" },
        },
        "@/lib/hosted-github-login-redirect.mjs": { validateHostedGitHubLoginRedirect },
        "@/integrations/supabase/client": {
          supabase: {},
          resolveLegacyAuthContext: async () => {
            if (rejected) throw new Error("hosted_auth_unavailable");
            return {
              assertCurrent() {},
              auth: {
                signInWithOAuth: async (input) => {
                  calls.push(input);
                  return {
                    data: { url: "https://auth.example.test/auth/v1/authorize?provider=github" },
                    error: null,
                  };
                },
              },
            };
          },
        },
        "@/lib/oauth-session": {
          rememberPostAuthRedirect() {},
          getOAuthRedirectUri: () => "https://kovagpt.com/~oauth/callback",
          getEmailAuthRedirectUri: () => "https://kovagpt.com/~oauth/callback",
        },
        "@/hooks/useAuthProviders": {
          useAuthProviders: () => ({ resolved: true, github, google: true }),
        },
        "@/lib/auth-providers": { GOOGLE_UNCONFIGURED_MESSAGE: "Unavailable" },
        "@/assets/plugins/github.svg": { default: "github.svg" },
        "@/lib/utils": { cn: (...values) => values.filter(Boolean).join(" ") },
        "@/lib/kova-auth-browser": {
          browserKovaAuthEnabled: () => mode !== "supabase",
          browserKovaAuthMode: () => mode,
          browserKovaAuthOrigin: () => "https://kovagpt.com",
        },
      },
    },
  );
  return { f, calls, redirects };
}

for (const inline of [false, true])
  test(`GitHub starts with resolved public config and no VITE override (inline=${inline})`, async () => {
    const { f, calls, redirects } = dialogFixture({ inline });
    await f.flush();
    assert.ok(!f.text().includes("passkey"));
    await f.click("Continue with GitHub");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].provider, "github");
    assert.equal(calls[0].options.redirectTo, "https://kovagpt.com/~oauth/callback");
    assert.equal(calls[0].options.skipBrowserRedirect, true);
    assert.deepEqual(redirects, ["https://auth.example.test/auth/v1/authorize?provider=github"]);
  });

for (const options of [{ github: false }, { mode: "kova" }])
  test(`GitHub stays disabled when unavailable: ${JSON.stringify(options)}`, async () => {
    const { f, calls, redirects } = dialogFixture(options);
    await f.flush();
    const button = f.find("button", (n) => n.props["aria-describedby"] === "github-sign-in-status");
    assert.equal(button.props.disabled, true);
    await button.props.onClick();
    assert.equal(calls.length, 0);
    assert.equal(redirects.length, 0);
  });

test("GitHub cannot bypass a rejected owned session", async () => {
  const { f, calls, redirects } = dialogFixture({ rejected: true });
  await f.flush();
  await f.click("Continue with GitHub");
  assert.equal(calls.length, 0);
  assert.equal(redirects.length, 0);
  assert.equal(f.messages[0][0], "error");
});
