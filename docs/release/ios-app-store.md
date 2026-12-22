# App Store subscriptions

The iOS release uses StoreKit 2 for prices, purchase approval, restoration, and subscription management. Kova grants a plan only after the server retrieves the transaction and its current subscription status from Apple, verifies the signatures with Apple's official Node library, and applies the account-bound result to the private subscription registry.

## Configuration

Subscriptions remain unavailable until `KOVA_APP_STORE_ENABLED=true` and every required setting is valid. No production product IDs, prices, Apple account identifiers, or keys are supplied by this change.

| Variable                               | Required value                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| `KOVA_APP_STORE_ENABLED`               | `true` only after the migration and Apple configuration are ready                     |
| `KOVA_APP_STORE_ENVIRONMENT`           | `Production`; a separate staging deployment may use `Sandbox`                         |
| `KOVA_APP_STORE_APP_ID`                | Numeric App Store Connect app ID for bundle `com.kovagpt.chat`                        |
| `KOVA_APP_STORE_PLUS_PRODUCT_ID`       | Exact auto-renewable Plus product identifier                                          |
| `KOVA_APP_STORE_PRO_PRODUCT_ID`        | Exact auto-renewable Pro product identifier                                           |
| `KOVA_APP_STORE_SUBSCRIPTION_GROUP_ID` | Subscription group shared by both configured products                                 |
| `KOVA_APP_STORE_KEY_ID`                | Ten-character In-App Purchase key identifier                                          |
| `KOVA_APP_STORE_ISSUER_ID`             | In-App Purchase API issuer UUID                                                       |
| `KOVA_APP_STORE_PRIVATE_KEY`           | P-256 private key PEM from the In-App Purchase integration; server secret only        |
| `KOVA_APP_STORE_SANDBOX_ALLOWED`       | Additional explicit `true` for sandbox testing; never a production entitlement switch |

The In-App Purchase key is separate from the Sign in with Apple configuration. Configure the products and subscription group in App Store Connect, use that catalog's prices, and supply these settings through the deployment's existing secret configuration. The client shows StoreKit's localized display price and period, including the App Store purchase confirmation. It has no embedded production prices.

Apply the additive migration `20261211190000_kova_apple_store_subscriptions.sql` through the repository's normal release gates before enabling the feature. Register the HTTPS App Store Server Notifications V2 endpoint at `/api/billing/apple-notifications`. The endpoint verifies Apple's signed notification and then retrieves the current subscription state; an old notification cannot directly reactivate an old transaction. Failed verification or reconciliation returns an error so Apple can retry delivery.

Sandbox transactions are kept separate and do **not** grant production paid access. The configuration rejects sandbox use when the public origin is the production `kovagpt.com` origin. The database also excludes every Sandbox row from production tier resolution. Never change a sandbox transaction's environment to test production access. A TestFlight installation uses Apple's sandbox purchase environment and needs an appropriately isolated verification deployment for end-to-end purchase testing.

## Identity and lifecycle

- The server generates a stable random UUID for the signed-in Kova account. StoreKit sends it as `appAccountToken`; neither email nor an Apple ID is used to attach subscriptions.
- The server accepts only configured products, the configured subscription group, the expected bundle and environment, and purchased transactions with the exact account token. Family-shared Apple transactions are not attached to another Kova account.
- An original transaction is unique within an environment. A second Kova account cannot claim it. Account switches invalidate outstanding client and native operations.
- A native transaction remains unfinished until the server reconciliation succeeds. Current entitlements and unfinished transactions are checked on account binding and foreground entry. Explicit Restore purchases may prompt Apple authentication; passive checks do not call `AppStore.sync()`.
- Subscription status is refreshed before server paid-access resolution after ten minutes. Database access expires fifteen minutes after the last successful verification, or at the verified subscription/grace expiry if sooner. Refunds, revocation, billing retry without grace, expiration and upgrades cannot leave a stale grant active indefinitely.
- Database observations use an allocated ordering sequence and Apple-signed timestamps. Delayed older responses cannot undo later signed revocation evidence.
- A current Apple, Stripe, family or Team plan prevents a new iOS purchase. Existing Apple subscribers manage changes through Apple's subscription sheet. Web checkout and Stripe plan changes reject an active Apple subscription; existing Stripe invoice history remains accessible.
- Deleting the Kova account removes its private Apple account and subscription records. Apple subscription cancellation remains controlled by Apple; account deletion does not cancel App Store billing. Deleted account tokens are not silently reassigned during restore.

## Verification and release acceptance

Automated verification exercises the pinned Apple root fingerprint, ES256 request signatures, rejection of forged JWS payloads, product/environment/account checks, current-status fetching, revocation, grace periods, missing sandbox app IDs, request ordering, account-switch orchestration and cross-provider purchase guards. PGlite tests execute the complete new migration and compare Stripe resolution against the prior production resolver. They verify service-only permissions, original-transaction uniqueness, deletion fences, bans, stale status expiry and signed-timestamp ordering.

Run the focused checks from the repository root:

```sh
node --test --test-concurrency=1 tests/unit/apple-store-verification.test.mjs tests/unit/apple-store-database.test.mjs tests/unit/apple-store-orchestration.test.mjs tests/unit/billing-entitlement-runtime.test.mjs
```

Xcode build success is separate from App Store purchase acceptance. Before distribution, verify on an Apple-configured signed build: both products and localized prices, successful purchase, user cancellation, pending approval, interrupted network before acknowledgement, repeated restore, account switch during purchase, subscription upgrade/downgrade through Apple's sheet, renewal, billing grace, refund/revocation, and the correct Kova plan on the web. Verify the notification endpoint and deliberately dropped-notification recovery with current-status refresh. No live purchase, Apple enrollment, App Store submission, or actual device acceptance is established by fixture tests.

## Primary implementation references

- [Apple App Store Server Node.js library](https://github.com/apple/app-store-server-library-node)
- [Apple Root Certificates](https://www.apple.com/certificateauthority/)
- [Get All Subscription Statuses](https://developer.apple.com/documentation/appstoreserverapi/get-all-subscription-statuses)
- [App account token](https://developer.apple.com/documentation/appstoreserverapi/appaccounttoken)
- [StoreKit transactions](https://developer.apple.com/documentation/storekit/transaction)
- [Current entitlements](https://developer.apple.com/documentation/storekit/transaction/currententitlements)
