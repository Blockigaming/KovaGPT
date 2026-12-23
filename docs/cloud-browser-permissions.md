# Cloud Browser permissions and interaction cards

Settings → Cloud Browser (`/settings/cloud-browser`) reads actual signed runner availability and account-saved site rules. The existing authenticated `/api/work/browser` route handles `scope=permissions`; requests bind the expected account before reading or writing. Rules use the existing owner-scoped `user_preferences.settings.cloud_browser` document. A compare-and-set on both the old JSON and timestamp prevents overwriting concurrent preferences, including Lockdown Mode. There is no new schema or hosted-auth metadata dependency.

Supported site rules are Ask and Block, matched by exact HTTPS origin. Ask retains the existing one-use Work approval for every model operation. It does not grant general consent. Block is rechecked during command admission, signed browser authority checks, before and after network transfers, and before returning a loaded page. Subdomains are separate. Deleting a rule returns that origin to Ask. No rule overrides the runner's deployment scope, account entitlement, Lockdown Mode, or deletion fence.

The runner advertises `siteRulesVersion: 1`. If any Block rule exists, an older runner cannot continue browser operations; closing a session remains available. Network callbacks send only the destination origin, excluding paths, queries and credentials. Origin checks retain the current owner/run/actor/sequence binding. A block applied during an active session prevents the next page read and terminates an ambiguous session under the existing manager policy.

## Public HTTPS mode

`KOVA_WORK_BROWSER_PUBLIC_WEB=true` is an explicit operator deployment choice. It allows public HTTPS destinations and subresources through the existing broker instead of requiring every origin in `KOVA_WORK_BROWSER_ORIGINS_JSON`. It retains public IPv4 DNS validation, rejection of mixed private/public answers, TLS certificate validation, pinned connection addresses, redirect validation, request/response/session limits, model GET/HEAD restrictions, account authority checks, cancellation and the isolated container. Default behavior remains an origin allowlist. This flag does not activate a runner or provision infrastructure.

## Login, approvals and questions

A visible password field in an agent snapshot requests owner handoff. A completed browser effect with a matching run/session settles before the execution pauses; it is not replayed. During owner takeover, a captured password field presents a private entry card with the website domain. Filling sends the password only through the existing private owner browser command; it never becomes a question answer or Work history. The field clears on submission, dismissal, snapshot change, unmount or account invalidation. Filling a password does not submit the website's login form. Existing controls let the owner submit, complete the login, and return control.

Question directives may include two to six distinct short `options`. They pass through the provider, signed receipt and durable execution protocol. The question card presents radio choices plus a free-text answer, with the existing exact question-ID/revision checks and one submission path. Questions without choices remain supported. Provider instructions direct credentials to private takeover rather than questions. Approval cards preserve the exact canonical input, hash, expiration and one-use approval/denial commands.

## Website confirmations and popup windows

Browser dialogs and GET popup navigations produce snapshot-bound, one-use owner controls. The agent receives a handoff description without actionable permission targets. The owner must take over and choose Continue once/Open popup once or Not now. Prompt responses use the existing private owner command and are never copied into snapshots or execution history. Returning control is disabled while an interaction is pending.

A new popup first receives an inert local waiting document with scripts and network disabled by CSP. Its original request is paired with the exact created page. No destination bytes are fetched until owner approval navigates that page through the broker. This preserves window.opener for login callbacks; closing the popup returns to a surviving approved page. Unknown, late, excessive, blank/script-created and non-GET initial windows are denied. Dialog/popup queues and approved page counts are bounded. The existing source limits and site blocks still apply to approved navigation.

The browser image must include interactions.mjs alongside driver.mjs and worker.mjs. Its native acceptance now exercises actual one-use dialog responses and popup network admission under runsc.

## Remaining runtime work

This source is not evidence of production activation. Deploy and qualify the web application and compatible Work runner, verify the actual signed readiness, configure the intended browsing scope, then exercise real navigation, account isolation, sign-in, revocation and cancellation. Native isolation acceptance must continue to pass on the actual digest-pinned browser image under `runsc`. No host-browser or hosted-provider fallback is introduced.

Downloads, device permission prompts and persistent logins remain unsupported. Sign-in handoff currently detects visible password fields; sign-in flows without one may need manual takeover. GET popups and website dialogs are supported by the compatible browser image; blank-first, POST and delayed background popup flows are denied. OAuth and websites requiring unsupported network features may still fail. Public HTTPS mode cannot guarantee compatibility with every website or bypass anti-bot controls.

## Chat native sign-in windows

The Chat workspace can use an isolated Linux Chromium process when its host sets
`KOVA_CHAT_BROWSER_ISOLATED_CHROMIUM_PATH` to an absolute Chromium executable path.
The host must provide `/usr/bin/unshare` and allow unprivileged user and network
namespaces. The browser has no direct network. The application retains the pinned
HTTP relay, and local sessions use the existing admission queue with a capacity
of one. An isolation startup failure ends the request.

The existing web Dockerfile supports the optional build argument
`KOVA_INSTALL_ISOLATED_CHAT_CHROMIUM=true`, which installs the lockfile-selected
Playwright Chromium and OS dependencies. It does not enable the backend. On a
qualified Linux host, set `KOVA_CHAT_BROWSER_ISOLATED_CHROMIUM_PATH` to
`/usr/local/bin/kova-chat-chromium` and run
`node scripts/release/chat-isolated-browser-readiness.mjs` as the actual unprivileged
web identity, with the actual host security policy. The probe requires a distinct
network namespace with no non-loopback interfaces and a successful Chromium launch.
Do not enable this backend if the probe fails; a successful image build alone is
not host readiness. The default Browserbase image does not install Chromium.

The isolated workspace can hold one reviewed OIDC or SAML sign-in popup for owner
approval. Popup requests receive a local waiting document until approval. The
approved window stays in the same browser context and can send a callback to its
original tab. The regular Browserbase workspace continues to use same-tab sign-in.

The isolated workspace can also review one direct identity-provider frame in the
original Chat page. Approval binds the actual frame and the initial provider URL.
The relay applies the provider’s framing restrictions and grants no access to
other frames. The original page can make credentialed CORS requests to this
reviewed provider while the authentication document is active, subject to the
provider's response headers. Requests from unrelated origins and cross-origin
transmission while private input is pending are blocked.

The isolated workspace can hold a direct Cloudflare Turnstile challenge frame
for owner review. The public Turnstile loader is fetched without cookies or
credential headers. The approved frame presents its controls to the owner and
the website validates the resulting token. Cross-origin credentialed requests
from the original page cannot use the challenge-frame approval.
