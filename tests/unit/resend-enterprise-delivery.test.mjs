import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { receiveEnterpriseDelivery } from "../../src/lib/resend-enterprise-delivery.server.mjs";

const now = Date.parse("2026-12-04T19:00:00.000Z");
const key = Buffer.from("fixture-only-signing-key-32-bytes");
const secret = `whsec_${key.toString("base64")}`;
const requestId = "b953db64-a875-41ce-9e52-27d613b225dd";
const providerId = "967505a5-aa8e-4646-8187-4157ea29dce7";
const payload = {
  type: "email.delivered",
  data: {
    subject: `KovaGPT Enterprise request ${requestId}`,
    from: "KovaGPT <noreply@kovagpt.com>",
    to: ["developer@kovagpt.com"],
    email_id: providerId,
  },
};
function request(event = payload, { offset = 0, tamper = false } = {}) {
  const raw = JSON.stringify(event, null, 2);
  const id = "msg_fixture";
  const timestamp = (now + offset) / 1000;
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest("base64");
  return new Request("https://kovagpt.com/api/public/email/enterprise-delivery", {
    method: "POST",
    body: tamper ? `\ufeff${raw}` : raw,
    headers: {
      "svix-id": id,
      "svix-timestamp": String(timestamp),
      "svix-signature": `v2,unused v1,${signature}`,
    },
  });
}

test("Resend receipts verify the raw bytes and settle only the exact Enterprise intake", async () => {
  const records = [];
  const receive = (input) =>
    receiveEnterpriseDelivery(input, {
      secret,
      now: () => now,
      record: async (record) => records.push(record),
    });
  assert.equal((await receive(request())).status, 200);
  assert.equal((await receive(request({ ...payload, type: "email.suppressed" }))).status, 200);
  assert.equal((await receive(request({ ...payload, type: "email.sent" }))).status, 200);
  assert.equal(
    (await receive(request({ ...payload, data: { ...payload.data, to: ["other@example.test"] } })))
      .status,
    200,
  );
  assert.equal((await receive(request(payload, { tamper: true }))).status, 401);
  assert.equal((await receive(request(payload, { offset: -301_000 }))).status, 401);
  assert.deepEqual(records, [
    { requestId, providerId, deliveredAt: new Date(now).toISOString(), errorCode: null },
    { requestId, providerId, deliveredAt: null, errorCode: "provider_suppressed" },
  ]);
});

test("a provider receipt that races send settlement requests a retry without leaking data", async () => {
  const response = await receiveEnterpriseDelivery(request(), {
    secret,
    now: () => now,
    record: async () => {
      throw new Error("private fixture message contents");
    },
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, error: "enterprise_delivery_pending" });
  const unconfigured = await receiveEnterpriseDelivery(request(), {
    record: async () => assert.fail("unconfigured endpoint cannot write"),
  });
  assert.equal(unconfigured.status, 503);
});
