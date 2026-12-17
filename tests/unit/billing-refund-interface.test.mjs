import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { reactFixture, text } from "../helpers/kova-react-fixture.mjs";
import { formatDisplayDateTime } from "../../src/lib/time-format.ts";

const settings = readFileSync("src/components/SettingsDialog.tsx", "utf8");
const expression = settings.match(/\{(subSummary\.managedByApple[\s\S]*?)\}\n\s*<\/div>/)?.[1];
assert.ok(expression, "Billing period note is present");
const evaluatePeriodNote = new Function(
  "subSummary",
  "settings",
  "formatDisplayDateTime",
  `return (${expression});`,
);
const currentPeriodEnd = "2026-11-15T12:00:00Z";
for (const timeFormat of ["system", "12-hour", "24-hour"]) {
  const periodNote = (subSummary) =>
    evaluatePeriodNote(subSummary, { timeFormat }, formatDisplayDateTime);
  const date = new Date(currentPeriodEnd).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeFormat === "system" ? {} : { hourCycle: timeFormat === "12-hour" ? "h12" : "h23" }),
  });
  for (const trialing of [false, true]) {
    test(`scheduled cancellation is acknowledged when trialing=${trialing}, timeFormat=${timeFormat}`, () => {
      const result = periodNote({ currentPeriodEnd, trialing, cancelAtPeriodEnd: true });
      assert.equal(result, `Cancels on ${date}. You keep access until then.`);
      assert.doesNotMatch(result, /billing starts|Renews/);
    });
  }
  test(`uncanceled trial and paid renewal retain their messages with timeFormat=${timeFormat}`, () => {
    assert.equal(
      periodNote({ currentPeriodEnd, trialing: true, cancelAtPeriodEnd: false }),
      `Trial ends ${date} - billing starts then unless you cancel.`,
    );
    assert.equal(
      periodNote({ currentPeriodEnd, trialing: false, cancelAtPeriodEnd: false }),
      `Renews on ${date}.`,
    );
  });
  for (const trialing of [false, true]) {
    for (const cancelAtPeriodEnd of [false, true]) {
      test(`Apple access boundary does not assume renewal when trialing=${trialing}, cancelAtPeriodEnd=${cancelAtPeriodEnd}, timeFormat=${timeFormat}`, () => {
        const result = periodNote({
          currentPeriodEnd,
          managedByApple: true,
          trialing,
          cancelAtPeriodEnd,
        });
        assert.equal(result, `Access through ${date}. Renewal settings are managed by Apple.`);
        assert.doesNotMatch(result, /billing starts|Renews on|Trial ends|Cancels on/);
      });
    }
  }
}

test("Refund uses the explicit legal article while retaining policy text and destinations", async () => {
  const f = reactFixture("src/routes/refund.tsx", (exports) => exports.Route.component, {
    modules: {
      "@tanstack/react-router": { createFileRoute: () => (config) => config, Link: "link" },
      "@/components/public/PublicShell": { PublicShell: "shell" },
      "./privacy.css": {},
      "@/components/public/LegalDoc": {
        LegalDoc: "legal-doc",
        LegalDocHero: "legal-hero",
        LegalDocEndnote: "legal-endnote",
      },
    },
  });
  await f.flush();
  const legal = f.find("legal-doc");
  assert.equal(legal.props.trackSectionOnScroll, true);
  assert.deepEqual(
    Array.from(legal.props.sections, ({ id }) => id),
    ["refunds", "payments", "cancel-subscription"],
  );
  const normalize = (value) => value.replace(/\s+/g, " ").trim();
  const paragraphs = f
    .nodes()
    .filter((node) => node.type === "p")
    .map((node) => normalize(text(node)));
  assert.deepEqual(paragraphs, [
    "KovaGPT subscriptions help provide access to AI tools, usage limits, image generation, file uploads, and other premium features.",
    "Subscriptions can be canceled from your account settings. Canceling a subscription stops future renewals but does not automatically refund past payments.",
    "Refunds may be reviewed on a case-by-case basis. If you believe you were charged by mistake, had a billing issue, or could not access paid features after payment, contact support@kovagpt.com with your account email and a description of the issue.",
    "For Stripe-billed purchases, KovaGPT reserves the right to deny refund requests if the paid features were used, if the request appears abusive, or if the request does not meet our refund standards. For purchases billed by Apple when offered, request a refund through Apple's refund service; eligibility is determined by Apple, subject to applicable law.",
    "Nothing in this policy limits a refund or other consumer right that applies under law. Do not send a full payment-card number, password or security code when requesting billing support.",
    "Paid subscriptions are processed through a secure payment provider. KovaGPT does not directly store your full credit card number.",
    "You can cancel your KovaGPT subscription from your account settings. Canceling stops future renewals, but your current plan may remain active until the end of the billing period. If you need help canceling, contact support@kovagpt.com.",
    "If your subscription was purchased through Apple, cancel renewal in Apple subscription settings. Deleting your KovaGPT account does not cancel an Apple subscription.",
  ]);
  assert.equal(f.find("legal-hero").props.title, "Refund Policy");
  assert.deepEqual(
    f
      .nodes()
      .filter((node) => node.type === "h2")
      .map(text),
    ["Refund requests", "Payments", "Cancel Subscription"],
  );
  assert.deepEqual(
    f
      .nodes()
      .filter((node) => node.type === "a")
      .map((node) => node.props.href),
    [
      "mailto:support@kovagpt.com",
      "https://reportaproblem.apple.com/",
      "mailto:support@kovagpt.com",
      "https://apps.apple.com/account/subscriptions/",
    ],
  );
  assert.deepEqual(
    f
      .nodes()
      .filter((node) => node.type === "link")
      .map((node) => node.props.to),
    ["/", "/privacy", "/terms"],
  );
});

test("account deletion warns before confirmation and never claims Apple renewals were canceled", () => {
  const confirmation = settings.slice(
    settings.indexOf('"Schedule account deletion?"'),
    settings.indexOf('aria-label="Type DELETE to confirm"'),
  );
  assert.match(
    confirmation,
    /even final account deletion does not cancel your\s+Apple subscription/,
  );
  assert.match(confirmation, /https:\/\/apps\.apple\.com\/account\/subscriptions\//);
  assert.match(
    settings,
    /Account deletion completed\. Stripe subscriptions were canceled\. If you subscribed through Apple, cancel renewal separately/,
  );
  assert.doesNotMatch(settings, /Account deletion completed\. Active subscriptions were canceled/);
  const privacy = readFileSync("src/routes/privacy.tsx", "utf8");
  const terms = readFileSync("src/routes/terms.tsx", "utf8");
  assert.match(privacy, /If Apple in-app subscriptions are offered/);
  assert.match(privacy, /Apple\s+transaction and product identifiers/);
  assert.match(terms, /Deleting a KovaGPT account does not cancel an Apple subscription/);
});
