import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";

const compiled = ts.transpileModule(
  readFileSync("src/lib/hosted-phone-auth.ts", "utf8").replaceAll("import.meta.env", "TEST_ENV"),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
).outputText;
const number = "+15550101234";
const user = {
  id: "owner",
  email: "test@example.invalid",
  email_confirmed_at: "2026-12-26",
  phone: "15550101234",
  phone_confirmed_at: "2026-12-26",
  factors: [],
};
const session = {
  user,
  access_token: "fake-access",
  refresh_token: "fake-refresh",
  expires_at: Date.now() / 1000 + 600,
};

function fixture({
  mode = "supabase",
  enabled = true,
  association = false,
  captchaConfigured = true,
  resultUser = user,
  current = session,
  fresh = true,
  aal = "aal2",
  verifiedUser = { ...user, phone: "", phone_confirmed_at: null },
  method = "password",
  sub = user.id,
  switchOnVerify = false,
  pendingNumber = number.slice(1),
} = {}) {
  const events = [];
  const exports = {};
  const state = { current, verifiedUser };
  const context = {
    assertCurrent: () => {
      if (mode !== "supabase") throw new Error("invalid_mode");
    },
    auth: {
      getSession: async () => ({ data: { session: state.current }, error: null }),
      getUser: async () => ({ data: { user: state.verifiedUser }, error: null }),
      getClaims: async () => ({
        data: {
          claims: {
            sub,
            amr: [{ method, timestamp: Date.now() / 1000 - (fresh ? 10 : 700) }],
            aal,
          },
        },
        error: null,
      }),
    },
  };
  const isolated = {
    signInWithOtp: async (params) => {
      events.push(["otp", params]);
      return { error: null };
    },
    verifyOtp: async (params) => {
      events.push(["verify", params]);
      if (switchOnVerify) state.current = session;
      return { data: { user: resultUser, session: { ...session, user: resultUser } }, error: null };
    },
    setSession: async () => ({ data: { session }, error: null }),
    updateUser: async (params) => {
      events.push(["update", params]);
      state.verifiedUser = { ...state.verifiedUser, new_phone: pendingNumber };
      return { data: { user: state.verifiedUser }, error: null };
    },
  };
  vm.runInNewContext(compiled, {
    exports,
    TEST_ENV: {
      VITE_KOVA_STAGING_PHONE_ASSOCIATION: String(association),
      VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED: String(enabled),
    },
    Date,
    AbortSignal,
    Error,
    fetch,
    require(name) {
      if (name === "@supabase/supabase-js")
        return {
          createClient: (_url, _key, options) => {
            assert.equal(options.auth.persistSession, false);
            return { auth: isolated };
          },
        };
      if (name === "@/lib/kova-auth-browser") return { browserKovaAuthMode: () => mode };
      if (name === "@/lib/hosted-auth-captcha")
        return { hostedCaptchaConfigured: () => captchaConfigured };
      if (name === "@/integrations/supabase/config")
        return {
          SUPABASE_BROWSER_CONFIG: { url: "https://example.invalid", publishableKey: "fake-key" },
        };
      if (name === "@/integrations/supabase/client")
        return {
          resolveLegacyAuthContext: async () => context,
          adoptLegacyAuthSession: async (_context, candidate, signal) => {
            signal.throwIfAborted();
            if (state.current) throw new Error("active_session");
            events.push(["adopt", candidate.ownerId]);
            return { data: { session }, error: null };
          },
        };
      throw new Error(name);
    },
  });
  return { api: exports, events, state };
}
const signal = () => new AbortController().signal;

test("phone login is hidden unless the deployment and provider both explicitly permit it", () => {
  assert.equal(
    fixture({ enabled: false }).api.hostedPhoneEnabled({ resolved: true, phone: true }),
    false,
  );
  assert.equal(
    fixture({ mode: "dual" }).api.hostedPhoneEnabled({ resolved: true, phone: true }),
    false,
  );
  assert.equal(
    fixture({ captchaConfigured: false }).api.hostedPhoneEnabled({ resolved: true, phone: true }),
    false,
  );
  const { api } = fixture();
  assert.equal(api.hostedPhoneEnabled({ resolved: false, phone: true }), false);
  assert.equal(api.hostedPhoneEnabled({ resolved: true, phone: false }), false);
  assert.equal(api.hostedPhoneEnabled({ resolved: true, phone: true }), true);
  assert.equal(api.normalizeHostedPhone("+1 (555) 010-1234"), number);
  assert.equal(api.normalizeHostedPhone("5550101234"), "");
});

test("phone sign-in uses provider verification and adopts only an email-verified user into signed-out context", async () => {
  const f = fixture({ current: null });
  await assert.rejects(f.api.requestHostedPhoneCode(number, signal()), /captcha_required/);
  assert.equal(f.events.length, 0);
  await f.api.requestHostedPhoneCode(number, signal(), "synthetic-challenge-token");
  assert.equal(f.events[0][1].options.captchaToken, "synthetic-challenge-token");
  assert.equal(f.events[0][1].options.shouldCreateUser, false);
  assert.equal(f.events[0][1].options.channel, "sms");
  await f.api.verifyHostedPhoneCode(number, "123456", signal());
  assert.equal(f.events[1][1].type, "sms");
  assert.equal(f.events[2][0], "adopt");
  assert.equal(f.events[2][1], user.id);
  const unverified = fixture({ current: null, resultUser: { ...user, email_confirmed_at: null } });
  await assert.rejects(unverified.api.verifyHostedPhoneCode(number, "123456", signal()));
  assert.equal(unverified.events.length, 1);
  const signedIn = fixture();
  await assert.rejects(signedIn.api.verifyHostedPhoneCode(number, "123456", signal()));
  await assert.rejects(
    signedIn.api.requestHostedPhoneCode(number, signal(), "captcha"),
    /active_session/,
  );
  assert.equal(signedIn.events.length, 0);
  const switched = fixture({ current: null, switchOnVerify: true });
  await assert.rejects(
    switched.api.verifyHostedPhoneCode(number, "123456", signal()),
    /active_session/,
  );
  assert.equal(switched.events.length, 1);
});

test("sign-in requires a matching confirmed phone on an existing non-anonymous account", async () => {
  for (const rejected of [
    { phone_confirmed_at: null },
    { phone: "15550109999" },
    { is_anonymous: true },
  ]) {
    const f = fixture({ current: null, resultUser: { ...user, ...rejected } });
    await assert.rejects(
      f.api.verifyHostedPhoneCode(number, "123456", signal()),
      /phone_verification_failed/,
    );
    assert.deepEqual(
      f.events.map(([name]) => name),
      ["verify"],
    );
  }
  const f = fixture({ current: null, enabled: false, association: true });
  await assert.rejects(
    f.api.requestHostedPhoneCode(number, signal(), "captcha"),
    /phone_unavailable/,
  );
  await assert.rejects(
    f.api.verifyHostedPhoneCode(number, "123456", signal()),
    /phone_unavailable/,
  );
  await assert.rejects(f.api.requestHostedPhoneCode("", signal(), "captcha"), /invalid_phone/);
  assert.equal(f.events.length, 0);
});

test("association needs fresh auth and existing MFA; verify uses phone_change and is bound to the original owner and token", async () => {
  const f = fixture();
  const association = await f.api.beginHostedPhoneAssociation(number, signal());
  assert.equal(f.events[0][0], "update");
  assert.equal(f.events[0][1].phone, number);
  await f.api.finishHostedPhoneAssociation(association, "123456", signal());
  assert.equal(f.events[1][1].type, "phone_change");
  assert.deepEqual(Object.keys(association).sort(), ["ownerId", "phone"]);
  assert.equal(Object.isFrozen(association), true);
  await assert.rejects(f.api.finishHostedPhoneAssociation(association, "123456", signal()));
  assert.equal(f.events.length, 2);
  const switched = fixture();
  const request = await switched.api.beginHostedPhoneAssociation(number, signal());
  switched.state.current = { ...session, access_token: "changed" };
  await assert.rejects(switched.api.finishHostedPhoneAssociation(request, "123456", signal()));
  assert.equal(switched.events.length, 1);
  const stale = fixture({ fresh: false });
  await assert.rejects(stale.api.beginHostedPhoneAssociation(number, signal()));
  assert.equal(stale.events.length, 0);
  const mfa = fixture({
    aal: "aal1",
    verifiedUser: { ...user, factors: [{ status: "verified" }] },
  });
  await assert.rejects(mfa.api.beginHostedPhoneAssociation(number, signal()));
  assert.equal(mfa.events.length, 0);
});

test("staging image accepts the explicit phone capability flag but defaults remain disabled", () => {
  const docker = readFileSync("Dockerfile", "utf8");
  const staging = readFileSync(".github/workflows/build-ghcr-staging-candidate.yml", "utf8");
  const production = readFileSync(".github/workflows/build-azure-production-candidate.yml", "utf8");
  assert.match(docker, /^ARG VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED=false$/mu);
  assert.match(docker, /case "\$VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED" in/);
  assert.match(staging, /vars\.KOVA_STAGING_PHONE_AUTH_ENABLED/);
  assert.match(staging, /--build-arg VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED/);
  assert.match(staging, /vars\.KOVA_STAGING_CAPTCHA_SITE_KEY/);
  assert.match(docker, /Phone auth requires a configured CAPTCHA sitekey/);
  assert.doesNotMatch(production, /KOVA_STAGING_PHONE_AUTH_ENABLED/);
});

test("rehearsal permits verified phone linking without enabling phone login", () => {
  const provider = { resolved: true, phone: true };
  const options = { enabled: false, association: true };
  const { api } = fixture(options);
  assert.equal(api.hostedPhoneAssociationEnabled(provider), true);
  assert.equal(api.hostedPhoneEnabled(provider), false);
  assert.equal(api.hostedPhoneAssociationEnabled({ ...provider, resolved: false }), false);
  assert.equal(api.hostedPhoneAssociationEnabled({ ...provider, phone: false }), false);
  for (const override of [{ association: false }, { captchaConfigured: false }, { mode: "dual" }]) {
    assert.equal(
      fixture({ ...options, ...override }).api.hostedPhoneAssociationEnabled(provider),
      false,
    );
  }
  assert.match(
    readFileSync("Dockerfile", "utf8"),
    /^ARG VITE_KOVA_STAGING_PHONE_ASSOCIATION=false$/mu,
  );
  assert.doesNotMatch(
    readFileSync(".github/workflows/build-azure-production-candidate.yml", "utf8"),
    /VITE_KOVA_STAGING_PHONE_ASSOCIATION/,
  );
});

test("association rejects an existing link, stale phone_change targets and invalid sign-in proof", async () => {
  const linked = fixture({ verifiedUser: user });
  await assert.rejects(
    linked.api.beginHostedPhoneAssociation(number, signal()),
    /phone_already_linked/,
  );
  assert.equal(linked.events.length, 0);
  for (const params of [{ method: "anonymous" }, { method: "recovery" }, { sub: "other" }]) {
    const f = fixture(params);
    await assert.rejects(
      f.api.beginHostedPhoneAssociation(number, signal()),
      /fresh_sign_in_required/,
    );
    assert.equal(f.events.length, 0);
  }
  for (const pendingNumber of [null, "15550109999"]) {
    const f = fixture({ pendingNumber });
    await assert.rejects(
      f.api.beginHostedPhoneAssociation(number, signal()),
      /phone_association_failed/,
    );
  }
  const f = fixture();
  const request = await f.api.beginHostedPhoneAssociation(number, signal());
  f.state.verifiedUser.new_phone = "15550109999";
  await assert.rejects(
    f.api.finishHostedPhoneAssociation(request, "123456", signal()),
    /fresh_sign_in_required/,
  );
  assert.equal(f.events.length, 1);
});

test("settings link the verified number without promising disabled phone login", async () => {
  const f = fixture({ enabled: false, association: true });
  const ui = reactFixture("src/components/HostedPhonePanel.tsx", (m) => m.HostedPhonePanel, {
    globals: { AbortController },
    modules: {
      "@/hooks/useAuthProviders": { useAuthProviders: () => ({ resolved: true, phone: true }) },
      "@/lib/hosted-phone-auth": f.api,
    },
  });
  await ui.flush();
  await ui.input("kova-link-phone-number", number);
  ui.submit();
  await ui.flush();
  assert.match(ui.text(), /SMS verification code/);
  await ui.input("kova-link-phone-code", "123456");
  ui.submit();
  await ui.flush();
  assert.match(ui.text(), /Phone number verified/);
  assert.doesNotMatch(ui.text(), /You can now sign in/);
  assert.equal(f.events[1][1].type, "phone_change");
  ui.unmount();
});

test("the sign-in screen requests CAPTCHA and adopts an SMS session only after entering a valid code", async () => {
  const f = fixture({ current: null });
  const redirects = [];
  let requests = 0;
  const ui = reactFixture(
    "src/components/auth/HostedPhoneSignIn.tsx",
    (m) => () => m.HostedPhoneSignIn({ onBack() {} }),
    {
      globals: {
        AbortController,
        setTimeout,
        clearTimeout,
        window: { location: { replace: (path) => redirects.push(path) } },
      },
      modules: {
        "@/lib/hosted-phone-auth": f.api,
        "@/lib/oauth-session": { getSafePostAuthRedirect: () => "/chat" },
        "@/components/auth/useHostedAuthCaptcha": {
          useHostedAuthCaptcha: () => ({
            request: async () => {
              requests++;
              return "captcha";
            },
            challenge: null,
          }),
        },
      },
    },
  );
  try {
    await ui.flush();
    await ui.input("kova-phone-number", "+1 (555) 010-1234");
    ui.submit();
    await ui.flush();
    assert.equal(requests, 1);
    assert.equal(f.events[0][1].options.captchaToken, "captcha");
    assert.equal(f.events[0][1].phone, number);
    assert.match(ui.text(), /Resend in \d+s/);
    await ui.input("kova-phone-code", "123");
    ui.submit();
    await ui.flush();
    assert.equal(f.events.length, 1);
    assert.deepEqual(redirects, []);
    await ui.input("kova-phone-code", "123 456");
    ui.submit();
    await ui.flush();
    assert.equal(requests, 1);
    assert.deepEqual(
      f.events.map(([name]) => name),
      ["otp", "verify", "adopt"],
    );
    assert.equal(f.events[1][1].type, "sms");
    assert.equal(f.events[1][1].token, "123456");
    assert.deepEqual(redirects, ["/chat"]);
  } finally {
    ui.unmount();
  }
});
