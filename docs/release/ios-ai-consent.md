# Native third-party AI consent: staged release gate

The native KovaGPT iOS and CarPlay user-agent is an app-surface signal, not an
account credential. Every decision and protected native request requires the
existing verified hosted owner authority. The app cannot accept for a guest.
Native account entry must first register a pending record before mounting the
assistant workspace; pending and declined records disable native AI admission.
Normal browsers are unchanged; existing web-only accounts without a native
decision retain existing worker behavior.

The native account screen displays the current provider consent notice.
No choice is preselected or accepted automatically. The Data controls settings
row allows later revocation. The app does not prompt a driver in CarPlay. After
verified revocation the native web view reloads and interrupts its active voice
lifetime; this cannot retract data that was transmitted while authorized.

The API defaults to denying non-audited native API paths and TanStack server
function requests until consent is verified. Explicit non-AI account, auth,
support, and legal paths remain usable; non-AI data reads are preserved.
Shared model/image/embedding and search transport paths recheck permission
with the native request context. The three existing background pipelines
(scheduled-task execution, chat summaries, workspace indexing) check the
account's current decision before provider submission. A pending/declined
native record pauses those account-owned pipelines, including older saved
work; a missing record preserves preexisting web-only behavior.

Release activation is deliberately OFF by default. Before setting
`KOVA_NATIVE_AI_CONSENT_ENABLED=true`, apply and qualify the migration
`20261216194000_kova_native_ai_consent.sql` in staging. Confirm actual configured
AI provider names, disclosures, and retention choices; increment the consent
version and require renewal whenever the provider consent scope changes.
Use a disposable staging account, not real user data.

Required deployed proofs:

- First native iPhone and iPad launches register pending consent before the
  assistant workspace mounts. Consent, decline, and revocation are keyboard-
  and VoiceOver-accessible; account Data controls, export, deletion, support,
  legal pages and sign-out remain available when AI is declined.
- Check actual native transport with authenticated user, mismatched owner,
  unauthenticated request, current and obsolete notice versions, failed
  database access, and CarPlay without and with an iPhone decision.
- Use synthetic content and provider-admission logging (no prompt/PII logging)
  to prove no outbound model, image, search, speech, voice, upload-analysis,
  connected-content or agent/browser request occurs before permission. Verify
  ordinary web behavior remains unchanged.
- Trigger the existing scheduled-task, chat-summary and workspace-index paths
  with a pending/declined test owner and an accepted test owner; prove no
  content from the pending/declined owner is transmitted. Verify no stale
  session or unmounted account can grant permission. Revoke during a voice
  session and check that already-open streams stop and subsequent requests
  are blocked; already-submitted data cannot be recalled.
- Verify the existing native free-device scheme and actual native bridge on
  the owner's iPhone. Confirm no App Store Connect or production billing
  change is needed for these tests.

Do not claim Apple review acceptance, actual provider/network enforcement,
full native device validation, or production activation based only on the
local policy, component or embedded database tests.
