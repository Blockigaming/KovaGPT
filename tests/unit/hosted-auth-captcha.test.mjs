import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = (path) => readFileSync(path, "utf8");
const compiled = ts.transpileModule(
  read("src/lib/hosted-auth-captcha.ts").replaceAll("import.meta.env", "TEST_ENV"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
function fixture(key) {
  const exports = {};
  const scripts = [];
  const timers = new Map();
  let nextTimer = 0;
  const window = {
    setTimeout(fn) {
      timers.set(++nextTimer, fn);
      return nextTimer;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  const document = {
    createElement(tag) {
      assert.equal(tag, "script");
      return {
        remove() {
          this.removed = true;
        },
      };
    },
    head: {
      append(script) {
        scripts.push(script);
      },
    },
  };
  vm.runInNewContext(compiled, {
    exports,
    TEST_ENV: { VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY: key },
    window,
    document,
  });
  return { api: exports, window, scripts, timers };
}

test("unconfigured or dummy CAPTCHA cannot enable phone authentication", () => {
  assert.equal(fixture(undefined).api.hostedCaptchaConfigured(), false);
  assert.equal(fixture("1x00000000000000000000AA").api.hostedCaptchaConfigured(), false);
  assert.equal(fixture("<script>").api.hostedCaptchaConfigured(), false);
  assert.throws(() => fixture(123).api.hostedCaptchaSiteKey(), /captcha_configuration_invalid/);
  assert.equal(fixture("0x4test-site-key").api.hostedCaptchaConfigured(), true);
});

test("the explicit official widget script loads once and retries after a failed load", async () => {
  const f = fixture("0x4test-site-key");
  const first = f.api.loadHostedTurnstile();
  assert.equal(f.api.loadHostedTurnstile(), first);
  assert.equal(f.scripts.length, 1);
  assert.equal(
    f.scripts[0].src,
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
  );
  f.scripts[0].onerror();
  await assert.rejects(first, /captcha_unavailable/);
  assert.equal(f.scripts[0].removed, true);
  const second = f.api.loadHostedTurnstile();
  assert.equal(f.scripts.length, 2);
  f.window.turnstile = { render() {}, remove() {} };
  f.scripts[1].onload();
  assert.equal(await second, f.window.turnstile);
  assert.equal(f.timers.size, 0);
  assert.equal(await f.api.loadHostedTurnstile(), f.window.turnstile);
});

test("hosted password, signup, email, SMS and reset requests pass a challenge, while the modal also verifies the email code", () => {
  for (const file of [
    "src/routes/auth.tsx",
    "src/components/auth/AuthDialog.tsx",
    "src/components/auth/HostedPhoneSignIn.tsx",
    "src/components/auth/ForgotPasswordDialog.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /await captcha\.request\(/);
    assert.match(source, /\{captcha\.challenge\}/);
  }
  const page = read("src/routes/auth.tsx");
  assert.match(page, /signInWithPassword\(\{[\s\S]*?options: \{ captchaToken \}/);
  assert.match(page, /signUp\(\{[\s\S]*?captchaToken,/);
  assert.match(page, /signInWithOtp\(\{[\s\S]*?captchaToken,/);
  const dialog = read("src/components/auth/AuthDialog.tsx");
  assert.match(page, /shouldCreateUser: isSignUp/);
  assert.match(dialog, /signInWithOtp\(\{[\s\S]*?shouldCreateUser: true,\s*captchaToken,/);
  assert.match(
    dialog,
    /verifyOtp\(\{[\s\S]*?email: magicEmail,[\s\S]*?token: emailCode,[\s\S]*?type: "email"/,
  );
  assert.match(dialog, /autoComplete="one-time-code"/);
  const hook = read("src/components/auth/useHostedAuthCaptcha.tsx");
  assert.match(hook, /current\.current !== pending/);
  assert.match(hook, /signal\?\.aborted/);
  assert.match(hook, /api\?\.remove\(widget\)/);
  assert.doesNotMatch(hook, /localStorage|sessionStorage/);
  for (const file of ["src/server.ts", "src/start.ts"]) {
    const source = read(file);
    for (const directive of ["script-src", "frame-src", "connect-src"])
      assert.match(source, new RegExp(`${directive}[^"\\n]*https://challenges\\.cloudflare\\.com`));
  }
});

test("each mounted challenge settles once and cancels or aborts without authorizing a provider request", async () => {
  const { reactFixture } = await import("../helpers/kova-react-fixture.mjs");
  const f = reactFixture(
    "src/components/auth/useHostedAuthCaptcha.tsx",
    (exports) => () => exports.useHostedAuthCaptcha(),
    {
      modules: {
        "@/lib/hosted-auth-captcha": {
          hostedCaptchaRequired: () => true,
          hostedCaptchaSiteKey: () => "0x4synthetic-key",
          loadHostedTurnstile: () =>
            assert.fail("fixture drives only the hook, not an external challenge"),
        },
      },
    },
  );
  await f.flush();
  const first = f.tree.request();
  f.render();
  const stale = f.tree.challenge.props;
  await assert.rejects(f.tree.request(), /captcha_in_progress/);
  stale.complete(stale.pending, "first-token");
  assert.equal(await first, "first-token");
  f.render();
  assert.equal(f.tree.challenge, null);
  const second = f.tree.request();
  f.render();
  const secondProps = f.tree.challenge.props;
  stale.complete(stale.pending, "replayed-token");
  secondProps.complete(secondProps.pending, "second-token");
  assert.equal(await second, "second-token");
  f.render();
  const cancelled = f.tree.request();
  const cancelledAssert = assert.rejects(cancelled, /captcha_not_completed/);
  f.render();
  f.tree.cancel();
  await cancelledAssert;
  const controller = new AbortController();
  f.render();
  const aborted = f.tree.request(controller.signal);
  const abortedAssert = assert.rejects(aborted, /captcha_not_completed/);
  controller.abort();
  await abortedAssert;
  f.render();
  const unmounted = f.tree.request();
  const unmountedAssert = assert.rejects(unmounted, /captcha_cancelled/);
  f.unmount();
  await unmountedAssert;
});
