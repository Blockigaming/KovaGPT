import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const route = await readFile("src/routes/api/public/help-submit.ts", "utf8");
const notification = await readFile(
  "src/lib/email-templates/help-contact-notification.tsx",
  "utf8",
);
test("public support submission can enqueue only a fixed internal recipient", () => {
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

test("support delivery uses the Kova-owned queue and fixed-recipient template", () => {
  assert.match(route, /enqueueFixedRecipient/u);
  assert.match(route, /rpc\("enqueue_email"/u);
  assert.match(route, /KOVA_EMAIL_QUEUE_ENABLED/u);
  assert.doesNotMatch(route, /\/lovable|legacyLovable/iu);
});

test("enterprise requests select their own server-owned fixed recipient", async () => {
  const registry = await readFile("src/lib/email-templates/registry.ts", "utf8");
  assert.match(notification, /to:\s*"developer@kovagpt\.com"/);
  assert.match(registry, /"enterprise-contact-notification": enterpriseTemplate/);
  assert.match(route, /body\.variant === "enterprise"/);
  assert.match(route, /templateName:\s*"enterprise-contact-notification"/);
  assert.match(route, /templateName:\s*"help-contact-notification"/);
  assert.match(route, /\["name", "company", "teamSize"\]/);
  assert.doesNotMatch(route, /to:\s*body\./);
  assert.doesNotMatch(route, /templateName:\s*body\./);
});

test("Enterprise inquiry accepts a one-member organization without dropping existing ranges", async () => {
  const dialog = await readFile("src/components/EnterpriseContactDialog.tsx", "utf8");
  assert.ok(route.includes('z.enum(["", "1", "2-49", "50-249", "250-999", "1000+"])'));
  assert.ok(dialog.includes('<SelectItem value="1">1</SelectItem>'));
  assert.match(route, /\["name", "company", "teamSize"\]/);
});
