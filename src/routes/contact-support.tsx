import { createFileRoute, Link } from "@tanstack/react-router";
import { LegalArticle } from "@/components/LegalArticle";
import { PublicShell } from "@/components/public/PublicShell";

export const Route = createFileRoute("/contact-support")({
  head: () => ({
    meta: [
      { title: "KovaGPT Support" },
      {
        name: "description",
        content: "Find answers and contact KovaGPT Support for account, billing, and technical issues.",
      },
      { property: "og:title", content: "KovaGPT Support" },
      {
        property: "og:description",
        content: "Find answers and contact KovaGPT Support for account, billing, and technical issues.",
      },
      { property: "og:url", content: "https://kovagpt.com/contact-support" },
    ],
    links: [{ rel: "canonical", href: "https://kovagpt.com/contact-support" }],
  }),
  component: ContactSupportPage,
});

function ContactSupportPage() {
  return (
    <PublicShell>
      <LegalArticle>
        <header className="mb-10">
          <h1>KovaGPT Support</h1>
          <p>Find answers to your questions or get in touch with our support team.</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              to="/help"
              className="inline-flex min-h-11 items-center rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background no-underline hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              Browse the Help Center
            </Link>
            <a
              href="mailto:support@kovagpt.com"
              className="inline-flex min-h-11 items-center rounded-full bg-muted px-5 py-2 text-sm font-medium text-foreground no-underline hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              Email support
            </a>
          </div>
        </header>

        <h2>How can we help?</h2>
        <div className="grid gap-x-8 sm:grid-cols-2">
          <section>
            <h3>Account and sign-in</h3>
            <p>Get help accessing your account, signing in, or recovering access.</p>
            <p><a href="/help/account">Account help</a></p>
          </section>
          <section>
            <h3>Billing and subscriptions</h3>
            <p>Find help with charges, subscriptions, cancellations, and refund questions.</p>
            <p><a href="/help/billing">Billing help</a> · <Link to="/refund">Refund policy</Link></p>
          </section>
          <section>
            <h3>Technical issues</h3>
            <p>Find troubleshooting guidance for errors, uploads, or features that are not working.</p>
            <p><a href="/help/troubleshooting">Troubleshooting</a></p>
          </section>
          <section>
            <h3>Feedback and feature requests</h3>
            <p>Tell us what you would like to improve or report an issue you have encountered.</p>
            <p><a href="#contact-support">Contact support</a></p>
          </section>
        </div>

        <h2 id="contact-support">Contact Support</h2>
        <p>
          If you cannot find an answer in the Help Center, email{" "}
          <a href="mailto:support@kovagpt.com">support@kovagpt.com</a>.
        </p>
        <p>To help us understand your request, include:</p>
        <ul>
          <li>The email address associated with your KovaGPT account, if applicable.</li>
          <li>A brief description of the issue and when it started.</li>
          <li>The affected page, device, and browser, if relevant.</li>
          <li>Any error message and the steps needed to reproduce the issue.</li>
        </ul>
        <p>
          Screenshots can be useful, but remove private information before sending them. Never
          include passwords, verification codes, API keys, or full payment card numbers.
        </p>

        <h2>Account and Data Deletion</h2>
        <p>
          Use the account and item deletion controls in KovaGPT Settings when available. If your
          request is not covered by those controls, contact{" "}
          <a href="mailto:support@kovagpt.com?subject=Account%20Deletion%20Request">support@kovagpt.com</a>{" "}
          from the email associated with your account. We may ask you to verify account ownership.
          Some records may be retained as described in our <Link to="/privacy">Privacy Policy</Link>.
        </p>

        <h2>Additional resources</h2>
        <ul>
          <li><Link to="/help">Help Center</Link></li>
          <li><Link to="/getting-started">Getting started with KovaGPT</Link></li>
          <li><Link to="/status">KovaGPT system status</Link></li>
          <li><Link to="/privacy">Privacy Policy</Link></li>
        </ul>
      </LegalArticle>
    </PublicShell>
  );
}
