# iOS Apple review gates — pre-enrollment

This is an implementation/acceptance record for the existing KovaGPT app, not a
claim of Apple approval. No paid services or Apple credentials are required to
address these source-level items. Keep Apple billing/auth/push activation off
until signed and server-sandbox acceptance succeeds.

## Prepared in this change

- The existing Privacy, Terms and Refund pages conditionally describe Apple's
  in-app billing, renewal, cancellation, purchase identifiers and refund service.
  They do not claim Apple billing is currently enabled. Owner review of the
  published policy and its revision date is still required.
- The account deletion confirmation identifies Apple renewal as separate,
  links to Apple subscription settings, and does not claim deletion canceled
  Apple subscriptions. The Stripe finalizer and existing account recovery
  safeguards are unchanged.
- The iOS and CarPlay webview advertising surface is ineligible for the existing
  web AdSense/CMP integration. Both the client entry and configuration server
  function decline it; ordinary Safari and Android retain existing behavior.
  This is a conservative pre-review policy, not a declaration about all app
  tracking or a substitute for a complete privacy-label/data-flow review.

## Still required before membership purchase

1. **Explicit third-party AI permission (5.1.2(i)).** The current privacy policy
   discloses third-party processing but this alone is not affirmative permission.
   Inventory the enabled providers (OpenAI/Azure OpenAI for model capabilities,
   ElevenLabs for voice, and configured search/connected processors), personal
   data types, and each server entry point. The iOS flow must obtain explicit,
   versioned permission before sharing personal data with those processors;
   decline must leave non-AI account, support, and privacy functions accessible.
   Bind permission to the applicable user or guest context; require new consent
   when that context or the disclosed processing changes. Provide withdrawal,
   including stopping future submissions and CarPlay/voice flows. Test deny,
   accept, account switch, withdrawal, background/deep-link entry, and an
   intercepted network/provider request. A policy link or preselected consent is
   not proof that outbound processing is blocked.
2. **Immediate account deletion (5.1.1(v)).** The current user DELETE handler
   schedules mandatory 30-day recovery; the private operator-only acceleration
   migration is not a self-service feature. Add an explicit immediate-deletion
   option alongside the existing grace period. Authenticate/reauthenticate the
   same account, make the irreversible choice unambiguous, and use the existing
   durable worker and reconciliation fences rather than skipping any cleanup,
   recovery, billing, or auth protections. The worker may take time to finish;
   describe status accurately and notify the user. Verify using disposable
   staging accounts only, never an owner or customer account. Verify Apple
   renewal notice before confirmation and provider sign-in revocation when the
   Apple service is eventually configured.
3. **Native account acceptance.** Complete the narrow hosted OAuth mobile
   callback configuration only with owner-authorized production scope. Use the
   same existing Xcode project, free Personal Team scheme and physical iPhone.
   Verify account switching, chat, files, voice, launch, permissions,
   accessibility, widgets, and account management. A simulator compile alone
   does not establish any of these end-to-end behaviors.
4. **Real screenshots and privacy declarations.** Capture the actual signed-in
   iPhone/iPad app; disclose real data collection, linkage, purposes, and tracking
   (including website-backed features and enabled providers). Review the actual
   age-rating questionnaire and any content reporting/moderation requirements.
   The App Store review details and associated test account must reflect the
   real service. Check the current review rules immediately before submission.
5. **Isolated Apple purchase acceptance.** Prepare staging-only sandbox test
   entitlement resolution with dedicated test accounts; never accept Sandbox
   or Xcode transactions as production entitlements. Local StoreKit fixtures
   merely exercise the native transaction code without Apple's server. Paid
   membership is required for actual Apple account configuration, signing,
   App Store server sandbox integration, TestFlight and submission.

References:

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Apple account deletion reference](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/)
- [Apple user privacy and data use](https://developer.apple.com/support/user-privacy-and-data-use/)
