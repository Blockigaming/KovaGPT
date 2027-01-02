import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { verifyHosted } from "../../supabase/functions/kova-hosted-verification/handler.mjs";

const user = "10000000-0000-4000-8000-000000000001";
const session = "20000000-0000-4000-8000-000000000002";
const id = "30000000-0000-4000-8000-000000000003";
const other = "40000000-0000-4000-8000-000000000004";
const phone = "+15550101234";
const serviceKey = "synthetic-service";
const rawKey = Buffer.alloc(32, 3);
const secret = "v1,whsec_" + rawKey.toString("base64");
const apiKey = "synthetic-delivery";
const digest = (value) => createHash("sha256").update(value).digest("hex");
const sign = (value) => createHmac("sha256", rawKey).update(value).digest("hex");
const receipt = {
  object: "response",
  data: { message_id: "synthetic", delivery: { status: "queued" } },
};
const accepted = { ok: true };

function fixture({
  actions = {},
  budget = true,
  delivery = () => Response.json(receipt),
  config = {},
} = {}) {
  const calls = [],
    outbound = [];
  const deps = {
    serviceKey,
    secret,
    apiKey,
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "kova_reserve_sms_delivery") return budget;
      if (name !== "kova_hosted_verification" || !Object.hasOwn(actions, args.p_action))
        throw new Error("unexpected RPC");
      const result = actions[args.p_action];
      return typeof result === "function" ? result(args) : result;
    },
    fetchImpl: async (url, init) => {
      outbound.push({ url, init });
      return delivery();
    },
    ...config,
  };
  async function call(action, input = {}, options = {}) {
    const method = options.method ?? "POST";
    const request = new Request("https://edge.example.invalid/verification", {
      method,
      headers: { authorization: "Bearer " + serviceKey, apikey: serviceKey, ...options.headers },
      body: method === "POST" ? JSON.stringify({ user, session, action, ...input }) : undefined,
    });
    const response = await verifyHosted(request, deps);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const result = await response.json();
    if (!response.ok) assert.deepEqual(result, { ok: false });
    return { status: response.status, result };
  }
  return {
    calls,
    outbound,
    call,
    sequence: () => calls.map(({ args }) => args.p_action ?? "budget"),
  };
}

test("hosted verification requires server authorization and a valid user and session", async () => {
  const f = fixture();
  assert.equal((await f.call("status", {}, { method: "GET" })).status, 405);
  for (const headers of [
    { authorization: "" },
    { apikey: "" },
    { authorization: "Bearer anonymous" },
    { apikey: "different" },
  ]) {
    assert.equal((await f.call("status", {}, { headers })).status, 401);
  }
  const missing = fixture({ config: { serviceKey: "" } });
  assert.equal((await missing.call("status")).status, 401);
  for (const input of [
    { user: "other" },
    { user: null },
    { session: "" },
    { session: [session] },
    { session: null },
  ]) {
    assert.equal((await f.call("status", input)).status, 400);
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.outbound, []);
});

test("invalid codes, device IDs and internal actions never reach an RPC or SMS provider", async () => {
  const f = fixture();
  for (const action of ["allowed", "queued", "other"])
    assert.equal((await f.call(action)).status, 400);
  for (const action of ["approve", "check", "deny", "revoke"]) {
    for (const value of [null, "invalid", [id]])
      assert.equal((await f.call(action, { id: value, code: "123456" })).status, 400);
  }
  for (const action of ["approve", "check", "verify"]) {
    for (const code of ["12345", "1234567", "12345a", 123456, null])
      assert.equal((await f.call(action, { id, code })).status, 400);
  }
  for (const code of ["123456", "a".repeat(31), "g".repeat(32), [user]])
    assert.equal((await f.call("recover", { code })).status, 400);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.outbound, []);
});

test("status returns only the masked destination and public verification state", async () => {
  const state = {
    ok: true,
    enabled: true,
    required: true,
    trusted: false,
    sms: true,
    canManage: false,
    fresh: true,
    remaining: 3,
    maskedPhone: "••••1234",
    devices: [],
    pending: [],
  };
  const f = fixture({
    actions: {
      status: {
        ...state,
        phone,
        hash: digest(user),
        binding: "private",
        codes: ["private"],
        session,
      },
    },
  });
  assert.deepEqual(
    (await f.call("status", { phone: "ignored", maskedPhone: "ignored" })).result,
    state,
  );
  assert.deepEqual(f.calls, [
    {
      name: "kova_hosted_verification",
      args: { p_user: user, p_session: session, p_action: "status", p_input: {} },
    },
  ]);
  for (const status of [
    { ok: false },
    { ok: true },
    { ...state, enabled: "yes" },
    { ...state, required: null },
  ]) {
    assert.equal((await fixture({ actions: { status } }).call("status")).status, 403);
  }
});

test("enable and rotate each generate eight unique recovery codes and persist only digests", async () => {
  const f = fixture({ actions: { enable: accepted, rotate: accepted, recover: accepted } });
  const all = new Set();
  for (const action of ["enable", "rotate"]) {
    const { status, result } = await f.call(action, {
      codes: ["client supplied"],
      hashes: [digest(user)],
    });
    assert.equal(status, 200);
    assert.equal(result.codes.length, 8);
    for (const code of result.codes) {
      assert.match(code, /^[a-f0-9]{32}$/u);
      all.add(code);
    }
    assert.deepEqual(f.calls.at(-1).args.p_input, { hashes: result.codes.map(digest) });
  }
  assert.equal(all.size, 16);
  const code = [...all].at(-1);
  const formatted = code.toUpperCase().match(/.{4}/gu).join(" - ");
  assert.deepEqual((await f.call("recover", { code: formatted })).result, accepted);
  assert.deepEqual(f.calls.at(-1).args.p_input, { hash: digest(code) });
  for (const action of ["enable", "rotate"]) {
    const rejected = fixture({ actions: { [action]: { ok: false } } });
    assert.equal((await rejected.call(action)).status, 403);
  }
});

test("trusted-device matching uses the same hash and request ID across separate sessions", async () => {
  const f = fixture({
    actions: {
      request: { ok: true, id },
      approve: accepted,
      check: accepted,
      deny: accepted,
      revoke: accepted,
      trust: accepted,
      disable: accepted,
    },
  });
  const { result } = await f.call("request", { hash: digest("000000"), id: other });
  assert.equal(result.id, id);
  assert.match(result.code, /^\d{6}$/u);
  const hash = digest(result.code);
  assert.deepEqual(f.calls[0].args.p_input, { hash });
  await f.call("approve", { session: other, id, code: result.code });
  await f.call("check", { id, code: result.code });
  for (const [index, p_session] of [
    [1, other],
    [2, session],
  ]) {
    assert.deepEqual(f.calls[index].args, {
      p_user: user,
      p_session,
      p_action: index === 1 ? "approve" : "check",
      p_input: { id, hash },
    });
  }
  for (const action of ["deny", "revoke", "trust", "disable"]) {
    assert.equal(
      (await f.call(action, { id, code: result.code, phone, approved: true })).status,
      200,
    );
    assert.deepEqual(
      f.calls.at(-1).args.p_input,
      action === "deny" || action === "revoke" ? { id } : {},
    );
  }
  const malformed = fixture({ actions: { request: { ok: true, id: "invalid" } } });
  assert.equal((await malformed.call("request")).status, 403);
});

test("attempts that the database denies never issue approvals, codes or delivery requests", async () => {
  for (const action of [
    "trust",
    "request",
    "approve",
    "check",
    "recover",
    "verify",
    "send",
    "revoke",
    "disable",
    "deny",
  ]) {
    const f = fixture({ actions: { [action]: { ok: false, phone, id, code: "secret" } } });
    const code = action === "recover" ? "a".repeat(32) : "000007";
    assert.equal((await f.call(action, { code, id, attempts: 0, queued: true })).status, 403);
    assert.deepEqual(f.sequence(), [action]);
    assert.equal(f.outbound.length, 0);
    assert.equal(Object.hasOwn(f.calls[0].args.p_input, "attempts"), false);
    assert.equal(Object.hasOwn(f.calls[0].args.p_input, "queued"), false);
  }
});

test("SMS uses the database destination, a shared delivery budget and a session-bound code", async () => {
  let queuedHash;
  const f = fixture({
    actions: {
      send: { ok: true, phone: phone.slice(1) },
      queued: ({ p_input }) => {
        queuedHash = p_input.hash;
        return accepted;
      },
      verify: ({ p_input }) => ({ ok: p_input.hash === queuedHash }),
    },
  });
  const result = await f.call("send", {
    phone: "+15550109999",
    to: "+15550109999",
    message: "unexpected",
    hash: "ignored",
  });
  assert.deepEqual(result, { status: 200, result: accepted });
  assert.deepEqual(f.sequence(), ["send", "budget", "queued"]);
  assert.equal(f.outbound.length, 1);
  const [{ url, init }] = f.outbound;
  assert.equal(url, "https://api.contiguity.com/send/text");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers.authorization, "Bearer " + apiKey);
  const { to, message } = JSON.parse(init.body);
  assert.equal(to, phone);
  assert.doesNotMatch(message, /unexpected/);
  const code = message.match(/\b\d{6}\b/u)?.[0];
  assert.ok(code);
  const hash = sign("hosted-sms:" + user + ":" + session + ":" + code);
  assert.deepEqual(f.calls[0].args.p_input, { hash });
  assert.deepEqual(f.calls[2].args.p_input, { hash });
  assert.equal(f.calls[1].name, "kova_reserve_sms_delivery");
  assert.equal(f.calls[1].args.p_destination_hash, sign("destination:" + phone));
  assert.match(f.calls[1].args.p_request_hash, /^[a-f0-9]{64}$/u);
  assert.equal((await f.call("verify", { code, session: other })).status, 403);
  assert.equal((await f.call("verify", { code, user: other })).status, 403);
  assert.deepEqual(await f.call("verify", { code }), { status: 200, result: accepted });
  assert.deepEqual(f.calls.at(-1).args.p_input, { hash });
  assert.equal(f.outbound.length, 1);
});

test("missing credentials, an invalid linked phone or exhausted budget blocks SMS before delivery", async () => {
  for (const config of [
    { apiKey: "" },
    { secret: "" },
    { secret: "invalid" },
    { secret: "v1,whsec_YQ==" },
  ]) {
    const f = fixture({ config });
    assert.equal((await f.call("send")).status, 503);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.outbound, []);
  }
  for (const value of ["", null, "+0000000000", "555-0100", 1234567890]) {
    const f = fixture({ actions: { send: { ok: true, phone: value } } });
    assert.equal((await f.call("send", { phone })).status, 403);
    assert.deepEqual(f.sequence(), ["send"]);
    assert.deepEqual(f.outbound, []);
  }
  for (const budget of [false, null, 1, "true", { ok: true }]) {
    const f = fixture({ actions: { send: { ok: true, phone } }, budget });
    assert.equal((await f.call("send")).status, 429);
    assert.deepEqual(f.sequence(), ["send", "budget"]);
    assert.deepEqual(f.outbound, []);
  }
});

test("failed, throttled and malformed provider responses never mark an SMS code queued or retry delivery", async () => {
  for (const [delivery, expected] of [
    [() => new Response(null, { status: 402 }), 429],
    [() => new Response(null, { status: 429 }), 429],
    [() => new Response(null, { status: 500 }), 503],
    [() => new Response("invalid JSON"), 503],
    [() => Response.json({ ok: true }), 503],
    [() => Response.json({ ...receipt, data: { ...receipt.data, message_id: "" } }), 503],
    [
      () =>
        Response.json({ ...receipt, data: { ...receipt.data, delivery: { status: "failed" } } }),
      503,
    ],
    [
      () => {
        throw new Error("provider unavailable");
      },
      503,
    ],
  ]) {
    const f = fixture({ actions: { send: { ok: true, phone }, queued: accepted }, delivery });
    assert.equal((await f.call("send")).status, expected);
    assert.deepEqual(f.sequence(), ["send", "budget"]);
    assert.equal(f.outbound.length, 1);
  }
  const stale = fixture({ actions: { send: { ok: true, phone }, queued: { ok: false } } });
  assert.equal((await stale.call("send")).status, 403);
  assert.deepEqual(stale.sequence(), ["send", "budget", "queued"]);
  assert.equal(stale.outbound.length, 1);
});
