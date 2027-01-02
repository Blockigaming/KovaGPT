import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  isEnterpriseTeamSize,
  isEnterpriseTeamSizePayload,
} from "../../src/lib/enterprise-team-size.mjs";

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

test("enterprise requests select their own server-owned fixed recipient", async () => {
  const registry = await readFile("src/lib/email-templates/registry.ts", "utf8");
  assert.match(notification, /to:\s*"developer@kovagpt\.com"/);
  assert.match(registry, /"enterprise-contact-notification": enterpriseTemplate/);
  assert.match(route, /body\.variant === "enterprise"/);
  assert.match(
    route,
    /sendToFixedRecipient\(\{[\s\S]*?templateName: "enterprise-contact-notification"/,
  );
  assert.match(route, /sendToFixedRecipient\(\{[\s\S]*?templateName: "help-contact-notification"/);
  assert.match(route, /replyTo:\s*args\.data\.email/u);
  assert.doesNotMatch(route, /enqueue_email|KOVA_EMAIL_QUEUE_ENABLED/u);
  assert.match(route, /\["name", "company", "teamSize"\]/);
  assert.doesNotMatch(route, /to:\s*body\./);
  assert.doesNotMatch(route, /templateName:\s*body\./);
});

test("Enterprise inquiry accepts exact positive headcounts and preserves legacy clients", async () => {
  const dialog = await readFile("src/components/EnterpriseContactDialog.tsx", "utf8");
  assert.match(route, /\.refine\(isEnterpriseTeamSizePayload\)/);
  assert.match(
    dialog,
    /name="requestedSeats"\s+required\s+type="number"\s+min=\{1\}\s+max=\{100000\}/,
  );
  assert.match(dialog, /requestedSeats: Number\(fields\.requestedSeats\)/);
  assert.match(dialog, /enterpriseRequestSchema\.safeParse/);
  assert.match(route, /\["name", "company", "teamSize"\]/);
  for (const value of ["1", "37", "1250", "999999999"]) {
    assert.equal(isEnterpriseTeamSize(value), true);
    assert.equal(isEnterpriseTeamSizePayload(value), true);
  }
  for (const value of ["2-49", "50-249", "250-999", "1000+"]) {
    assert.equal(isEnterpriseTeamSize(value), false);
    assert.equal(isEnterpriseTeamSizePayload(value), true);
  }
  assert.equal(isEnterpriseTeamSize(""), false);
  assert.equal(isEnterpriseTeamSizePayload(""), true);
  for (const value of ["0", "-1", "1.5", "1e3", "01", "1000000000", "abc", " 1", 1, null]) {
    assert.equal(isEnterpriseTeamSize(value), false);
    assert.equal(isEnterpriseTeamSizePayload(value), false);
  }
});
