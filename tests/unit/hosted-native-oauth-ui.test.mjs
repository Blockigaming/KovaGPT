import * as passwordPolicy from "../../src/lib/new-password.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture, text } from "../helpers/kova-react-fixture.mjs";

function fixture(surface, options = {}) {
  const requests = [],
    redirects = [],
    messages = [],
    close = [];
  const props = { open: true, mode: "sign-in", inline: Boolean(options.inline) };
  let search = { email: "owner@example.invalid", mode: "sign-in" };
  const mode = options.mode ?? "supabase";
  const native = (provider, signal) =>
    new Promise((resolve, reject) => {
      requests.push({ provider, signal, resolve, reject });
    });
  const modules = {
    "@/components/PasswordRequirements": { PasswordRequirements: "password-requirements" },
    "@/lib/new-password.mjs": passwordPolicy,
    "@tanstack/react-router": {
      createFileRoute: () => (config) => config,
      redirect() {},
      useNavigate: () => () => {},
      useSearch: () => search,
    },
    "@/components/NovaLogo": { NovaLogo: "logo" },
    "@/components/auth/GoogleIcon": { GoogleIcon: "google" },
    "@/components/auth/AppleSignInButton": { AppleSignInButton: "apple" },
    "@/components/auth/ForgotPasswordDialog": { ForgotPasswordDialog: "forgot" },
    "@/components/auth/ClerkSafe": { useUser: () => ({ isLoaded: true }) },
    "@/components/ui/dialog": {
      Dialog: "dialog",
      DialogContent: "section",
      DialogDescription: "p",
      DialogTitle: "h2",
    },
    "@/lib/hosted-native-oauth": {
      usesNativeHostedOAuth: () => true,
      startNativeHostedOAuth: native,
    },
    "@/lib/google-oauth-browser": {
      isOwnedGoogleConfigured: () => false,
      startGoogleOAuth: async (owned, _next, signal) => {
        assert.equal(owned, false, "these native fixtures must retain hosted authority");
        const result = await native("google", signal);
        return { redirected: false, nativeResult: result.status };
      },
    },
    "@/lib/kova-auth-browser": {
      browserKovaAuthEnabled: () => mode === "dual",
      browserKovaAuthMode: () => mode,
    },
    "@/integrations/supabase/client": {
      supabase: { auth: { signInWithOtp: options.sendLink } },
      resolveLegacyAuthContext: () =>
        assert.fail("native OAuth must not call the web redirect path"),
    },
    "@/integrations/supabase/config": {
      SUPABASE_BROWSER_CONFIG: { url: "https://auth.example.test" },
    },
    "@/lib/oauth-session": {
      rememberPostAuthRedirect() {},
      getSafePostAuthRedirect: () => "/library",
      getOAuthRedirectUri: () => "https://kovagpt.com/~oauth/callback",
      getEmailAuthRedirectUri: () => "https://kovagpt.com/~oauth/callback",
      peekPostAuthRedirect: () => "/library",
    },
    "@/lib/hosted-github-login-redirect.mjs": {
      validateHostedGitHubLoginRedirect: () =>
        assert.fail("native must not navigate WKWebView to provider OAuth"),
    },
    "@/hooks/useAuthProviders": {
      useAuthProviders: () => ({ resolved: true, google: true, github: true }),
    },
    "@/lib/auth-providers": { GOOGLE_UNCONFIGURED_MESSAGE: "Unavailable" },
    "@/lib/kova-auth-passkey-browser": {},
    "@/lib/passkey-support": { browserSupportsPasskeys: () => false },
    "@/lib/auth-retry-delay.mjs": {},
    "@/lib/utils": { cn: (...values) => values.filter(Boolean).join(" ") },
    "@/assets/plugins/github.svg": { default: "github.svg" },
    sonner: {
      toast: {
        error: (message) => {
          messages.push(message);
          return messages.length;
        },
        success() {},
        dismiss() {},
      },
    },
  };
  const f = reactFixture(
    surface === "dialog" ? "src/components/auth/AuthDialog.tsx" : "src/routes/auth.tsx",
    (exports) =>
      surface === "dialog"
        ? () =>
            exports.AuthDialog({
              ...props,
              onOpenChange: (open) => {
                props.open = open;
                close.push(open);
              },
            })
        : exports.Route.component,
    {
      modules,
      globals: {
        AbortController,
        AbortSignal,
        setInterval,
        clearInterval,
        setTimeout,
        clearTimeout,
        requestAnimationFrame: () => 0,
        cancelAnimationFrame() {},
        window: {
          addEventListener() {},
          removeEventListener() {},
          location: {
            replace: (url) => redirects.push(url),
            assign: () => assert.fail("native login must not leave the app for a hosted redirect"),
          },
        },
        console: { error() {} },
      },
    },
  );
  return {
    f,
    requests,
    redirects,
    messages,
    close,
    props,
    search: (next) => {
      search = { ...search, ...next };
    },
    button: (provider) =>
      f.find("button", (node) => text(node).includes(provider === "github" ? "GitHub" : "Google")),
  };
}

for (const surface of ["dialog", "page"])
  for (const provider of ["google", "github"]) {
    test(`${surface} ${provider} serializes taps and cancellation releases its loading guard`, async () => {
      const x = fixture(surface);
      await x.f.flush();
      const button = x.button(provider);
      button.props.onClick();
      button.props.onClick();
      await x.f.flush();
      assert.equal(x.requests.length, 1);
      assert.equal(x.requests[0].provider, provider);
      assert.ok(x.requests[0].signal instanceof AbortSignal);
      assert.equal(x.button(provider).props.disabled, true);
      x.requests[0].resolve({ status: "cancelled" });
      await x.f.flush();
      assert.equal(x.button(provider).props.disabled, false);
      x.button(provider).props.onClick();
      await x.f.flush();
      assert.equal(x.requests.length, 2);
      assert.deepEqual(x.redirects, []);
      assert.deepEqual(x.messages, []);
      x.f.unmount();
      x.requests[1].resolve({ status: "cancelled" });
    });

    test(`${surface} ${provider} adopts through native flow and resumes the remembered app page`, async () => {
      const x = fixture(surface);
      await x.f.flush();
      x.button(provider).props.onClick();
      x.requests[0].resolve({ status: "signed-in" });
      await x.f.flush();
      assert.deepEqual(x.redirects, ["/library"]);
      assert.deepEqual(x.messages, []);
      if (surface === "dialog") assert.deepEqual(x.close, [false]);
      x.f.unmount();
    });

    test(`${surface} ${provider} ignores late success or failure after leaving its sign-in context`, async () => {
      for (const fail of [false, true]) {
        const x = fixture(surface);
        await x.f.flush();
        x.button(provider).props.onClick();
        x.f.unmount();
        assert.equal(x.requests[0].signal.aborted, true);
        if (fail) x.requests[0].reject(new Error("delayed failure"));
        else x.requests[0].resolve({ status: "signed-in" });
        await Promise.resolve();
        await Promise.resolve();
        assert.deepEqual(x.redirects, []);
        assert.deepEqual(x.messages, []);
      }
    });
  }

for (const surface of ["dialog", "page"])
  test(`${surface} existing Google remains a hosted native flow in dual mode`, async () => {
    const x = fixture(surface, { mode: "dual" });
    await x.f.flush();
    x.button("google").props.onClick();
    assert.equal(x.requests.length, 1);
    assert.equal(x.requests[0].provider, "google");
    x.requests[0].resolve({ status: "cancelled" });
    await x.f.flush();
    assert.equal(x.button("google").props.disabled, false);
    x.f.unmount();
  });

test("closing and reopening the dialog cancels the prior sheet without releasing a newer attempt", async () => {
  const x = fixture("dialog");
  await x.f.flush();
  x.button("github").props.onClick();
  x.props.open = false;
  await x.f.flush();
  assert.equal(x.requests[0].signal.aborted, true);
  x.props.open = true;
  await x.f.flush();
  x.button("github").props.onClick();
  assert.equal(x.requests.length, 2);
  x.requests[0].resolve({ status: "signed-in" });
  await x.f.flush();
  assert.deepEqual(x.redirects, []);
  assert.equal(x.button("github").props.disabled, true);
  x.requests[1].resolve({ status: "cancelled" });
  await x.f.flush();
  assert.equal(x.button("github").props.disabled, false);
  x.f.unmount();
});

test("changing the account page mode aborts its native attempt and preserves a later retry", async () => {
  const x = fixture("page");
  await x.f.flush();
  x.button("github").props.onClick();
  x.search({ mode: "sign-up" });
  await x.f.flush();
  assert.equal(x.requests[0].signal.aborted, true);
  x.button("github").props.onClick();
  assert.equal(x.requests.length, 2);
  x.requests[0].reject(new Error("old failure"));
  await x.f.flush();
  assert.deepEqual(x.messages, []);
  assert.equal(x.button("github").props.disabled, true);
  x.requests[1].resolve({ status: "cancelled" });
  await x.f.flush();
  assert.equal(x.button("github").props.disabled, false);
  x.f.unmount();
});

test("an external dialog mode change cancels the pending native sheet", async () => {
  const x = fixture("dialog", { inline: true });
  await x.f.flush();
  x.button("github").props.onClick();
  x.props.mode = "sign-up";
  await x.f.flush();
  assert.equal(x.requests[0].signal.aborted, true);
  x.requests[0].resolve({ status: "signed-in" });
  await x.f.flush();
  assert.deepEqual(x.redirects, []);
  assert.equal(x.button("github").props.disabled, false);
  x.f.unmount();
});

for (const mode of ["sign-in", "sign-up"]) {
  test(`Supabase ${mode} entry requests one verified link without an account lookup`, async () => {
    const sent = [];
    const x = fixture("dialog", {
      inline: true,
      sendLink: async (request) => {
        sent.push(request);
        return { error: null };
      },
    });
    try {
      x.props.mode = mode;
      await x.f.flush();
      x.f.find("input", () => true).props.onChange({ target: { value: "Owner@Example.test" } });
      await x.f.flush();
      const form = x.f.find("form", () => true);
      form.props.onSubmit({ preventDefault() {} });
      form.props.onSubmit({ preventDefault() {} });
      await x.f.flush();
      assert.equal(sent.length, 1);
      assert.equal(sent[0].email, "owner@example.test");
      assert.equal(sent[0].options.shouldCreateUser, true);
      assert.equal(sent[0].options.emailRedirectTo, "https://kovagpt.com/~oauth/callback");
      assert.match(text(x.f.find("p", (node) => node.props.role === "status")), /Check/);
      assert.deepEqual(x.redirects, []);
    } finally {
      x.f.unmount();
    }
  });
}
