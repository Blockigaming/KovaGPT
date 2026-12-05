// Public scope and quote policy only, not runtime entitlements or certifications.
export const WORKPLACE_REQUIREMENTS = Object.freeze([
  "Default exclusion of workspace inputs, prompts and outputs from model training",
  "Shared workspace for custom Kovas, projects and chat templates",
  "Company Knowledge from approved organizational files and connections",
  "Central administration of membership, seat tiers, usage and spending",
  "Unified invoicing and shared additional usage credits",
  "Domain verification and SAML SSO",
  "Data Processing Agreements and independently verified SOC 2 Type II and ISO compliance",
  "Higher message, coding and Work agent allowances, including Premium seat options",
]);

export const ENTERPRISE_REQUIREMENTS = Object.freeze([
  "SCIM automated identity provisioning and deprovisioning",
  "Granular role-based access control for models, search, projects and connections",
  "Compliance API, audit logs, controlled export and data-loss monitoring",
  "Enterprise Key Management with organization-controlled encryption keys",
  "Enforced custom retention and eligible zero-data-retention workflows",
  "Regional data residency subject to verified infrastructure availability",
  "IP allowlisting and eligible managed mobile-device access",
  "Healthcare compliance and signed Business Associate Agreements where eligible",
  "Dedicated capacity, expanded 128K Instant context and Ultrafast processing",
  "Specialized coding-only seats with usage-based billing",
  "Dedicated account management, onboarding and contracted 24/7 support and service levels",
]);

export const ENTERPRISE_API_CREDIT_MIN_CENTS = 10_000;
export const ENTERPRISE_API_CREDIT_MAX_CENTS = 1_000_000;
export const ENTERPRISE_API_CREDIT_RANGE = "$100–$10,000";
export const ENTERPRISE_API_CREDIT_COPY =
  "Planned monthly API credits: $100–$10,000, depending on the paid API-credit allocation in your custom agreement. Unused monthly credits do not roll over.";

/**
 * Validate a USD monthly contract quote in integer cents. The separately
 * allocated portion of the paid recurring contract funds credits dollar for
 * dollar. This calculation never issues funds or authorizes API access.
 * Taxes, seat-only charges and one-time fees are not credit allocations.
 */
export function quoteEnterpriseMonthlyCredits(monthlyFeeCents, apiAllocationCents) {
  if (
    !Number.isSafeInteger(monthlyFeeCents) ||
    !Number.isSafeInteger(apiAllocationCents) ||
    apiAllocationCents < ENTERPRISE_API_CREDIT_MIN_CENTS ||
    apiAllocationCents > ENTERPRISE_API_CREDIT_MAX_CENTS ||
    apiAllocationCents > monthlyFeeCents
  )
    throw new Error("Enterprise monthly API-credit allocation is invalid.");
  return {
    monthlyFeeCents,
    apiAllocationCents,
    serviceFeeCents: monthlyFeeCents - apiAllocationCents,
    monthlyCreditsCents: apiAllocationCents,
    rollover: false,
  };
}
