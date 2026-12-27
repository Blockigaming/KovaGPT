import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture, text } from "../helpers/kova-react-fixture.mjs";

const codes = Array.from({ length: 8 }, (_, i) => "a".repeat(31) + i);
const request = { id: "12345678-9999-4444-8888-111111111111", code: "012345" };
const original = { access_token: "fixture-session", user: { id: "fixture-owner" } };

function fixture({ panel = false, state = {}, respond, session = original } = {}) {
  let ownerId = original.user.id;
  let current = session;
  let listener;
  let now = Date.parse("2030-01-01T12:00:00Z");
  const timers = new Map();
  const calls = [],
    verified = [],
    canceled = [];
  const status = {
    ok: true,
    enabled: true,
    required: !panel,
    trusted: panel,
    sms: true,
    remaining: panel ? 8 : 0,
    maskedPhone: "••••0101",
    fresh: true,
    canManage: panel,
    ...state,
  };
  const f = reactFixture(
    "src/components/auth/HostedVerification.tsx",
    (exports) => () =>
      panel
        ? exports.HostedVerificationPanel({ ownerId })
        : exports.HostedVerificationDialog({
            open: true,
            session: original,
            onVerified: (next) => verified.push(next),
            onCancel: () => canceled.push(true),
          }),
    {
      globals: {
        AbortController,
        Date: class extends Date {
          static now() {
            return now;
          }
        },
        window: {
          setTimeout(callback, delay) {
            timers.set(callback, now + delay);
            return callback;
          },
          clearTimeout(callback) {
            timers.delete(callback);
          },
        },
      },
      modules: {
        "@/components/ui/dialog": {
          Dialog: "dialog",
          DialogContent: "article",
          DialogTitle: "h2",
          DialogDescription: "p",
          DialogHeader: "header",
        },
        "@/integrations/supabase/client": {
          resolveLegacyAuthContext: async () => ({
            assertCurrent() {},
            auth: {
              getSession: async () => ({ data: { session: current }, error: null }),
              onAuthStateChange(callback) {
                listener = callback;
                return {
                  data: {
                    subscription: {
                      unsubscribe() {
                        listener = null;
                      },
                    },
                  },
                };
              },
            },
          }),
        },
        "@/lib/hosted-verification": {
          hostedVerification: async (bound, action, input, signal) => {
            assert.equal(bound, current);
            signal.throwIfAborted();
            calls.push({ action, input: input && structuredClone(input), signal });
            const reply = await respond?.({ action, status });
            if (reply) return reply;
            if (action === "status") return { ...status };
            if (action === "enable" || action === "rotate") {
              status.enabled = true;
              return { ok: true, codes };
            }
            if (action === "request") return { ok: true, ...request };
            return { ok: true };
          },
        },
      },
    },
  );
  return {
    f,
    calls,
    status,
    verified,
    canceled,
    actions: () => calls.map(({ action }) => action),
    timers,
    async advance(ms) {
      now += ms;
      for (const [callback, deadline] of timers) {
        if (deadline <= now) {
          timers.delete(callback);
          callback();
        }
      }
      await f.flush();
    },
    button: (label) => f.find("button", (node) => text(node) === label).props,
    async submit(value) {
      await f.input("hosted-verification-code", value);
      f.submit();
      await f.flush();
    },
    switchAccount(next) {
      current = next;
      ownerId = next.user.id;
    },
    notifyChange(next) {
      current = next;
      listener("SIGNED_OUT", next);
    },
  };
}

test("setup, replacement and removal need confirmation and never redisplay recovery codes", async () => {
  const { f, actions } = fixture({ panel: true, state: { enabled: false } });
  await f.flush();
  await f.click("Turn on additional check");
  assert.match(f.text(), /verify your phone number before turning this on/);
  await f.click("Cancel");
  assert.deepEqual(actions(), ["status"]);
  await f.click("Turn on additional check");
  await f.click("Confirm and turn on");
  assert.deepEqual(actions(), ["status", "enable", "status"]);
  for (const code of codes) assert.ok(f.text().includes(code));
  await f.click("I saved my codes");
  await f.click("Refresh requests");
  assert.ok(!f.text().includes(codes[0]));
  await f.click("Replace recovery codes");
  assert.ok(!actions().includes("rotate"));
  await f.click("Confirm replacement");
  assert.deepEqual(actions().slice(-2), ["rotate", "status"]);
  assert.ok(f.text().includes(codes[7]));
  await f.click("I saved my codes");
  await f.click("Turn off additional check");
  assert.ok(!actions().includes("disable"));
  await f.click("Confirm and turn off");
  assert.deepEqual(actions().slice(-2), ["disable", "status"]);
});

test("malformed or duplicate recovery batches are never shown", async () => {
  for (const invalid of [codes.slice(1), Array(8).fill(codes[0]), ["bad", ...codes.slice(1)]]) {
    const { f } = fixture({
      panel: true,
      respond: ({ action }) => (action === "rotate" ? { ok: true, codes: invalid } : null),
    });
    await f.flush();
    await f.click("Replace recovery codes");
    await f.click("Confirm replacement");
    assert.ok(!f.text().includes("I saved my codes"));
    assert.match(f.text(), /could not be confirmed/);
  }
});

test("trusted devices can approve a matching request, deny another and revoke trust", async () => {
  const { f, calls, actions, button } = fixture({
    panel: true,
    state: {
      pending: [{ id: request.id, expiresAt: "2030-01-02T10:00:00Z" }],
      devices: [{ id: "other-device", current: false }],
    },
  });
  await f.flush();
  await f.click("Refresh requests");
  assert.equal(button("Approve").disabled, true);
  await f.input(`approval-${request.id}`, "01-2345");
  await f.click("Approve");
  assert.deepEqual(calls.at(-2).input, request);
  assert.equal(button("Approve").disabled, true);
  await f.click("Deny");
  assert.deepEqual(calls.at(-2).input, { id: request.id });
  await f.click("Revoke device");
  assert.deepEqual(calls.at(-2).input, { id: "other-device" });
  assert.deepEqual(actions(), [
    "status",
    "status",
    "approve",
    "status",
    "deny",
    "status",
    "revoke",
    "status",
  ]);
});

test("session eligibility controls trust and management separately from request approval", async () => {
  const { f, button, status, actions } = fixture({
    panel: true,
    state: { trusted: false, canManage: false },
  });
  await f.flush();
  assert.equal(button("Trust this device").disabled, true);
  assert.equal(button("Replace recovery codes").disabled, true);
  assert.equal(button("Turn off additional check").disabled, true);
  status.canManage = true;
  await f.click("Refresh status");
  await f.click("Trust this device");
  assert.deepEqual(actions(), ["status", "status", "trust", "status"]);
});

test("trusted device request requires a manual check and a current verified status", async () => {
  const { f, calls, actions, verified, status } = fixture();
  await f.flush();
  assert.deepEqual(actions(), ["status"]);
  await f.click("Use a trusted device");
  assert.ok(f.text().includes(request.code));
  await f.click("Check approval");
  assert.deepEqual(calls.at(-2).input, request);
  assert.deepEqual(verified, []);
  await f.click("Other verification methods");
  await f.click("Use a trusted device");
  status.required = false;
  await f.click("Check approval");
  assert.deepEqual(verified, [original]);
  assert.deepEqual(actions(), [
    "status",
    "request",
    "status",
    "check",
    "status",
    "check",
    "status",
  ]);
  assert.equal(f.tree, null);
});

test("recovery accepts grouped hex without disclosing remaining count or requiring SMS", async () => {
  const { f, submit, verified, calls, actions, status } = fixture({
    state: { sms: false, remaining: 0 },
  });
  await f.flush();
  assert.ok(!f.text().includes("Text me a code"));
  await f.click("Use a recovery code");
  await submit("invalid");
  assert.deepEqual(actions(), ["status"]);
  status.required = false;
  await submit(codes[0].toUpperCase().match(/.{4}/gu).join(" - "));
  assert.deepEqual(actions(), ["status", "recover", "status"]);
  assert.deepEqual(calls[1].input, { code: codes[0] });
  assert.deepEqual(verified, [original]);
});

test("SMS needs a deliberate click, cannot double send, and can resume without a resend", async () => {
  const { f, actions, button, status, submit, verified, calls } = fixture();
  await f.flush();
  const send = button("Text me a code ••••0101").onClick;
  send();
  send();
  await f.flush();
  await f.click("Other verification methods");
  await f.click("Enter SMS code");
  await submit("12345");
  assert.deepEqual(actions(), ["status", "send", "status"]);
  status.required = false;
  await submit("012345");
  assert.deepEqual(actions(), ["status", "send", "status", "verify", "status"]);
  assert.deepEqual(calls[3].input, { code: "012345" });
  assert.deepEqual(verified, [original]);
});

test("a rejected recovery code stays private and a failed status read never unlocks", async () => {
  let failed = false;
  const { f, submit, verified } = fixture({
    respond: ({ action }) => {
      if (action === "recover" && !failed) {
        failed = true;
        throw new Error(codes[0]);
      }
      if (action === "status" && failed) throw new Error(codes[0]);
    },
  });
  await f.flush();
  await f.click("Use a recovery code");
  await submit(codes[0]);
  assert.match(f.text(), /could not be verified/);
  assert.ok(!f.text().includes(codes[0]));
  assert.equal(f.find("input").props.value, "");
  await submit(codes[1]);
  assert.match(f.text(), /Could not refresh/);
  assert.deepEqual(verified, []);
});

test("wrong owner and replaced session fail before a request can be sent", async () => {
  for (const session of [
    { ...original, user: { id: "other" } },
    { ...original, access_token: "replaced" },
  ]) {
    const { f, calls, verified } = fixture({ session });
    await f.flush();
    assert.match(f.text(), /sign-in changed/);
    assert.deepEqual(calls, []);
    assert.deepEqual(verified, []);
  }
});

test("an auth event clears visible codes immediately", async () => {
  const { f, notifyChange } = fixture({ panel: true });
  await f.flush();
  await f.click("Replace recovery codes");
  await f.click("Confirm replacement");
  assert.ok(f.text().includes(codes[0]));
  notifyChange(null);
  await f.flush();
  assert.ok(!f.text().includes(codes[0]));
  assert.match(f.text(), /sign-in changed/);
});

for (const change of ["switch", "unmount", "cancel"]) {
  test(`${change} aborts an outstanding request and suppresses stale credentials or sign-in`, async () => {
    const panel = change !== "cancel";
    const { promise, resolve } = Promise.withResolvers();
    const { f, calls, verified, canceled, switchAccount } = fixture({
      panel,
      respond: ({ action, status }) => {
        if (action === "check" || action === "rotate") {
          status.required = false;
          return promise;
        }
      },
    });
    await f.flush();
    await f.click(panel ? "Replace recovery codes" : "Use a trusted device");
    await f.click(panel ? "Confirm replacement" : "Check approval");
    const signal = calls.at(-1).signal;
    if (change === "switch") switchAccount({ user: { id: "other" }, access_token: "new" });
    else if (change === "unmount") f.unmount();
    else await f.click("Cancel sign in");
    if (change !== "unmount") await f.flush();
    assert.ok(signal.aborted);
    resolve({ ok: true, codes });
    await f.flush();
    assert.deepEqual(verified, []);
    assert.deepEqual(canceled, panel ? [] : [true]);
    assert.ok(!f.text().includes(codes[0]));
  });
}

test("expired texts allow explicit retries, with one minute between requests and three per rolling hour", async () => {
  const { f, actions, button, advance, timers } = fixture();
  const sends = () => actions().filter((action) => action === "send").length;
  await f.flush();
  await f.click("Text me a code ••••0101");
  assert.equal(button("Resend text").disabled, true);
  assert.match(f.text(), /expires after 2 minutes/);
  assert.equal(f.find("input").props["aria-describedby"], "hosted-sms-help");
  assert.equal(button("Resend text")["aria-describedby"], "hosted-sms-retry");
  await f.input("hosted-verification-code", "123");
  await advance(59_999);
  assert.equal(button("Resend text").disabled, true);
  await advance(1);
  assert.equal(button("Resend text").disabled, false);
  await advance(61_000);
  assert.equal(sends(), 1);
  const resend = button("Resend text").onClick;
  resend();
  resend();
  await f.flush();
  assert.equal(sends(), 2);
  assert.equal(f.find("input").props.value, "");
  assert.equal(button("Resend text").disabled, true);
  resend();
  await f.flush();
  assert.equal(sends(), 2);
  await advance(60_000);
  await f.click("Resend text");
  assert.equal(sends(), 3);
  await advance(3_600_000 - 181_000 - 1);
  assert.equal(button("Resend text").disabled, true);
  await advance(1);
  assert.equal(button("Resend text").disabled, false);
  assert.equal(sends(), 3);
  await f.click("Resend text");
  assert.equal(sends(), 4);
  assert.equal(timers.size, 1);
  await f.click("Cancel sign in");
  assert.equal(timers.size, 0);
});

test("a failed SMS confirmation does not automatically resend on method changes", async () => {
  let sent = 0;
  const { f, advance, button, timers } = fixture({
    respond: ({ action }) => {
      if (action === "send" && ++sent === 1) throw new Error("provider detail");
    },
  });
  await f.flush();
  await f.click("Text me a code ••••0101");
  assert.match(f.text(), /couldn’t confirm the text was sent/);
  assert.ok(!f.text().includes("provider detail"));
  assert.equal(button("Resend text").disabled, true);
  await f.click("Other verification methods");
  assert.equal(timers.size, 0);
  await advance(60_001);
  await f.click("Enter SMS code");
  assert.equal(sent, 1);
  assert.equal(button("Resend text").disabled, false);
  await f.click("Resend text");
  assert.equal(sent, 2);
  assert.equal(button("Resend text").disabled, true);
  f.unmount();
  assert.equal(timers.size, 0);
});

test("recovery access with no trust or eligible text advises keeping the session open", async () => {
  const { f, status, actions } = fixture({
    panel: true,
    state: { trusted: false, devices: [], sms: false, canManage: false },
  });
  await f.flush();
  assert.match(f.text(), /Keep this session open/);
  assert.match(f.text(), /contact support before signing out/);
  assert.ok(!f.text().includes("approve the sign-in on a trusted device"));
  status.sms = true;
  await f.click("Refresh status");
  assert.match(f.text(), /verify by text/);
  assert.deepEqual(actions(), ["status", "status"]);
});

test("the sole trusted device cannot be removed without an independent SMS alternative", async () => {
  const { f, status, button, actions } = fixture({
    panel: true,
    state: { devices: [{ id: "this-device", current: true }], sms: false },
  });
  await f.flush();
  assert.equal(button("Revoke device").disabled, true);
  assert.match(f.text(), /Keep this last trusted device/);
  status.devices.push({ id: "other-device", current: false });
  await f.click("Refresh requests");
  assert.equal(button("Revoke device").disabled, false);
  assert.deepEqual(actions(), ["status", "status"]);
});
