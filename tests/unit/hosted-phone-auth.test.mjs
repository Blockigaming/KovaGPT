import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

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
  verifiedUser = user,
} = {}) {
  const events = [];
  const exports = {};
  const state = { current };
  const context = {
    assertCurrent: () => {
      if (mode !== "supabase") throw new Error("invalid_mode");
    },
    auth: {
      getSession: async () => ({ data: { session: state.current }, error: null }),
      getUser: async () => ({ data: { user: verifiedUser }, error: null }),
      getClaims: async () => ({
        data: {
          claims: {
            amr: [{ method: "password", timestamp: Date.now() / 1000 - (fresh ? 10 : 700) }],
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
      return { data: { user: resultUser, session: { ...session, user: resultUser } }, error: null };
    },
    setSession: async () => ({ data: { session }, error: null }),
    updateUser: async (params) => {
      events.push(["update", params]);
      return { error: null };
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
  assert.equal(signedIn.events.length, 1);
});

test("association needs fresh auth and existing MFA; verify uses phone_change and is bound to the original owner and token", async () => {
  const f = fixture();
  const association = await f.api.beginHostedPhoneAssociation(number, signal());
  assert.equal(f.events[0][0], "update");
  assert.equal(f.events[0][1].phone, number);
  await f.api.finishHostedPhoneAssociation(association, "123456", signal());
  assert.equal(f.events[1][1].type, "phone_change");
  f.state.current = { ...session, access_token: "changed" };
  await assert.rejects(f.api.finishHostedPhoneAssociation(association, "123456", signal()));
  assert.equal(f.events.length, 2);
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
