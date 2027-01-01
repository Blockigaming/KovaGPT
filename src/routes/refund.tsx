import "./privacy.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LegalDoc, LegalDocEndnote, LegalDocHero } from "@/components/public/LegalDoc";
import type { LegalDocSection } from "@/components/public/LegalDoc";
import { PublicShell } from "@/components/public/PublicShell";

const SECTIONS: readonly LegalDocSection[] = [
  { id: "refunds", label: "Refund requests" },
  { id: "payments", label: "Payments" },
  { id: "cancel-subscription", label: "Cancel subscription" },
];

export const Route = createFileRoute("/refund")({
  head: () => ({
    meta: [
      { title: "KovaGPT Refunds" },
      {
        name: "description",
        content: "How KovaGPT handles subscription cancellations and refund requests.",
      },
      { property: "og:title", content: "Refund Policy - KovaGPT" },
      {
        property: "og:description",
        content: "How KovaGPT handles subscription cancellations and refund requests.",
      },
      { property: "og:url", content: "https://kovagpt.com/refund" },
    ],
    links: [
      { rel: "canonical", href: "https://kovagpt.com/refund" },
      {
        rel: "preload",
        href: "/fonts/dm-sans-variable.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
    ],
  }),
  component: RefundPage,
});

function RefundPage() {
  return (
    <PublicShell fullWidthHeader decorativeMotion={false}>
      <main
        id="main-content"
        tabIndex={-1}
        className="kova-privacy-page kova-refund-page min-w-0 flex-1"
      >
        <LegalDocHero
          eyebrow="KovaGPT legal"
          title="Refund Policy"
          description="How KovaGPT handles subscription cancellations and refund requests."
        />
        <LegalDoc sections={SECTIONS} trackSectionOnScroll={true}>
          <section id="refunds" data-legal-section className="legal-section">
            <h2>Refund requests</h2>
            <p>
              KovaGPT subscriptions help provide access to AI tools, usage limits, image generation,
              file uploads, and other premium features.
            </p>
            <p>
              Subscriptions can be canceled from your account settings. Canceling a subscription
              stops future renewals but does not automatically refund past payments.
            </p>
            <p>
              Refunds may be reviewed on a case-by-case basis. If you believe you were charged by
              mistake, had a billing issue, or could not access paid features after payment, contact{" "}
              <a href="mailto:support@kovagpt.com">support@kovagpt.com</a> with your account email
              and a description of the issue.
            </p>
            <p>
              For Stripe-billed purchases, KovaGPT reserves the right to deny refund requests if the
              paid features were used, if the request appears abusive, or if the request does not
              meet our refund standards. For purchases billed by Apple when offered, request a
              refund through <a href="https://reportaproblem.apple.com/">Apple's refund service</a>;
              eligibility is determined by Apple, subject to applicable law.
            </p>

            <p>
              Nothing in this policy limits a refund or other consumer right that applies under law.
              Do not send a full payment-card number, password or security code when requesting
              billing support.
            </p>
          </section>
          <section id="payments" data-legal-section className="legal-section">
            <h2>Payments</h2>
            <p>
              Paid subscriptions are processed through a secure payment provider. KovaGPT does not
              directly store your full credit card number.
            </p>
          </section>
          <section id="cancel-subscription" data-legal-section className="legal-section">
            <h2>Cancel Subscription</h2>
            <p>
              You can cancel your KovaGPT subscription from your account settings. Canceling stops
              future renewals, but your current plan may remain active until the end of the billing
              period. If you need help canceling, contact{" "}
              <a href="mailto:support@kovagpt.com">support@kovagpt.com</a>.
            </p>
            <p>
              If your subscription was purchased through Apple, cancel renewal in
              <a href="https://apps.apple.com/account/subscriptions/">
                {" "}
                Apple subscription settings
              </a>
              . Deleting your KovaGPT account does not cancel an Apple subscription.
            </p>
          </section>
        </LegalDoc>
        <LegalDocEndnote>
          <Link to="/">Back to KovaGPT</Link>
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/terms">Terms of Service</Link>
        </LegalDocEndnote>
      </main>
    </PublicShell>
  );
}
