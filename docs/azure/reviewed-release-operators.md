# Reviewed release and one-time integration operators

These temporary operators support the existing KovaGPT production app. They are
prepared source, not evidence that a deployment or integration setup has run.
They do not create an Azure app, resource group, subscription, Supabase project,
or mobile project. The operator transport branch is based on the existing
repository's main branch; publishing these files does not deploy them or merge
the separate staging integration work into the web release.

## Fixed target and reviewed baseline

The source pins one existing subscription, tenant, resource group, app, container,
canonical public origin, and backend. No target overrides are accepted. Use the
reviewed private operational record to verify those fixed operator constants and
the baseline source, exact revision, immutable image, traffic, and capacity
bindings before execution.

The source checks the live state again. A later live change is a reason to stop
and review new concrete pins, not to replace these constants with guessed values.
The new release SHA, exact revision name, and immutable image digest are mandatory
arguments. Tags, repeated-character placeholder values, a revision inconsistent
with its SHA, and reuse of the baseline are rejected.

## Source integrity and transport

Publish only the reviewed source and tests on a separate branch in this existing
repository. Obtain the resulting full Git commit SHA, then fetch the four files
below from that immutable commit into one private operator directory. Verify
each SHA256 before invoking Node. No credential belongs in a download command,
file, Git commit, or receipt.

| File in `scripts/azure/`                    | Reviewed SHA256                                                    |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `reviewed-release-guards.mjs`               | `83af075619b05a6df926d7602d85df8615b7d984b916cc0c2b14a09f0f2e2f51` |
| `reviewed-revision-probe.mjs`               | `aa248ff6514f4b28acd914a654a915e089ca6d88f78484508aa658d274b23ca3` |
| `reviewed-production-rollout.mjs`           | `9457ad56b0375e9987dda3700c8e8870081592e51e4aad5bc3d9f686989c98e6` |
| `reviewed-production-integration-setup.mjs` | `e85d41c6309157b39192547d63201f88a60430d73b5061006576f8504c69f090` |

Use short, reviewed commands in the existing authenticated Cloud Shell terminal.
Do not upload or paste entire source files. The source requires Node with the
built-in fetch API and an installed Azure CLI/containerapp command. Dynamic
extension installation is disabled. It inherits the existing authenticated CLI
session; it does not authenticate a different account.

## Runtime proof and origin boundary

The raw Azure revision hostname is not an application bypass. Sending the
canonical Host header through public ingress selected the current live revision,
so that transport cannot verify a zero-traffic candidate. The operators preserve
the existing secure origin configuration.

The exact runtime probe uses authenticated `az containerapp exec` bound to the
fixed subscription, resource group, app, revision, a freshly enumerated replica,
and container. Inside that selected container, it verifies the three Azure
platform identity fields and reads `/api/version`, `/api/health`, and
`/api/readyz` from loopback port 3000. Only this internal request supplies the
canonical Host and HTTPS forwarding assertion that the app normally receives
from ACA. No such forwarding assertion is sent to a public URL. The result must
match the expected source SHA and readiness before a safe proof is returned.

Azure CLI's Unix stdin writer requires a real terminal. The adapter inherits
stdin, captures both output streams privately, suppresses CLI file logging and
telemetry, bounds output and duration, and restores terminal mode on completion,
failure, timeout, or handled interruption. The official CLI forwards the command
string unchanged and URL-encodes it for the selected container's WebSocket.

The original long command received an HTTP 404 WebSocket handshake response
before producing runtime output. A short `node --version` command through the
same adapter and exact baseline replica succeeded. The command builder now
compresses the byte-identical public probe program with gzip and base64url. A
small Node bootstrap verifies its embedded SHA256 before evaluating the decoded
program. The complete `command=` query, encoded with the same `quote_plus` rules
as Azure CLI, must fit within 1,900 bytes; generation fails otherwise. This
preserves the target, internal requests, identity checks, and acceptance rules.
The specific cause of the original 404 has not been established.

Read-only startup comparisons showed that the observed console path retains
single quotes but removes double quotes. Earlier compact bootstraps using
wrapping shell quotes or double-quoted JavaScript strings produced syntax errors
without a runtime marker. The builder therefore supplies a whitespace-free
bootstrap with single-quoted JavaScript strings and no outer wrapping quotes,
as the single argument after `node -e`. It rejects any accidental bootstrap
whitespace or double-quote character. This does not assume other details of the
server's command parser.

Local tests execute the corrected command using the observed quote removal and
literal whitespace separation, reproduce both former commands' syntax failures,
reject corrupted payloads and hashes before evaluation, and verify the adapter's
terminal restoration. They do not prove this full runtime check against the
installed Cloud Shell CLI and ACA command parser. Establish that read-only proof
before creating a candidate:

```bash
node reviewed-revision-probe.mjs --baseline
```

This command can only select the fixed baseline and cannot mutate infrastructure.
If it fails, review the sanitized failure and the actual CLI compatibility; do
not weaken origin checks or continue to a write phase.

Primary implementation references:

- [Azure CLI containerapp exec](https://learn.microsoft.com/cli/azure/containerapp#az-containerapp-exec)
- [ACA console access](https://learn.microsoft.com/azure/container-apps/container-console)
- [Azure CLI 2.91.0 containerapp command implementation](https://github.com/Azure/azure-cli/blob/da4c0548a2725ea3d08b1d94b8e7fa1b0b07256e/src/azure-cli/azure/cli/command_modules/containerapp/custom.py)
- [Azure CLI 2.91.0 containerapp SSH transport](https://github.com/Azure/azure-cli/blob/da4c0548a2725ea3d08b1d94b8e7fa1b0b07256e/src/azure-cli/azure/cli/command_modules/containerapp/_ssh_utils.py)

## Web release phases

Before supplying the required release arguments, independently review all
required checks for that exact source SHA and the image build's immutable digest
and provenance. These operators verify deployed behavior and bindings; they do
not replace CI or image provenance review. Use the same three explicit arguments
in every phase: `--sha`, `--revision`, and `--image`.

| Phase                | Behavior                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preflight`          | Read-only account, tenant, cloud, app, origin, domain, capacity, healthy baseline, explicit traffic, public identity, and candidate-absence checks.                                                        |
| `create --execute`   | Repeats the complete live checks, exclusively journals the intent, then copies the exact baseline revision with only the reviewed image and revision suffix. The baseline traffic stays explicitly pinned. |
| `inspect`            | Requires the existing receipt; verifies candidate metadata, unchanged configuration, baseline traffic and health, public baseline identity, and exact candidate runtime. Makes no cloud writes.            |
| `promote --execute`  | Repeats candidate checks, journals intent, sets explicit candidate 100% traffic once, confirms the observed traffic/configuration, and verifies canonical public version, health, and readiness.           |
| `rollback --execute` | Available once after a completed promotion; checks ownership of the current state, healthy baseline and exact baseline runtime, then journals and sets baseline 100% once.                                 |

Both revision copy and traffic mutations have a bounded 120-second CLI timeout.
Metadata reads are bounded to 30 seconds and console probes to 45 seconds.
There are no automatic mutation retries, scaling changes, revision deactivations,
secret changes, environment changes, or cleanup operations.

If a promotion was acknowledged and independently confirmed, but public
acceptance fails, the operator can automatically perform the same guarded
rollback. A failing candidate does not need to remain healthy to be rolled back.
The baseline must still be healthy and pass its exact runtime probe; the owned
candidate image, origin, configuration, and 100% traffic must still match. An
uncertain mutation response, unconfirmed traffic, external configuration change,
or failed baseline proof prevents further mutation.

## Bounded production integration setup

Only after the reviewed new release is live and verified, invoke
`reviewed-production-integration-setup.mjs` with the same three exact release
arguments and `--execute`. There is no prepare mode that quietly performs setup.

The wrapper first proves actual account/app/live identity and the exact running
revision. It requires the existing backend, an empty administrator allowlist,
matching public key bindings, and the existing service-secret reference in both
the app template and live revision. Only then does it retrieve that exact
credential privately in memory. An existing Key Vault reference is accepted only
with its exact versioned secret URL and unchanged identity metadata. Nothing is
rotated or written to an environment file. The frozen helper receives a new
six-key environment object, not the inherited process environment.

The public helper and its reader are downloaded only from immutable source
`a0c94e140f33a1554990fd2e42182700ae115018` and both hashes are checked before
import. Private temporary copies contain only that public source code, with
directory mode 0700 and file mode 0400.

| Frozen file                                 | SHA256                                                             |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `provision-production-integration-once.mjs` | `7ba7d55323eecb313cb44e2059a57e8f43334d4e5c3fc1831bd62a6ed19b2510` |
| `production-integration-readonly.mjs`       | `363232b2428c97f2332cae501ff05a1484315d9a922164df2a85b55dce86174f` |

The helper is invoked once. It verifies the dedicated identities and fixtures
are absent, then performs at most eight POSTs: two ordinary Auth user creations,
two link generations without email delivery, two token verifications, and two
empty owner-project creations. It does not add administrators, create another
backend, rotate passwords, deliver emails, grant new permissions, or delete
anything. Existing dedicated identities or fixtures block setup.

The actual runtime is proved three times: before secret retrieval or helper
invocation; after the helper's absence checks, immediately before the first POST;
and after the final reader verification. Each exact runtime proof is surrounded
by whole live-state and canonical public checks. Every other POST also requires
fresh live guards and a durable request-intent receipt before dispatch.

The helper starts its ten-second HTTP timeout before entering the wrapper.
For POSTs, the adapter rejects a signal already aborted on entry, then starts a
fresh ten-second network deadline only after the independently bounded guards
and durable intent. This keeps runtime proof time separate from the HTTP budget.
GET handling is unchanged. No request is retried.

Completion requires both identities, both projects, exactly the bounded request
counts, and all fourteen frozen reader checks: deployed SHA, readiness, both
identities, both non-administrator denials, both application reads, both owner
reads, both cross-user read denials, and both anonymous read denials. The reader
must report zero mutations. A final failed probe prevents a success claim even
if the bounded setup writes already occurred.

## Receipts and uncertainty

The CLI uses fixed files under the current user's `.local/state/kovagpt` directory:

- `production-rollout-once.jsonl`
- `production-integration-setup-once.jsonl`

Files are created exclusively at mode 0600. The directory entry and every append
are synchronized before the associated mutation. Existing receipts are opened
without create or symlink-following; ownership, regular-file type, link count,
permissions, size, and inode continuity are checked through the held handle.
Missing or replaced receipts are not recreated. Setup also rejects the known
legacy receipt locations.

Keep these files across phases and do not rename, delete, reset, or manufacture
them to force another attempt. Any uncertain action requires read-only
reconciliation and a separately reviewed next action. The operator will not
blindly retry or clean up partially completed setup. One operator must own the
release at a time; a local exclusive journal is not a distributed lock against
another host or administrator.

Receipts contain only fixed release bindings, configuration hashes, allowed
phases and failure categories, bounded counters, approved user/project UUIDs,
and projected verification results. They never contain passwords, tokens,
service/public key values, raw CLI output, raw exceptions, or response bodies.

## Validation evidence

Run the built-in source-only suite from the repository root:

```bash
node --test tests/unit/reviewed-release-guards.test.mjs tests/unit/reviewed-production-rollout.test.mjs tests/unit/reviewed-production-integration-setup.test.mjs tests/unit/reviewed-revision-probe-transport.test.mjs
```

The 44 focused cases use mocked Azure and HTTP with real filesystem journals.
Credential-shaped test keys and private diagnostic, response, recovery, and
session payloads are generated with `node:crypto` in the test process. Their
values are not stored in source. Redaction assertions require that none of these
runtime values reaches the operator's receipts or returned results.
They cover failed guards before writes, exact baseline copy, uncertain commands,
healthy and unhealthy candidate rollback, changed configuration, missing/replaced
receipts, three runtime setup gates, the eight-request cap, one helper invocation,
source hash rejection, and secret-free safe projections. The deadline cases
verify that time spent in preflight cannot eliminate the POST budget and that an
already aborted entry cannot write. The compact-command cases verify the
pre-correction program hash, the complete encoded query budget for maximum-length
replica names, corrupt payload and hash rejection before evaluation, and real
Node execution through the observed startup argv model with a mocked loopback
module. They also reproduce the former shell-quoted and double-quoted commands'
failures under that same model. The console tests include timeout, interruption,
and non-TTY rejection.

The separate offline full-contract harness accepts an explicit local directory
containing the two reviewed frozen files:

```bash
node tests/manual/reviewed-frozen-integration-setup.mjs --helper-root /absolute/path/to/reviewed/scripts/release
```

It verifies those bytes through the same frozen-source loader and exercises the
actual helper and reader against mocks. It does not contact GitHub, Azure,
Supabase, or production. Passing either suite is implementation evidence only;
actual deployment, live runtime, and production integration receipts must come
from the reviewed operator execution.
