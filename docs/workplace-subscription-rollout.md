# Business and Enterprise implementation and activation ledger

## Commercial contract

Business Standard: $20 USD per seat per month, two-seat minimum. Premium stays $125 monthly and $100 monthly equivalent on annual billing. Standard annual remains $240 per seat per year. Existing subscriptions keep their contracted prices until explicitly changed. The new price requires the active recurring USD Stripe lookup key kova_business_standard_monthly at exactly 2,000 cents per month. Existing checkout validation rejects missing, ambiguous or mismatched prices. Never transfer the original lookup key away from existing subscriptions or change existing quantities without explicit customer authorization.

Enterprise: custom written agreement. Proposed recurring API-credit allocation is $100–$10,000 monthly, at 1:1 value. For a $500 monthly contract with $100 allocated to API credits, $400 funds other services and $100 is the monthly allowance. For a $15,000 monthly contract with $10,000 allocated, $5,000 funds other services. Allocation cannot be inferred from tax-inclusive payment, seat-only charges or an untrusted request. Included credits expire at their billing-period boundary without rollover; purchased balances remain distinct.

## Implementation ledger

| Requirement                                | Current source status and release gate                                                                                                                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Business billing, seat tiers, invitations  | Existing workspace checkout, reconciliation and invitation services reused. New monthly price and legacy recognition implemented; provision and verify actual price before sale.                     |
| Private-by-default training exclusion      | Requires enforceable organization data-use policy and verified provider terms; not established.                                                                                                      |
| Shared Kovas, projects and templates       | Project and sharing foundations exist; unified organization ownership, authorization and isolation need completion.                                                                                  |
| Company Knowledge                          | Existing connected-file and search foundations; approved tenant knowledge index, permissions refresh and retrieval isolation not established.                                                        |
| Admin, seat allocation, usage and spend    | Team and organization administration foundations; unified entitlement and usage administration requires integration.                                                                                 |
| Shared usage credits and invoicing         | Existing seat billing and separate developer funding; shared workspace budgets and reconciliation need integration.                                                                                  |
| Domain verification and SAML SSO           | Domain and SSO configuration foundation; actual IdP login, membership and paid-plan gating require verification.                                                                                     |
| DPAs, SOC 2 Type II, ISO                   | Actual signed agreements and independent certification required; source code cannot establish certification.                                                                                         |
| Higher limits and Premium                  | Existing seat tier handling; requested per-seat limits and agent capacities must be enforced and verified.                                                                                           |
| SCIM                                       | Existing bounded adapter, disabled by default; verify IdP mapping, entitlement and isolation before activation.                                                                                      |
| Granular RBAC                              | Owner/admin/member foundation; custom role/model/tool restrictions not verified.                                                                                                                     |
| Compliance API and audit logs              | Existing audit metadata; complete export, monitoring, access and retention not verified.                                                                                                             |
| EKM                                        | Customer key lifecycle, isolation, rotation, revocation and recovery required.                                                                                                                       |
| Custom retention and ZDR                   | Retention drafts do not enforce deletion. Require data-flow, legal-hold, backup, provider and deletion verification.                                                                                 |
| Regional residency                         | Verify actual infrastructure and data paths before making any regional commitment.                                                                                                                   |
| IP allowlisting and mobile management      | Requires server-side enforcement and verified device-management integration.                                                                                                                         |
| Healthcare and BAA                         | Actual legal agreements and technical/provider readiness required.                                                                                                                                   |
| Dedicated compute, 128K Instant, Ultrafast | Verify capacity, routing, context and contractual rights.                                                                                                                                            |
| Coding-only seats                          | Separate entitlement, metering, revocation and checkout integration required.                                                                                                                        |
| Onboarding and 24/7 SLAs                   | Actual staffing, escalation, measurement and signed commitments required.                                                                                                                            |
| Monthly Enterprise API credits             | Quote validation and conditional public/Terms copy implemented. Durable paid-cycle grants, atomic reservation/spend and expiry, refund handling and tenant isolation not implemented by this change. |

## Credit runtime acceptance

Reuse developer billing rather than an unrestricted second balance. Link verified contract and signed paid-invoice event to the exact organization/developer account; freeze the monthly period and allocation; enforce unique grants per period; prohibit reservations at or after expiry; spend included credits before purchased balances; preserve in-flight holds after expiry; make settlement and expiry atomic/idempotent; never return released expired credit to spendable balance; reconcile verified refund/cancellation/risk events. Test concurrent settlement, duplicate events, expiry boundaries, tenant isolation, plan changes, unpaid invoices and provider failures. No live grant or spending authorization is implied by quote validation.

## December 2 billing configuration and checkout invitations

The live Stripe catalog now contains active price `price_1UiEUmAEZlsb6DBYdTOpmoMZ`, with lookup key
`kova_business_standard_monthly`, USD 2,000 cents, monthly licensed quantity, per-unit billing,
and tax-exclusive behavior matching the legacy Standard price. The existing product and both
legacy prices remain intact. No customer payment or subscription modification was made.

Business buyers select invitee email addresses and seat types before checkout. The server
validates capacity including the owner seat, rejects duplicates and the owner's email, and stores
the normalized selection in the existing immutable checkout-generation record. The owner can
confirm delivery after the exact live, completed, paid subscription checkout is verified.
The prepaid-only invitation action cannot initiate a Stripe quantity increase. No invitee is
charged for accepting. Personal subscription checkout is unchanged.

Enterprise negotiations and workspace activation are implemented in the existing PR #800
sales pipeline. Preserve its stored requests, fixed developer mailbox, explicit owner quote
approval, verified customer acceptance and paid-invoice activation. Do not create a parallel
sales database or duplicate enterprise endpoint. A custom workspace subscription includes
member invitations within its agreed capacity without separate per-member charges. The existing
100-member Enterprise contract cap, monthly credit enforcement and remaining workplace security
requirements need additional integrated verification. No actual customer offer has been sent.
