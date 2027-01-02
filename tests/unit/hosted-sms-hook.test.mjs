import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { handleSmsHook } from "../../supabase/functions/kova-send-sms/handler.mjs";

const key = Buffer.alloc(32, 7);
const secret = "v1,whsec_" + key.toString("base64");
const now = 1800000000000;
const payload = {
  user: {
    email: "review@example.invalid",
    email_confirmed_at: "2026-01-01",
    phone: "15550101234",
    phone_confirmed_at: "2026-01-01",
  },
  sms: { otp: "123456" },
};
function request({
  data = payload,
  id = "hook-1",
  timestamp = Math.floor(now / 1000),
  tamper = false,
} = {}) {
  const raw = JSON.stringify(data);
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest("base64");
  return new Request("https://example.invalid/hook", {
    method: "POST",
    headers: {
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": "v1," + signature,
    },
    body: tamper ? raw.replace("123456", "654321") : raw,
  });
}
function fixture({
  allowed = true,
  result = { object: "response", data: { message_id: "msg_test", delivery: { status: "queued" } } },
  status = 200,
} = {}) {
  const outbound = [];
  const reservations = [];
  const config = {
    secret,
    apiKey: "synthetic-key",
    now: () => now,
    reserve: async (...args) => {
      reservations.push(args);
      return allowed;
    },
    fetchImpl: async (url, options) => {
      outbound.push({ url, options });
      return Response.json(result, { status });
    },
  };
  return { config, outbound, reservations };
}

test("a signed verified-account hook sends exactly the provider-generated OTP, once", async () => {
  const f = fixture();
  assert.equal((await handleSmsHook(request(), f.config)).status, 200);
  assert.equal(f.outbound.length, 1);
  assert.equal(f.outbound[0].url, "https://api.contiguity.com/send/text");
  assert.equal(f.outbound[0].options.redirect, "error");
  assert.deepEqual(JSON.parse(f.outbound[0].options.body), {
    to: "+15550101234",
    message: "Your KovaGPT verification code is 123456. Do not share this code.",
  });
  assert.equal(f.reservations.length, 1);
  assert.ok(f.reservations[0].every((value) => /^[a-f0-9]{64}$/.test(value)));
});

test("tampered, stale or unsigned requests cannot reserve budget or send SMS", async () => {
  const f = fixture();
  assert.equal((await handleSmsHook(request({ tamper: true }), f.config)).status, 401);
  assert.equal(
    (await handleSmsHook(request({ timestamp: Math.floor(now / 1000) - 301 }), f.config)).status,
    401,
  );
  assert.equal(
    (
      await handleSmsHook(
        new Request("https://example.invalid", { method: "POST", body: "{}" }),
        f.config,
      )
    ).status,
    401,
  );
  assert.equal(f.outbound.length, 0);
  assert.equal(f.reservations.length, 0);
});

test("unverified accounts cannot sign up with only a phone number or send arbitrary content", async () => {
  const f = fixture();
  for (const data of [
    { ...payload, user: { phone: "15550101234" } },
    { ...payload, user: { ...payload.user, email_confirmed_at: null } },
    { ...payload, sms: { otp: "click this link" } },
    { ...payload, user: { ...payload.user, phone: "invalid" } },
  ])
    assert.equal((await handleSmsHook(request({ data }), f.config)).status, 400);
  assert.equal(f.outbound.length, 0);
  assert.equal(f.reservations.length, 0);
});

test("budget denial, duplicate admission denial, payment-required and invalid receipt never report success", async () => {
  const exhausted = fixture({ allowed: false });
  assert.equal((await handleSmsHook(request(), exhausted.config)).status, 429);
  assert.equal(exhausted.outbound.length, 0);
  const payment = fixture({ status: 402 });
  assert.equal((await handleSmsHook(request(), payment.config)).status, 429);
  assert.equal(payment.outbound.length, 1);
  const wrongReceipt = fixture({ result: { ok: true } });
  assert.equal((await handleSmsHook(request(), wrongReceipt.config)).status, 503);
  const missing = fixture();
  assert.equal((await handleSmsHook(request(), { ...missing.config, apiKey: "" })).status, 503);
  assert.equal(missing.outbound.length, 0);
});

test("database reservation is atomic, fail-closed, private and limited independently of the vendor", () => {
  const sql = readFileSync(
    "supabase/migrations/20261226233000_kova_sms_delivery_budget.sql",
    "utf8",
  );
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /interval '31 days'\)\s*>= 450|\) >= 450/);
  assert.match(sql, /destination_hash = p_destination_hash[\s\S]*? >= 3/);
  assert.match(sql, /revoke all on function.*from public, anon, authenticated/);
  assert.match(sql, /grant execute on function.*to service_role/);
});

test("phone sign-in remains deployment-gated and does not create users or replace an active session", () => {
  const browser = readFileSync("src/lib/hosted-phone-auth.ts", "utf8");
  assert.match(browser, /VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED === "true"/);
  assert.match(browser, /provider.phone === true/);
  assert.match(browser, /shouldCreateUser: false/);
  assert.match(browser, /persistSession: false/);
  assert.match(browser, /adoptLegacyAuthSession/);
  assert.match(browser, /email_confirmed_at/);
});

test("signed SMS targets the requested linked or pending number, including first association", async () => {
  const old = "15550101234";
  const next = "15550109876";
  for (const [current, target, expected] of [
    [null, next, next],
    ["", undefined, next],
    [old, "+" + next, next],
    [old, old, old],
  ]) {
    const f = fixture();
    const data = {
      user: {
        ...payload.user,
        phone: current,
        phone_confirmed_at: current ? "2026-01-01" : null,
        new_phone: next,
      },
      sms: { ...payload.sms, phone: target },
    };
    assert.equal((await handleSmsHook(request({ data }), f.config)).status, 200);
    assert.equal(f.outbound.length, 1);
    assert.equal(JSON.parse(f.outbound[0].options.body).to, "+" + expected);
    assert.equal(
      f.reservations[0][1],
      createHmac("sha256", key)
        .update("destination:+" + expected)
        .digest("hex"),
    );
  }
});

test("ambiguous, unverified, malformed or metadata-only destinations never send or reserve quota", async () => {
  const f = fixture();
  const changing = { ...payload.user, new_phone: "15550109876" };
  for (const data of [
    { ...payload, user: changing },
    { ...payload, user: changing, sms: { ...payload.sms, phone: "15550101111" } },
    { ...payload, user: changing, sms: { ...payload.sms, phone: "invalid" } },
    { ...payload, user: { ...payload.user, phone_confirmed_at: null } },
    { ...payload, user: { ...payload.user, is_anonymous: true } },
    {
      ...payload,
      user: { ...payload.user, phone: null, user_metadata: { new_phone: "15550109876" } },
    },
    { ...payload, user: { ...payload.user, new_phone: "invalid" } },
    {
      ...payload,
      user: { ...payload.user, phone: null, new_phone: "15550109876", email_confirmed_at: null },
    },
  ])
    assert.equal((await handleSmsHook(request({ data }), f.config)).status, 400);
  assert.equal(f.outbound.length, 0);
  assert.equal(f.reservations.length, 0);
});
