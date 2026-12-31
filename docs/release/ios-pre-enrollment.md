# KovaGPT iOS: pre-enrollment acceptance

This checklist is for the existing `ios/KovaChat.xcodeproj`. Do not pay for
Apple Developer Program membership until the free tests are complete and the
owner has reviewed the remaining Apple-only dependencies. This document is a
test plan, not evidence that any unchecked item passed.

## Credential-free and Personal Team gates

- [ ] Current main and the intended iOS change have fully green required CI.
- [ ] Native policy tests pass in Debug, Release, and PersonalDevice.
- [ ] Unsigned Debug iPhone and Release iPad builds install and launch in simulators.
- [ ] PersonalDevice compiles for arm64 without the paid capability entitlements.
- [ ] Release unsigned Xcode archive contains the app, WidgetKit extension,
      matching version, assets, privacy manifest, URL types, device compatibility,
      executables, and matching dSYM UUIDs.
- [ ] Review genuine launch screenshot artifacts from both simulators. Obtain
      actual signed-in screens for marketing screenshots; do not submit guest/loading
      captures as final listing images.
- [ ] On the owner's Mac, use Xcode Personal Team signing for both app and widget,
      enable Developer Mode, and install/run the Personal Device scheme on the iPhone.
- [ ] Verify startup, offline recovery and retry, account sign-in (email and each
      configured hosted provider), account switching, MFA, logout, protected routes,
      device lock, keyboard and text scaling, VoiceOver, and navigation.
- [ ] On the actual iPhone, verify a normal chat, streaming and cancellation,
      existing history, attachments/camera, library/projects, dictation, native voice
      playback, Bluetooth, interruptions/backgrounding, widget deep links, and
      account deletion navigation. Use a test account for destructive acceptance.
- [ ] Run the `KovaChat StoreKit Local` scheme in an iPhone simulator. This
      hosted XCTest target uses test-only product identifiers and a test-bundle
      fixture, checks the real local StoreKit product catalog, a local purchase,
      unfinished transaction and acknowledgement, and account-token isolation.
      The PersonalDevice host never exposes the StoreKit web bridge; no production
      purchase or entitlement endpoint is contacted by the test. CI explicitly
      uses the iOS 26.2 simulator and Xcode 26.2 for this test because the 26.5
      simulator has a documented StoreKitTest regression
      ([Apple FB22237318](https://developer.apple.com/forums/thread/826971)).
      Use that runtime, or a later runtime with the fix verified, for a local
      reproduction. Exercise further
      cancellation, pending, renewal, refund and interrupted-network cases before
      distribution. Local testing is distinct from Apple's server sandbox.
- [ ] Audit the actual deployed data flows and prepare the final privacy label,
      age-rating answers, screenshot set, and review instructions.

Record the commit, build number, device and OS, test time, and pass/fail results.
Do not treat a launch, source test, fixture, or compile as proof of an interactive
feature. Failures must be corrected and the affected tests repeated.

## Listing preparation (draft, not submitted)

- App name: KovaGPT
- Subtitle proposal: AI chat, voice and research
- Primary category proposal: Productivity
- Marketing URL: https://kovagpt.com/
- Support URL: https://kovagpt.com/contact-support
- Privacy policy URL: https://kovagpt.com/privacy
- Terms URL: https://kovagpt.com/terms
- Description draft: KovaGPT brings your AI conversations, voice interactions,
  files, images and projects together. Sign in to use your existing KovaGPT
  account and manage your saved content. Availability of features depends on
  your account, plan, and configured services.
- Keywords proposal: AI,assistant,chat,voice,research,files,productivity
- Review notes: explain the existing web-backed native assistant, native
  microphone and voice, widgets and biometric device lock, account deletion,
  subscription restoration, and the test account and any regional restrictions
  once confirmed. Provide reviewer access only through an approved test account;
  do not embed credentials in source or this checklist.

Verify all URLs on the actual production deployment. Use real iPhone and iPad
screenshots at Apple's accepted dimensions, not design mockups. The marketing
copy, age rating, categories, availability, pricing, content rights, support
details, and privacy disclosures require owner review and the actual deployed
product. Do not invent Apple product IDs, developer team identifiers, or prices.

## Privacy-label working inventory (review required)

The app is web-backed; the native privacy manifest alone is not a declaration of
the server and connected providers' actual collection. The existing
`src/routes/privacy.tsx` policy and native implementation identify these flows:

| Candidate Apple data category     | Code/policy evidence                                         | Review before submission                                                                |
| --------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Email, name and account ID        | Account profile and hosted auth                              | Confirm which identifiers are retained, linkage, and purposes                           |
| User content, photos/files, voice | Chats, saved content, attachments, dictation and voice APIs  | Confirm retention and processing by each configured AI provider                         |
| Customer support and feedback     | Support route and policy                                     | Confirm retention and access                                                            |
| Search and other usage            | Search requests, usage limits and abuse/security metadata    | Confirm search provider retention, diagnostics, and purpose                             |
| Purchase history                  | Server subscription records and provider customer references | Confirm current active billing provider; never infer collection of payment card details |
| Device identifiers                | Optional push token and device registration records          | Confirm deployment enablement and retention                                             |
| Other connected-account data      | User-authorized connected services                           | Assess each actually available integration, including any sensitive data                |

Do not mark data as unlinked, uncollected, or not used for tracking solely from
these code references. Review the deployed configuration and third-party
processing and compare with the [Apple privacy details definitions](https://developer.apple.com/app-store/app-privacy-details/).
Use the [current screenshot requirements](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
for genuine iPhone and iPad captures. The CI launch images are diagnostic
captures, not accepted App Store screenshots.

## Only after enrollment

- Create/confirm the real Apple team, bundle IDs, distribution identity, app
  record, provisioning profiles, in-app purchase group/products, and keys.
- Verify Sign in with Apple, APNs, and StoreKit using the production identity and
  separate Apple test environments; do not activate flags on live solely because
  code compiles.
- Real server-sandbox and TestFlight purchases remain separate from the local
  Xcode test harness. The existing server intentionally excludes Sandbox from
  production plan access. End-to-end sandbox paid access requires isolated
  staging implementation and acceptance, not a relaxation of the live resolver.
- Sign and archive ordinary Release, validate App Store submission, and test an
  actual TestFlight build with the resulting signed entitlements. The unsigned
  archive above is not App Store Connect validation or distribution.

References: [Apple developer account](https://developer.apple.com/help/account/basics/about-your-developer-account/),
[Xcode distribution](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases),
[Local StoreKit testing](https://developer.apple.com/documentation/xcode/setting-up-storekit-testing-in-xcode).
