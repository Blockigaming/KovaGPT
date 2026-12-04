import {
  ArrowUpRight,
  BriefcaseBusiness,
  CircleHelp,
  FileText,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { PublicShell } from "./PublicShell";
import "./contact-directory.css";

const contacts = [
  {
    title: "Product & account support",
    description: "Get help with your account, subscriptions, features and troubleshooting.",
    label: "Contact support",
    href: "/contact-support",
    icon: CircleHelp,
  },
  {
    title: "Business & enterprise",
    description: "Explore workplace access, organizational requirements, and enterprise options.",
    label: "Explore business",
    href: "/business/enterprise",
    icon: BriefcaseBusiness,
  },
  {
    title: "Press & company",
    description:
      "Find information about KovaGPT and the appropriate channel for media and company inquiries.",
    label: "Press information",
    href: "/company/press",
    icon: FileText,
  },
  {
    title: "Privacy & security",
    description:
      "Find information about data controls or report a security issue through the published support channel.",
    label: "Security information",
    href: "/security/vulnerability-reporting",
    icon: ShieldCheck,
  },
] as const;

const resources = [
  ["Help Center", "/help"],
  ["Frequently asked questions", "/resources/faq"],
  ["Service status", "/status"],
] as const;

export function ContactDirectory() {
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="contact-directory">
        <section className="contact-hero">
          <p className="contact-kicker">KovaGPT</p>
          <h1>Contact KovaGPT</h1>
          <p className="contact-intro">
            Find the right place to get help, connect with our team, or learn more about KovaGPT.
          </p>
        </section>
        <section className="contact-grid" aria-label="Contact options">
          {contacts.map((item) => {
            const Icon = item.icon;
            return (
              <article className="contact-card" key={item.href}>
                <span className="contact-icon" aria-hidden="true">
                  <Icon size={26} strokeWidth={1.6} />
                </span>
                <div>
                  <h2>{item.title}</h2>
                  <p>{item.description}</p>
                </div>
                <a className="contact-link" href={item.href}>
                  {item.label} <ArrowUpRight size={16} strokeWidth={1.6} aria-hidden="true" />
                </a>
              </article>
            );
          })}
        </section>
        <section className="contact-email" aria-labelledby="email-title">
          <div className="email-copy">
            <span className="contact-icon" aria-hidden="true">
              <Mail size={26} strokeWidth={1.6} />
            </span>
            <div>
              <h2 id="email-title">Prefer email?</h2>
              <p>Reach KovaGPT through our published support address.</p>
              <a className="email-address" href="mailto:support@kovagpt.com">
                support@kovagpt.com
              </a>
            </div>
          </div>
          <a className="contact-pill" href="mailto:support@kovagpt.com">
            Email KovaGPT <ArrowUpRight size={16} strokeWidth={1.6} aria-hidden="true" />
          </a>
        </section>
        <section className="contact-help" aria-labelledby="before-title">
          <h2 id="before-title">Before you reach out</h2>
          <p>
            Include a short description, the affected page, and any visible error reference. Never
            include passwords, API keys, session tokens, or full card details.
          </p>
          <div className="contact-resources">
            {resources.map(([label, href]) => (
              <a href={href} key={href}>
                {label} <ArrowUpRight size={15} strokeWidth={1.6} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
