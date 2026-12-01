# Public website page approvals

Single pull request: #798. Approval here records the owner's design decision only; production release still requires passing checks and verification.

| Page | Route | Design review | Production |
| --- | --- | --- | --- |
| 001 — KovaGPT Support | /contact-support | Approved | Pending |
| 002 — Help Center | /help | Approved; 1,000 in-scope answers | Pending |
| 003 — KovaGPT Service Status | /status | Approved | Pending |
| 004 — Privacy Policy | /privacy | Approved | Pending |
| 005 — Terms of Service | /terms | Awaiting approval | Pending |

The status dashboard measures application liveness only. Provider availability and incident history are not monitored by the existing health endpoint. No fictional incident data or uptime is displayed.

## Owner's design standard

Use the existing Kova DM Sans font asset for primary page headings. Retain subtle desktop hover feedback and visible keyboard focus, without scroll-linked progress bars, scroll-triggered entrance animations, parallax, pointer-tracking gradients, or movement-based hover effects. Decorative scroll motion is disabled by default in the shared public shell. Only main advertising pages may explicitly opt in after their individual design reviews. Do not add scroll animations to support, legal, documentation, or utility pages. Do not modify the main application or separately owned routes.

The Privacy Policy review changes presentation and navigation only. Preserve the existing policy text and last-updated date; legal and product-policy accuracy require separate review.

Functional scroll-aware section highlighting and sticky contents navigation are retained on the Privacy Policy. These are navigation features, not decorative scroll animations.

All public pages require light and dark theme verification at desktop and mobile widths, including text contrast, hover and focus states, complete readable content without clipping, and the owner-supplied `/kova-logo.png` through `NovaLogo`. Previously approved designs remain subject to this verification before release. Terms of Service remains awaiting design approval.

Design captures are independent of release validation: the Public design captures workflow renders the actual source using the development server, producing four full-page images per reviewed route. Release checks remain separate and mandatory before deployment.

Owner mobile review: hide popular searches on Support and Help Center phones; round Support search and shorten/widen its launch control; inset Help Center FAQ text and chevrons and refine topic selection; widen and round the shared Privacy and Terms mobile contents control. Service Status accepted unchanged. Revised captures are required before final review.
