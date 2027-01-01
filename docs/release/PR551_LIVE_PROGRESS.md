# PR551 live website and Work progress

## Included behavior

While Kova searches the web, each website the search provider reports gets its
own live row under "Searching the web". A source that was only returned is
labeled as found; it is never described as a page visit. One website keeps one
row, at most 12 are shown for a search, and every row settles when the search
ends. Only hostnames are kept. Rows never contain tool arguments, page text,
credentials, full URLs, or private reasoning.

Work executions persist a public activity projection in the existing owner-scoped
event journal. The selected run refreshes this projection every two seconds while
work is running, using a cursor, then stops at completion. Deploy the app and Work
runner from the same qualified source so newly executed steps include it.

The account plan is checked again as soon as the device is back online.

The rest of this branch's original scope (the immediate chat stream, full-page
Stripe checkout, plan checks before checkout, and GitHub sign-in) is already
provided by the current main branch and is not repeated here.

## Required billing release qualification

A read-only inspection of KovaGPT's live Stripe account on 2026-11-02 found the
approved active portal `bpc_1UB2ZxAEZlsb6DBYU3PoJJPU` allowed `quantity`, but not
`price`, in `features.subscription_update.default_allowed_updates`. That blocks
Plus/Pro switching. The two configured monthly USD prices are active and belong
to the expected products. No customer payment or plan was changed to inspect this.

During the authorized billing rollout, with the existing server-only restricted
key and approved portal ID bound in the operator environment, run:

```bash
node scripts/release/billing-portal-plan-change.mjs --review
node scripts/release/billing-portal-plan-change.mjs --apply
node scripts/release/billing-portal-plan-change.mjs --verify
```

The helper verifies the account and catalog, adds the two existing price choices,
and preserves other portal settings. It does not create prices, alter amounts,
change cancellation/proration/trial terms, create subscriptions, or make a payment.
`--verify` fails until both plan choices are configured. Keep the configured
portal ID and the compiled Stripe publishable key bound to the same account.

This change does not enable the monthly billing runtime, apply migrations, change a
live portal, or make a payment.

## Acceptance before declaring the live release complete

- In the signed-in candidate, search for several sites and inspect each website
  row before the answer finishes. Check Stop and account switching.
- Run a prepared Work action and verify new journal events appear without pressing
  Refresh. Confirm approvals and takeover still pause execution.
- Verify `--verify` passes on the actual configured portal.
