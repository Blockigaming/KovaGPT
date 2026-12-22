import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { useUser } from "@/components/auth/ClerkSafe";
import { CAPABILITY_REGISTRY } from "@/lib/capability-registry";
import { getSubscriptionSummary } from "@/utils/payments.functions";
import { EnterpriseContactDialog } from "@/components/EnterpriseContactDialog";
import { TEAM_PRICES } from "@/lib/team-billing-policy.mjs";
import {
  WORKPLACE_REQUIREMENTS,
  ENTERPRISE_REQUIREMENTS,
  ENTERPRISE_API_CREDIT_COPY,
} from "@/lib/workplace-offerings.mjs";

export function PublicPlans() {
  const [group, setGroup] = useState<"individual" | "business">("individual");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const { isLoaded, isSignedIn, user } = useUser();
  const owner = isLoaded && isSignedIn ? (user?.id ?? null) : null;
  const lifetime = useRef({ owner, active: true, generation: 0 });
  if (lifetime.current.owner !== owner) {
    lifetime.current.owner = owner;
    lifetime.current.generation++;
  }
  const inFlight = useRef(false);
  const summary = useServerFn(getSubscriptionSummary);
  useEffect(() => {
    const state = lifetime.current;
    state.active = true;
    return () => {
      state.active = false;
      state.generation++;
    };
  }, []);
  useEffect(() => {
    setError(null);
  }, [owner]);

  const choosePlan = async (tier: "plus" | "pro") => {
    if (!isLoaded || inFlight.current) return;
    const priceId = CAPABILITY_REGISTRY.plans[tier].lookupKey!;
    if (!owner) {
      window.location.assign(`/login?return_to=${encodeURIComponent(`/pricing?plan=${priceId}`)}`);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const generation = lifetime.current.generation;
    const current = () =>
      lifetime.current.active &&
      lifetime.current.owner === owner &&
      lifetime.current.generation === generation;
    try {
      const billing = await summary({ data: { environment: "live" } });
      if (!current()) return;
      // Inherited paid access, ambiguous histories, and existing subscriptions
      // always go through account management; never open a second subscription.
      if (
        billing.billingConflict ||
        billing.activeSubscriptionCount > 0 ||
        billing.effectiveTier !== "free"
      ) {
        window.location.assign("/settings/billing");
        return;
      }
      window.location.assign(`/subscribe?plan=${encodeURIComponent(priceId)}`);
    } catch {
      if (current())
        setError("Your plan couldn’t be verified. Try again or contact billing support.");
    } finally {
      inFlight.current = false;
      if (lifetime.current.active) setBusy(false);
    }
  };

  return (
    <section className="public-plans" aria-labelledby="public-plans-title">
      <h2 id="public-plans-title">Explore plans</h2>
      <div className="public-plan-toggle" role="group" aria-label="Plan type">
        <button
          type="button"
          aria-pressed={group === "individual"}
          onClick={() => setGroup("individual")}
        >
          Individual
        </button>
        <button
          type="button"
          aria-pressed={group === "business"}
          onClick={() => setGroup("business")}
        >
          Business and Enterprise
        </button>
      </div>
      {group === "individual" ? (
        <div className="public-plan-grid">
          {(["free", "plus", "pro"] as const).map((tier) => {
            const plan = CAPABILITY_REGISTRY.plans[tier];
            return (
              <article className="public-plan-card" key={tier}>
                <h3>{tier === "free" ? "Free" : `Kova ${plan.name}`}</h3>
                <p className="public-plan-description">
                  {tier === "free"
                    ? "A place to start"
                    : tier === "plus"
                      ? "For everyday work"
                      : "For your most ambitious work"}
                </p>
                <div className="public-plan-price">
                  ${plan.monthlyPriceUsd}
                  <span>{tier === "free" ? "" : "/month"}</span>
                </div>
                <p className="public-plan-period">
                  {tier === "free" ? "Free for everyone" : "Billed monthly in USD"}
                </p>
                {tier === "free" ? (
                  <Link to={"/signup" as never} className="public-plan-action public-primary">
                    Try KovaGPT
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="public-plan-action public-primary"
                    disabled={busy || !isLoaded}
                    onClick={() => void choosePlan(tier)}
                  >
                    {busy ? "Checking your plan…" : `Get Kova ${plan.name}`}
                  </button>
                )}
                <p className="public-plan-cancel">
                  {tier === "free" ? "No subscription required" : "Cancel through account billing"}
                </p>
                <ul className="public-plan-benefits">
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <Check size={18} aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
                <Link className="public-plan-details" to={"/help/plans" as never}>
                  View plan details
                </Link>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="public-plan-grid public-business-plans">
          <article className="public-plan-card">
            <h3>Business</h3>
            <p className="public-plan-description">For collaborative teams</p>
            <div className="public-plan-price">
              ${TEAM_PRICES.standard_month.amount / 100}
              <span>/seat/month</span>
            </div>
            <p className="public-plan-period">
              Standard seats · Billed monthly in USD · 2-seat minimum
            </p>
            <Link to="/team" className="public-plan-action public-primary">
              Get Business
            </Link>
            <p className="public-plan-cancel">
              Premium seats: ${TEAM_PRICES.premium_month.amount / 100}/seat/month
            </p>
            <p className="public-workplace-note">
              Planned Business capabilities are subject to implementation and verification.
            </p>
            <ul className="public-plan-benefits">
              <li>
                <Check size={18} aria-hidden="true" />
                <span>Shared seat billing and verified member invitations</span>
              </li>
              {WORKPLACE_REQUIREMENTS.map((feature) => (
                <li key={feature}>
                  <Check size={18} aria-hidden="true" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <p className="public-workplace-note">Choose seats and member emails before payment.</p>
          </article>
          <article className="public-plan-card">
            <h3>Enterprise</h3>
            <p className="public-plan-description">For organization-wide deployment</p>
            <div className="public-plan-price">Custom pricing</div>
            <p className="public-plan-period">One agreed workspace subscription</p>
            <button
              type="button"
              className="public-plan-action public-primary"
              onClick={() => setContactOpen(true)}
            >
              Contact KovaGPT
            </button>
            <p className="public-plan-cancel">Everything in Business, plus:</p>
            <p className="public-workplace-note">
              Planned Enterprise capabilities are subject to contract and verification.
            </p>
            <ul className="public-plan-benefits">
              <li>
                <Check size={18} aria-hidden="true" />
                <span>
                  Invite members within your contracted capacity at no additional per-member charge
                </span>
              </li>
              <li>
                <Check size={18} aria-hidden="true" />
                <span>{ENTERPRISE_API_CREDIT_COPY}</span>
              </li>
              {ENTERPRISE_REQUIREMENTS.map((feature) => (
                <li key={feature}>
                  <Check size={18} aria-hidden="true" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <Link className="public-plan-details" to={"/business/enterprise" as never}>
              View Enterprise plan
            </Link>
          </article>
        </div>
      )}
      <p className="public-plan-tax">
        Usage limits apply. Prices exclude applicable taxes. Availability depends on your account
        and configured services. Review final terms at checkout.
      </p>
      {error && (
        <p role="alert" className="public-billing-error">
          {error} <Link to="/contact-support">Contact support</Link>
        </p>
      )}
      <EnterpriseContactDialog open={contactOpen} onOpenChange={setContactOpen} />
    </section>
  );
}
