# Read-only baseline console diagnostic

The first live baseline probe returned `azure_exec_failed`; no production
mutation occurred. This diagnostic observes the same reviewed adapter and exact
baseline probe without changing their acceptance rules. The separately reviewed
compact command builder changes only the transport representation of the same
probe program; the shared guards, rollout, and setup operators remain unchanged.

After publishing and hash-checking this additional module into the same
directory as the reviewed operators, run:

```bash
node reviewed-baseline-console-diagnostic.mjs --baseline
```

The only target is the existing fixed baseline. The module performs the
original account/app/revision/replica metadata checks and the existing internal
GET probe. It does not retrieve service credentials, create receipts, change
traffic or configuration, install an extension, send terminal input, or retry
the command. Its injected spawn observer requires the exact baseline command,
protected logging environment, and inherited-stdin/private-output configuration.

The CLI's 45-second console timeout remains unchanged. After the original
adapter settles, the observer allows at most one additional second for child
exit/stream-close events to arrive. This is an observation grace period, not an
extended command deadline.

## Safe output

The single JSON report contains child exit/close observations, bounded duration
and byte counts, kill-request timing and signal, the presence and safe projection
of the exact runtime marker, and fixed allowlisted error categories. Combined
private capture is capped at 2 MiB. Raw stdout, stderr, exception messages,
WebSocket URLs, tokens, environment values, and unknown marker properties are
never returned or persisted.

The first diagnostic observed exit code 1 after 4,934 ms, no kill or signal,
zero stdout bytes, 3,084 stderr bytes, and no runtime marker. It established a
fast WebSocket failure before runtime output; it did not expose the handshake
status or establish its cause. That process has exited and its raw in-memory
capture was not retained. A subsequent diagnostic identified an unambiguous
HTTP 404 handshake with `WebSocketBadStatusException`, still with no runtime
output. A short `node --version` command then passed through the same adapter
against the exact baseline replica. This establishes that the short command's
target and transport work; it does not establish the specific cause of the long
command's 404 or replace the full runtime proof.

Earlier compact commands subsequently completed the CLI process with exit 0
but emitted command syntax errors and no runtime marker. Fixed read-only
comparisons showed different handling for each quote type: `node -p '173+269'`
returned the literal expression, while `node -p "173+269"` returned its sum.
The observed startup path therefore retained single quotes and removed double
quotes. The reviewed correction supplies a whitespace-free bootstrap containing
single-quoted JavaScript strings and no outer wrapping quotes. It explicitly
rejects double-quote characters while preserving the decoded program, integrity
check, and strict proof parser. The full corrected baseline proof is still
required.

The diagnostic now additionally reports one explicit `Handshake status` integer
from 100 through 599, or null when absent or conflicting. Conflicting statuses
set a separate ambiguity flag. Exception types come only from a fixed list of
known WebSocket, SSL, and network types appearing as exception lines. Literal
URI-size, header-size, and malformed-command phrases produce fixed categories;
no category is inferred merely from an HTTP number. No response headers, raw
messages, arbitrary type names, or URLs are extracted.

An optional bounded IIS 404 substatus is extracted only from explicit `HTTP Error
404.N` or `IIS Detailed Error - 404.N` text, with a separate ambiguity flag.
Literal query-string-too-long wording has its own category. A generic HTTP 404
does not establish either finding.

The outer status still comes from the unchanged probe. A valid runtime marker
followed by timeout or nonzero exit remains **blocked**. A marker found only on
CLI stderr also cannot satisfy the original stdout proof. A
`kill_after_deadline_*` classification means a kill request was observed after
the declared deadline; it does not attribute the kill to a specific timer or
explain why the process remained open. Output-limit and interruption evidence
are reported separately.

## Exact CLI source findings

The observed Cloud Shell provider is the built-in containerapp command from
Azure CLI 2.91.0, with no containerapp extension installed. Its official tag
resolves to `da4c0548a2725ea3d08b1d94b8e7fa1b0b07256e`.

- In [custom.py](https://github.com/Azure/azure-cli/blob/da4c0548a2725ea3d08b1d94b8e7fa1b0b07256e/src/azure-cli/azure/cli/command_modules/containerapp/custom.py#L3535-L3562), both console threads are daemons, with no join; the main loop watches the connection flag and thread liveness. A blocked stdin read alone does not establish the observed cause.
- In [_ssh_utils.py](https://github.com/Azure/azure-cli/blob/da4c0548a2725ea3d08b1d94b8e7fa1b0b07256e/src/azure-cli/azure/cli/command_modules/containerapp/_ssh_utils.py#L51-L88), WebSocket connect has no explicit call timeout, and the complete command is URL-encoded without local shell splitting.
- The same [reader implementation](https://github.com/Azure/azure-cli/blob/da4c0548a2725ea3d08b1d94b8e7fa1b0b07256e/src/azure-cli/azure/cli/command_modules/containerapp/_ssh_utils.py#L120-L150) receives without an explicit call timeout, prints proxy error frames without immediately disconnecting, and forwards both remote stdout and remote stderr to the CLI's stdout.
- A fixed Python shutdown-lock classification covers the known buffered-I/O finalization diagnostic documented in [CPython's implementation](https://github.com/python/cpython/blob/v3.13.1/Modules/_io/bufferedio.c#L289-L319). The actual Cloud Shell failure has not yet been attributed to that condition or to a Python version.

These facts motivate the observations; they do not establish the cause of the
original HTTP 404. The separately reviewed startup-argument correction preserves
the original program and requires a new successful baseline proof before any
release write.

## Focused verification

```bash
node --test tests/unit/reviewed-baseline-console-diagnostic.test.mjs
```

Sixteen offline cases cover successful proof, nonzero exit after a valid marker,
timeout with and without a marker, malformed/duplicate/rejected markers, safe
error classification, exact target/command/logging scope, bounded output,
stderr-only proof rejection, target failure before spawn, bounded and ambiguous
handshake statuses, exact allowlisted exception types, literal size/command
classification without guessing from status codes, and bounded literal IIS
substatus/query-length evidence. Runtime-generated private canaries verify that
neither raw text nor URL/token fields escape.
