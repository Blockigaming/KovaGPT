import assert from "node:assert/strict";
import test from "node:test";
import { sendSupportEmail, SUPPORT_SENDER } from "../../src/lib/support-email.server.mjs";

const message = {
  apiKey: "test-key",
  to: "support@kovagpt.com",
  replyTo: "visitor@example.com",
  subject: "Help request",
  html: "<p>Hello</p>",
  text: "Hello",
  idempotencyKey: "help-notify-1",
};
const reply = (status, body) => new Response(JSON.stringify(body), { status });

test("a support message is sent once to the fixed recipient with the visitor as reply address", async () => {
  const calls = [];
  const id = await sendSupportEmail(message, async (url, init) => {
    calls.push([url, init]);
    return reply(200, { id: "provider-message-1" });
  });
  assert.equal(id, "provider-message-1");
  assert.equal(calls.length, 1);
  const [url, init] = calls[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers["Idempotency-Key"], "help-notify-1");
  assert.deepEqual(JSON.parse(init.body), {
    from: SUPPORT_SENDER,
    to: ["support@kovagpt.com"],
    reply_to: "visitor@example.com",
    subject: "Help request",
    html: "<p>Hello</p>",
    text: "Hello",
  });
});

test("rejections, unreadable replies and missing IDs are never reported as sent", async () => {
  for (const response of [
    () => reply(403, { message: "domain not verified" }),
    () => reply(200, {}),
    () => new Response("not json", { status: 200 }),
    () => reply(500, { id: "provider-message-1" }),
  ])
    await assert.rejects(
      sendSupportEmail(message, async () => response()),
      /support_email_not_accepted/u,
    );
});

test("without a provider key nothing is attempted", async () => {
  await assert.rejects(
    sendSupportEmail({ ...message, apiKey: undefined }, () => assert.fail("must not send")),
    /support_email_not_configured/u,
  );
});
