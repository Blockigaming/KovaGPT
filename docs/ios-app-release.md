# KovaGPT iOS release candidate

This release branch contains the assistant-only layout, native loading/retry screens,
bounded voice lifetime, native Apple/Google/GitHub sign-in, App Store subscriptions,
and native task notifications together. It is source code for a release candidate. It does not
represent an App Store submission, an enrolled developer account, or a production
deployment.

## Run before Apple enrollment

Use the existing `ios/KovaChat.xcodeproj` and its `KovaChat` scheme. The app opens
the existing KovaGPT deployment and uses its account, chat, and authentication
services. An empty Debug staging setting and every Release build use
`https://kovagpt.com`; the approved Debug staging option is described below.

The available pre-enrollment path is an unsigned iPhone or iPad simulator build
on a Mac with Xcode and an installed iOS simulator runtime. Apple provides
[Xcode and simulators without a paid membership](https://developer.apple.com/documentation/safari-developer-tools/installing-xcode-and-simulators).
Run these commands from the repository root:

```sh
KOVA_IOS_BUILD_DIR="$(mktemp -d -t kova-ios.XXXXXX)"
xcodebuild -project ios/KovaChat.xcodeproj -scheme KovaChat \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$KOVA_IOS_BUILD_DIR" CODE_SIGNING_ALLOWED=NO build
xcrun simctl list devices available
```

Choose an available iPhone or iPad simulator UUID from that list, then install
and launch the compiled app:

```sh
KOVA_SIMULATOR_ID="<available simulator UUID>"
xcrun simctl bootstatus "$KOVA_SIMULATOR_ID" -b
xcrun simctl install "$KOVA_SIMULATOR_ID" \
  "$KOVA_IOS_BUILD_DIR/Build/Products/Debug-iphonesimulator/KovaChat.app"
xcrun simctl launch "$KOVA_SIMULATOR_ID" com.kovagpt.chat
```

This is the app's real web-backed interface inside its native shell. Simulator
startup still needs acceptance of navigation, sign-in, chat, voice, and layout
against the selected server. It does not establish real-device microphone,
Bluetooth, push, Apple login, or purchase behavior. An unsigned device build
only proves compilation; it is not an installable signed iPhone release.

Apple also supports limited personal-device testing with a
[free Personal Team in Xcode](https://developer.apple.com/help/account/basics/about-your-developer-account/).
Open the same Xcode project, select the **KovaChat Personal Device** scheme, choose
your iPhone, and set both app and widget targets to your Personal Team in Signing
& Capabilities. Run the PersonalDevice configuration on your unlocked phone with
Developer Mode enabled. Do not select the ordinary KovaChat scheme for free
signing: that scheme retains its full Apple sign-in and APNs entitlements.

PersonalDevice keeps the same bundle identifiers, production origin by default,
email and hosted Google/GitHub authentication bridge, voice, and widgets. Its
separate Debug configuration has no paid Apple entitlements and deliberately
does not expose the Apple sign-in, remote-notification, or StoreKit bridges.
No Apple payments should be attempted from this test configuration. It is not an
App Store or TestFlight release. The ordinary Debug and Release configurations
are unchanged apart from Release archive symbol generation.

The native CI compiles this personal-device configuration unsigned, separately
archives ordinary Release without signing, and checks the embedded app and
widget identifiers, versions, deployment target, assets, privacy manifest,
permission strings, URL scheme, arm64 executables, and matching debug symbols.
A signed installation to your physical iPhone still requires free provisioning
on your Mac; an unsigned archive cannot be installed or uploaded to App Store
Connect. See [the pre-enrollment acceptance checklist](release/ios-pre-enrollment.md).
[TestFlight and App Store distribution require Apple Developer Program membership](https://developer.apple.com/documentation/xcode/distribution).

## What the app now connects

| Feature                 | App behavior                                                                                               | Server authority                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in with Apple      | Native authorization sheet, cancellation, timeout, optional full name, existing MFA screen                 | One-time browser-bound nonce, verified provider subject, code exchange, encrypted provider token, existing Supabase session and MFA authority             |
| Google and GitHub       | System authentication browser, isolated PKCE attempt, cancellation, timeout, existing MFA screen           | Existing Supabase provider, one-use code/verifier exchange, verified hosted session and guarded account adoption                                          |
| App Store subscriptions | Localized product prices, Apple purchase sheet, pending/cancelled states, restore, subscription management | Apple certificate/signature validation and current subscription API, app/account/product/environment binding, ordered observations, expiry and revocation |
| Task notifications      | Explicit permission request, device setting, authenticated foreground token refresh, logout cleanup        | Encrypted APNs device token, immutable owner binding, preference/deletion gates and existing task dispatch queue                                          |
| Navigation recovery     | Loading screen, bounded safe GET retry, offline/HTTP failure/process-termination recovery                  | Existing route authorization remains on the server                                                                                                        |
| Voice                   | One recording deadline across mute/resume, one completion, error/interruption cleanup                      | Existing authenticated transcription and reply APIs                                                                                                       |

An account change resets StoreKit state and invalidates in-flight client work. A
purchase is finished only after Kova verifies the account-bound transaction. A
failed verification leaves the purchase available for restoration. The server
prevents a new Stripe checkout while an Apple subscription is active, and the iOS
catalog refuses a second purchase for an existing personal or shared plan.

Push notification content is generic. Tapping it opens scheduled tasks; the
payload cannot choose a private task, an arbitrary URL, or another account.
Logging out disables OS delivery before attempting network revocation. Failed
revocation keeps a device receipt for retry.

## Activation dependencies

The new Apple integrations default to disabled. The exact server environment
variables are in `.env.example`. Credentials belong in the deployment's existing
secret manager, never browser variables, source code, or this document.

### Apple sign-in uses the production authentication provider

Apple credentials are exchanged for an ordinary Supabase session. The existing
hosted authentication provider independently validates that session and presents
the existing authenticator challenge when AAL2 is required. This feature does not
reactivate the retired owned-auth rehearsal or change production auth mode.

The server only advertises Apple sign-in when provider configuration, hosted
Apple availability, encrypted token storage and deletion/revocation safeguards
are ready. The existing 30-day account-deletion workflow remains authoritative;
deleting the account queues revocation of its Apple authorization. Token
revocation retries independently, so an Apple outage cannot undo a completed
account deletion.

See [the Apple authentication activation record](ios-apple-auth-activation.md) for
the endpoint, worker, database and provider configuration requirements. Passing
local fixture tests does not establish a configured Apple Developer account or a
successful Apple sign-in on a signed device.

### Google and GitHub native sign-in

These providers continue to use the existing Supabase authentication authority.
The native bridge uses the system authentication browser and keeps the PKCE
verifier in the requesting page's isolated client. See the
[hosted OAuth activation record](ios-hosted-oauth-activation.md) for the exact
mobile redirect allowlist, pinned project, and device acceptance requirements.
No provider or live redirect setting is changed by this release branch.

### App Store and APNs setup

Use the real Apple team, app, product, subscription group, key, and issuer values.
App Store products must be auto-renewable subscriptions in the same group. Display
prices come from StoreKit; source code does not invent production product IDs,
prices, or introductory offers. Configure App Store Server Notifications V2 at
`https://kovagpt.com/api/billing/apple-notifications` for production only after
the migration and server setup are accepted.

Native signing uses `com.kovagpt.chat`. Xcode's default app entitlement file is
`KovaChat/KovaChat.entitlements`; Debug uses APNs `development`, Release uses
`production`. For an Apple-approved CarPlay provisioning profile, set
`KOVA_APP_ENTITLEMENTS=KovaChat/CarPlay.entitlements`. That file includes the Apple
sign-in and notification entitlements as well as CarPlay. No entitlement approval
or provisioning profile is implied by these files.

APNs sending uses the configured environment's fixed Apple endpoint. Align the
server APNs environment with the signed build's entitlement. The existing push
worker and preference gates must also be healthy before the UI offers task
notifications. Existing web push and Android behavior continue to use their own
readiness checks.

Deleting a Kova account does not cancel App Store renewal. The user-facing billing
screen explains that cancellation is managed in Apple subscriptions. Account
deletion must remain available regardless of subscription cancellation.

## Verification before distribution

Local behavioral tests exercise mocked provider exchanges, real cryptography,
database ownership/replay/deletion constraints and hosted MFA handoff, subscription state races, notification
consent and revocation, and existing billing behavior. These establish code
behavior under those fixtures; they do not establish real Apple enrollment,
provider configuration, or device acceptance.

The native workflow runs the Swift navigation, OAuth, staging, and recording policy
checks, builds the unsigned Debug iOS app and widget, and installs/launches it in
an iPhone simulator. A separate native job compiles unsigned Release app and
widget bundles for both iOS devices and the simulator, checks the app bundle
identifier and privacy manifest, and installs/launches Release in an iPad
simulator. These checks require no Apple Developer Program enrollment, signing
certificate, or paid Apple service. They do not verify signed-device distribution,
actual StoreKit purchases, APNs delivery, or real Apple authentication.
The native checks are required in addition to web formatting, type checking, build,
security, migration, and regression checks. The app includes a privacy manifest
for its app-only preferences and elapsed-time timers; App Store privacy
disclosures still need to reflect the actual deployed services. A successful simulator launch is not
proof of a completed purchase, push delivery, microphone route, or Apple login.

### Debug staging builds

For a signed device test against the approved staging server, build the **Debug**
configuration with `KOVA_CHAT_STAGING_HOST=staging.kovagpt.com`, or the existing
Azure staging host matching
`ca-kovagpt-staging.<environment>.<region>.azurecontainerapps.io`. Supply a host
only, without a scheme, port, path, query or fragment. The app trusts exactly the
selected HTTPS origin. An invalid nonempty setting trusts no site and shows the
normal loading failure screen. An empty setting uses production.

The Release configuration always uses `https://kovagpt.com` and ignores the
staging setting. Staging preserves the bundle identity `com.kovagpt.chat` and
the existing Apple sign-in and APNs entitlements. Changing the host does not
enable TestFlight or Sandbox purchase acceptance.

End-to-end TestFlight/Sandbox purchase acceptance is not implemented or
configured for this candidate. The verifier recognizes guarded Sandbox
transactions, but the current `billing_user_plan_tier` resolver only accepts
`Production` subscriptions, including when the server runs in staging. Keep
`KOVA_APP_STORE_ENABLED=false` for the first owner beta until isolated Sandbox
support is implemented, configured, and independently verified. Sandbox
transactions must never grant paid production plans. See the
[verification guards](../src/lib/apple-store-verification.server.mjs) and
[billing resolver](../supabase/migrations/20261211190000_kova_apple_store_subscriptions.sql).

Development APNs setup is separate. The staging build setting does not install
server keys, deploy the backend, or grant a paid entitlement.

Google and GitHub native sign-in use a system `ASWebAuthenticationSession` with
an isolated browser PKCE attempt. The native bridge pins the existing production
Supabase project and validates its exact authorize URL and state-bound
`kovagpt-native://oauth/callback` response. A staging deployment using another
Supabase project is not permitted by that bridge; use its configured email or
Apple sign-in path for staging acceptance. Navigation, device lock, cancellation,
and the 120-second native deadline invalidate an unfinished OAuth attempt.

Before distribution, use an appropriately signed build and verify:

1. Apple sign-in with a new user, returning user, cancelled sheet, private relay
   email, existing email collision, and enabled two-factor authentication.
2. Google and GitHub sign-in through the system browser: successful sign-in,
   provider cancellation, an existing MFA account, closing and reopening sign-in,
   timeout, navigation, and an account change while a result is delayed.
3. Purchase, pending approval, cancellation, renewal, upgrade/downgrade, billing
   retry, expiration, refund/revocation, restore, and an account switch while the
   purchase sheet is open. Test and production environments must remain separate.
4. Notification consent denial, enable/disable, token rotation, offline logout,
   account switch, quiet hours, worker delivery, and a tap from the lock screen.
5. Dictation and Voice on the microphone, speaker, Bluetooth, mute/resume,
   backgrounding, interruption, device lock, and CarPlay where provisioned.
6. Offline launch, failed navigation, safe retry, app restart, and iPhone/iPad
   layout, text scaling, VoiceOver, and keyboard behavior.

No payment, paid Apple enrollment, provider secret setup, live database migration,
merge, or deployment is performed by committing this release candidate.
