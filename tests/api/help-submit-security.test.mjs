import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const route = await readFile("src/routes/api/public/help-submit.ts", "utf8");
const notification = await readFile(
  "src/lib/email-templates/help-contact-notification.tsx",
  "utf8",
);
test("public support submission can send only to a fixed internal recipient", () => {
  assert.match(notification, /to:\s*"support@kovagpt\.com"/);
  assert.match(route, /if \(!entry\.to\)/);
  assert.match(route, /const recipient = entry\.to\.trim\(\)\.toLowerCase\(\)/);
  assert.match(route, /templateName:\s*"help-contact-notification"/);
  assert.doesNotMatch(route, /templateName:\s*"help-contact-autoreply"/);
  assert.doesNotMatch(route, /to:\s*body\.email/);
  assert.doesNotMatch(route, /args\.to/);
});

test("support payload remains bounded and retains the reply address", () => {
  assert.match(route, /MAX_BODY_BYTES = 32 \* 1024/);
  assert.match(route, /new TextEncoder\(\)\.encode\(rawText\)\.byteLength/);
  assert.match(route, /email:\s*z\.string\(\)\.trim\(\)\.email\(\)/);
  assert.match(route, /data:\s*body/);
});

test("support delivery goes straight to Resend and not through the owned-auth queue", () => {
  assert.match(route, /sendSupportEmail\(\{/u);
  assert.match(route, /apiKey:\s*process\.env\.RESEND_API_KEY/u);
  assert.match(route, /replyTo:\s*args\.data\.email/u);
  assert.doesNotMatch(route, /enqueue_email|KOVA_EMAIL_QUEUE_ENABLED/u);
  assert.doesNotMatch(route, /\/lovable|legacyLovable/iu);
});
