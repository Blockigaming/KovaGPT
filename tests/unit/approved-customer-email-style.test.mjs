import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  APPROVED_HOSTED_EMAIL_SLUGS,
  styleApprovedHostedEmail,
} from "../../src/lib/kova-approved-customer-email-style.mjs";
import { renderTeamInvitation } from "../../src/lib/team-invitation-policy.mjs";
import { renderKovaAccountEmail } from "../../src/lib/kova-account-email.server.mjs";

const hosted = JSON.parse(
  await readFile(new URL("../fixtures/approved-hosted-email-input.json", import.meta.url), "utf8"),
);
const unstyled = (html) => html.replace(/\bstyle="[^"]*"/gu, 'style=""');
const headings =
  /<h1\b[^>]*style="font-family:[^"]*system-ui[^"]*font-size:28px!important;font-weight:400!important;line-height:36px!important;letter-spacing:-\.002em!important;/u;
const brand =
  /<\w+\b[^>]*style="font-family:[^"]*system-ui[^"]*font-weight:400!important;letter-spacing:-\.002em!important;[^"]*"[^>]*>\s*KovaGPT(?:\s*· Account security|\s*(?:&copy;|©) 2026)?\s*<\//gu;
test("all seven hosted styles preserve every non-style byte, links, and provider substitutions", () => {
  assert.deepEqual(hosted.map((row) => row.slug).sort(), [...APPROVED_HOSTED_EMAIL_SLUGS].sort());
  for (const row of hosted) {
    const result = styleApprovedHostedEmail(row.slug, row.html);
    assert.equal(unstyled(result), unstyled(row.html), row.slug);
    assert.match(result, headings, row.slug);
    assert.equal([...result.matchAll(brand)].length, 4, row.slug);
    assert.match(result, /bgcolor="#ededed" style="[^"]*border-radius:16px/, row.slug);
    if (["confirm-sign-up", "magic-link-or-otp", "reset-password"].includes(row.slug)) {
      assert.match(result, /<a\b[^>]*style="[^"]*border-radius:999px/, row.slug);
      assert.match(result, /bgcolor="#181818" style="[^"]*border-radius:999px/, row.slug);
    }
  }
});
test("hosted conversion rejects unsupported or structurally changed inputs", () => {
  assert.throws(() => styleApprovedHostedEmail("invite-user", hosted[0].html), /unsupported/);
  assert.throws(
    () => styleApprovedHostedEmail(hosted[0].slug, "<p>Unexpected</p>"),
    /shape_changed/,
  );
});
test("both seat invitations use the approved heading and regular wordmark without changing acceptance", () => {
  for (const seat of ["standard", "premium"]) {
    const message = renderTeamInvitation({
      teamName: "Design & QA",
      email: "owner@example.invalid",
      seat,
    });
    assert.match(message.html, headings);
    assert.equal([...message.html.matchAll(brand)].length, 1);
    assert.match(message.html, /border-radius:999px/);
    assert.match(message.html, /https:\/\/kovagpt\.com\/team/);
    assert.match(message.html, /Design &amp; QA/);
    assert.match(message.text, /You will not be charged for accepting/);
  }
});
test("three deletion notices use approved styles and existing destinations, other events are unchanged", () => {
  const base = { publicOrigin: "https://kovagpt.com", occurredAt: "2026-10-20T12:34:56.000Z" };
  for (const event of ["account_deletion_scheduled", "account_recovered", "account_deleted"]) {
    const message = renderKovaAccountEmail({
      ...base,
      event,
      ...(event === "account_deletion_scheduled"
        ? { deletionScheduledFor: "2026-11-19T12:34:56.000Z" }
        : {}),
    });
    assert.match(message.html, headings);
    assert.equal([...message.html.matchAll(brand)].length, 1);
    assert.match(message.html, /<td class="kova-detail" style="[^"]*border-radius:16px/);
    assert.match(message.html, /<a class="kova-button"[^>]*style="[^"]*border-radius:999px/);
    assert.match(
      message.html,
      event === "account_deleted"
        ? /href="https:\/\/kovagpt\.com\//
        : /href="https:\/\/kovagpt\.com\/auth"/,
    );
  }
  assert.doesNotMatch(
    renderKovaAccountEmail({ ...base, event: "password_changed" }).html,
    headings,
  );
});
