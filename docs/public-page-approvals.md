# Public website page approvals

Single pull request: #798. Approval here records the owner's design decision only; production release still requires passing checks and verification.

| Page | Route | Design review | Production |
| --- | --- | --- | --- |
| 001 — KovaGPT Support | /contact-support | Approved | Pending |
| 002 — Help Center | /help | Approved; 1,000 in-scope answers | Pending |
| 003 — KovaGPT Service Status | /status | Awaiting approval | Pending |

The status dashboard measures application liveness only. Provider availability and incident history are not monitored by the existing health endpoint. No fictional incident data or uptime is displayed.

## Owner's design standard

Use the existing Kova DM Sans font asset for primary page headings. Retain subtle desktop hover feedback and visible keyboard focus, without scroll-linked progress bars, scroll-triggered entrance animations, parallax, pointer-tracking gradients, or movement-based hover effects. Apply the static-shell option to each reviewed public page; leave other application and public routes unchanged until their own review.
