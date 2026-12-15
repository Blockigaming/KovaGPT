import { execFile, spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  AZURE_PRIVATE_ENV,
  BASELINE,
  SELECT_APP,
  createAzureCli,
  createAzureConsoleRunner,
  requireCondition,
  safeFailure,
} from "./reviewed-release-guards.mjs";
import {
  parseRevisionProbe,
  probeExactRevision,
  revisionProbeCommand,
} from "./reviewed-revision-probe.mjs";

const PREFIX = "KOVA_REVIEWED_REVISION_PROBE=";
const CAPTURE_LIMIT = 2 * 1024 * 1024;
const CLOSE_GRACE_MS = 1000;
const SIGNALS = new Set([
  "SIGKILL",
  "SIGTERM",
  "SIGINT",
  "SIGHUP",
  "SIGABRT",
  "SIGPIPE",
  "SIGQUIT",
  "SIGSEGV",
]);
const ERROR_PATTERNS = [
  [
    "command_syntax_error_observed",
    /SyntaxError:|syntax error(?: near|:)|unterminated quoted string|unexpected (?:token|end of input)/iu,
  ],
  [
    "command_executable_missing_observed",
    /(?:node|\/bin\/node): (?:not found|No such file)|executable file not found in \$PATH/iu,
  ],
  [
    "transport_authentication_error_observed",
    /Handshake status (?:401|403)\b|HTTP\/\d(?:\.\d)? (?:401|403)\b|AuthorizationFailed|AuthenticationFailed|\bUnauthorized\b|\bForbidden\b|\bAADSTS\d+\b/iu,
  ],
  [
    "websocket_transport_error_observed",
    /WebSocket\w*(?:Exception|Error)|Handshake status|connection is already closed|failed to connect|certificate verify failed/iu,
  ],
  [
    "network_resolution_error_observed",
    /Name or service not known|Temporary failure in name resolution|nodename nor servname provided/iu,
  ],
  ["terminal_error_observed", /Inappropriate ioctl for device|termios\.error|not a tty/iu],
  [
    "cli_argument_error_observed",
    /unrecognized arguments|invalid choice:|the following arguments are required|argument [^\n]{1,80}expected (?:one|at least)/iu,
  ],
  ["traceback_observed", /(?:^|\n)Traceback \(most recent call last\):/u],
  [
    "python_shutdown_lock_error_observed",
    /(?:_enter_buffered_busy|could not acquire lock)[\s\S]{0,300}at interpreter shutdown/iu,
  ],
  [
    "request_uri_too_long_observed",
    /Request[- ]URI Too (?:Long|Large)|URI Too Long|request (?:uri|target|line) (?:is )?too (?:long|large)/iu,
  ],
  [
    "request_header_too_large_observed",
    /Request Header Fields Too Large|Request Header Or Cookie Too Large|request headers? (?:is |are )?too (?:long|large)|header too long/iu,
  ],
  [
    "malformed_command_observed",
    /(?:invalid|malformed|unsupported) (?:startup )?command\b|(?:unable|failed) to parse (?:the )?(?:startup )?command|command (?:parsing failed|parse error)|unterminated quoted string/iu,
  ],
  ["query_string_too_long_observed", /query string(?: length)? (?:is |was )?too (?:long|large)/iu],
];
const TRANSPORT_EXCEPTION_TYPES = [
  "WebSocketException",
  "WebSocketBadStatusException",
  "WebSocketConnectionClosedException",
  "WebSocketTimeoutException",
  "WebSocketProtocolException",
  "WebSocketPayloadException",
  "WebSocketAddressException",
  "WebSocketProxyException",
  "SSLError",
  "SSLCertVerificationError",
  "CertificateError",
  "TimeoutError",
  "ConnectionError",
  "ConnectionRefusedError",
  "ConnectionResetError",
  "BrokenPipeError",
  "gaierror",
  "ProxyError",
  "ConnectTimeout",
  "ReadTimeout",
];

const duration = (start, end) =>
  Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(0, Math.min(600_000, Math.round(end - start)))
    : null;
const exitCode = (value) => (Number.isInteger(value) && value >= 0 && value <= 255 ? value : null);
const signalName = (value) => (value == null ? null : SIGNALS.has(value) ? value : "other_signal");
const stripAnsi = (value) => value.replace(/\x1b\[[0-9;]*[A-Za-z]/gu, "");

// Only the existing proof parser's projection, or the one fixed rejection
// marker emitted by the reviewed program, can leave this module. Extra marker
// properties, CLI text, exception messages, URLs, and credentials never do.
export function inspectSafeRuntimeMarker(output) {
  const lines = stripAnsi(output)
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(PREFIX));
  const report = { present: lines.length > 0, count: lines.length, status: "absent", result: null };
  if (lines.length === 0) return report;
  if (lines.length !== 1) return { ...report, status: "ambiguous" };
  try {
    const proof = parseRevisionProbe(output, BASELINE);
    return { ...report, status: "valid", result: { schemaVersion: 1, status: "passed", ...proof } };
  } catch {
    /* The fixed failure marker is checked separately below. */
  }
  let value;
  try {
    value = JSON.parse(lines[0].slice(PREFIX.length));
  } catch {
    return { ...report, status: "invalid" };
  }
  if (
    value?.schemaVersion === 1 &&
    value.status === "blocked" &&
    value.failureCategory === "runtime_probe_rejected"
  )
    return {
      ...report,
      status: "rejected",
      result: { schemaVersion: 1, status: "blocked", failureCategory: "runtime_probe_rejected" },
    };
  return { ...report, status: "invalid" };
}

export function observedErrorCategories(stdout, stderr) {
  const combined = stripAnsi(`${stdout}\n${stderr}`);
  const categories = ERROR_PATTERNS.filter(([, pattern]) => pattern.test(combined)).map(
    ([name]) => name,
  );
  if (/(?:^|\n)ERROR:/u.test(stripAnsi(stdout)))
    categories.push("stdout_proxy_error_line_observed");
  if (/(?:^|\n)ERROR:/u.test(stripAnsi(stderr))) categories.push("stderr_cli_error_line_observed");
  return categories;
}

// Do not extract arbitrary exception names, error messages, response headers,
// or URLs. The integer must occur in the literal WebSocket handshake wording;
// conflicting valid statuses remain explicitly ambiguous.
export function observedTransportDetails(stdout, stderr) {
  const combined = stripAnsi(`${stdout}\n${stderr}`).slice(0, CAPTURE_LIMIT);
  const statuses = new Set();
  for (const match of combined.matchAll(
    /\bHandshake status[ \t]+([1-5][0-9]{2})(?=[ \t\r\n]|$)/giu,
  )) {
    statuses.add(Number(match[1]));
    if (statuses.size > 1) break;
  }
  const iis404Substatuses = new Set();
  for (const match of combined.matchAll(
    /\b(?:HTTP Error|IIS Detailed Error[ \t]*-)[ \t]+404\.([0-9]{1,2})(?=[ \t\r\n<:-]|$)/giu,
  )) {
    iis404Substatuses.add(Number(match[1]));
    if (iis404Substatuses.size > 1) break;
  }
  const exceptionTypes = TRANSPORT_EXCEPTION_TYPES.filter((name) =>
    new RegExp(
      `(?:^|\\n)[\\t ]*(?:ERROR:[\\t ]*)?(?:[A-Za-z_][A-Za-z0-9_]*\\.){0,8}${name}:(?:[\\t ]|$)`,
      "u",
    ).test(combined),
  );
  return {
    handshakeStatus: statuses.size === 1 ? [...statuses][0] : null,
    handshakeStatusAmbiguous: statuses.size > 1,
    iis404Substatus: iis404Substatuses.size === 1 ? [...iis404Substatuses][0] : null,
    iis404SubstatusAmbiguous: iis404Substatuses.size > 1,
    exceptionTypes,
  };
}

function validateSpawnScope(program, args, options) {
  requireCondition(program === "az" && Array.isArray(args), "diagnostic_console_scope_rejected");
  const replica = args[args.indexOf("--replica") + 1];
  const expected = [
    "containerapp",
    "exec",
    ...SELECT_APP,
    "--revision",
    BASELINE.revision,
    "--replica",
    replica,
    "--container",
    "web",
    "--command",
    revisionProbeCommand(BASELINE, replica),
    "--only-show-errors",
  ];
  requireCondition(
    JSON.stringify(args) === JSON.stringify(expected) &&
      JSON.stringify(options.stdio) === JSON.stringify(["inherit", "pipe", "pipe"]) &&
      Object.entries(AZURE_PRIVATE_ENV).every(([name, value]) => options.env?.[name] === value),
    "diagnostic_console_scope_rejected",
  );
}

export function createDiagnosticConsoleRunner({
  spawnImpl = spawn,
  terminal = process.stdin,
  signals = process,
  clock = () => performance.now(),
} = {}) {
  const state = {
    called: false,
    spawned: false,
    scopeRejected: false,
    spawnError: null,
    startedAt: null,
    adapterSettledAt: null,
    exitAt: null,
    closeAt: null,
    exited: false,
    closed: false,
    code: null,
    signal: null,
    killRequested: false,
    killAt: null,
    killSignal: null,
    interrupted: false,
    timeoutMs: null,
    stdoutBytes: 0,
    stderrBytes: 0,
    capturedBytes: 0,
    captureTruncated: false,
    captureFailed: false,
    firstCompleteStdoutMarkerAt: null,
  };
  const captured = { stdout: [], stderr: [] };
  let closedResolve;
  const closeObserved = new Promise((resolve) => {
    closedResolve = resolve;
  });
  const text = (channel) => Buffer.concat(captured[channel]).toString("utf8");
  const observeChunk = (chunk, channel) => {
    try {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
      state[`${channel}Bytes`] += bytes.length;
      const length = Math.min(bytes.length, Math.max(0, CAPTURE_LIMIT - state.capturedBytes));
      if (length) captured[channel].push(Buffer.from(bytes.subarray(0, length)));
      state.capturedBytes += length;
      if (length < bytes.length) state.captureTruncated = true;
      if (channel === "stdout" && state.firstCompleteStdoutMarkerAt === null) {
        const marker = inspectSafeRuntimeMarker(text("stdout"));
        if (["valid", "rejected"].includes(marker.status))
          state.firstCompleteStdoutMarkerAt = clock();
      }
    } catch {
      state.captureFailed = true;
    }
  };
  const observeInterrupt = () => {
    state.interrupted = true;
  };
  const observedSpawn = (program, args, options) => {
    try {
      validateSpawnScope(program, args, options);
    } catch (error) {
      state.scopeRejected = true;
      throw error;
    }
    state.startedAt = clock();
    let child;
    try {
      child = spawnImpl(program, args, options);
    } catch (error) {
      state.spawnError =
        error?.code === "ENOENT"
          ? "cli_executable_missing"
          : error?.code === "EACCES"
            ? "cli_executable_permission_denied"
            : "child_spawn_failed";
      throw error;
    }
    state.spawned = true;
    child.stdout.on("data", (chunk) => observeChunk(chunk, "stdout"));
    child.stderr.on("data", (chunk) => observeChunk(chunk, "stderr"));
    child.on("error", (error) => {
      state.spawnError =
        error?.code === "ENOENT"
          ? "cli_executable_missing"
          : error?.code === "EACCES"
            ? "cli_executable_permission_denied"
            : "child_process_error";
    });
    child.on("exit", (code, signal) => {
      state.exited = true;
      state.exitAt = clock();
      state.code = exitCode(code);
      state.signal = signalName(signal);
    });
    child.on("close", (code, signal) => {
      state.closed = true;
      state.closeAt = clock();
      state.code = exitCode(code);
      state.signal = signalName(signal);
      closedResolve();
    });
    const originalKill = child.kill;
    child.kill = function (signal) {
      state.killRequested = true;
      state.killAt ??= clock();
      state.killSignal = signalName(signal);
      return Reflect.apply(originalKill, this, [signal]);
    };
    return child;
  };
  const originalRunner = createAzureConsoleRunner({ spawnImpl: observedSpawn, terminal, signals });
  const report = () => {
    const stdout = text("stdout"),
      stderr = text("stderr");
    const stdoutMarker = inspectSafeRuntimeMarker(stdout),
      stderrMarker = inspectSafeRuntimeMarker(stderr);
    const killElapsedMs = duration(state.startedAt, state.killAt);
    const deadlineElapsedAtKill =
      state.killRequested && killElapsedMs !== null && killElapsedMs >= state.timeoutMs;
    const categories = observedErrorCategories(stdout, stderr);
    if (state.scopeRejected) categories.push("diagnostic_console_scope_rejected");
    if (state.spawnError) categories.push(state.spawnError);
    if (state.interrupted) categories.push("interruption_observed");
    if (state.stdoutBytes + state.stderrBytes > CAPTURE_LIMIT)
      categories.push("adapter_output_limit_exceeded");
    if (state.captureFailed) categories.push("diagnostic_capture_failed");
    if (deadlineElapsedAtKill)
      categories.push(
        stdoutMarker.status === "valid"
          ? "kill_after_deadline_with_valid_stdout_marker"
          : "kill_after_deadline_without_valid_stdout_marker",
      );
    if (stdoutMarker.status === "rejected") categories.push("runtime_probe_rejected");
    if (["invalid", "ambiguous"].includes(stdoutMarker.status))
      categories.push("runtime_marker_invalid_or_ambiguous");
    if (state.exited && !state.closed) categories.push("child_exited_without_stream_close");
    return {
      attempted: state.called,
      spawned: state.spawned,
      durationMs: duration(
        state.startedAt,
        state.closeAt ?? state.exitAt ?? state.adapterSettledAt,
      ),
      adapterTimeoutMs: state.timeoutMs,
      exitObserved: state.exited,
      closeObserved: state.closed,
      exitCode: state.code,
      exitSignal: state.signal,
      killRequested: state.killRequested,
      killSignal: state.killSignal,
      killElapsedMs,
      deadlineElapsedAtKill,
      stdoutBytes: state.stdoutBytes,
      stderrBytes: state.stderrBytes,
      captureTruncated: state.captureTruncated,
      firstCompleteStdoutMarkerMs: duration(state.startedAt, state.firstCompleteStdoutMarkerAt),
      stdoutMarker,
      stderrMarker,
      transport: observedTransportDetails(stdout, stderr),
      classifications: [...new Set(categories)],
    };
  };
  return {
    async executeConsole(args, options) {
      requireCondition(!state.called, "diagnostic_console_repeated");
      requireCondition(
        Number.isInteger(options?.timeout) && options.timeout > 0 && options.timeout <= 45_000,
        "diagnostic_console_timeout_invalid",
      );
      state.called = true;
      state.timeoutMs = options.timeout;
      signals.on("SIGINT", observeInterrupt);
      signals.on("SIGTERM", observeInterrupt);
      try {
        return await originalRunner(args, options);
      } finally {
        state.adapterSettledAt = clock();
        signals.removeListener("SIGINT", observeInterrupt);
        signals.removeListener("SIGTERM", observeInterrupt);
        if (state.spawned && !state.closed) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, CLOSE_GRACE_MS);
            closeObserved.then(() => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      }
    },
    report,
  };
}

export async function runBaselineConsoleDiagnostic({
  execute = execFile,
  spawnImpl = spawn,
  terminal = process.stdin,
  signals = process,
  clock = () => performance.now(),
} = {}) {
  const observer = createDiagnosticConsoleRunner({ spawnImpl, terminal, signals, clock });
  const az = createAzureCli({ execute, executeConsole: observer.executeConsole });
  try {
    await probeExactRevision(az, BASELINE);
    return {
      schemaVersion: 1,
      diagnostic: "baseline_console_observation",
      status: "passed",
      console: observer.report(),
    };
  } catch (error) {
    return {
      schemaVersion: 1,
      diagnostic: "baseline_console_observation",
      status: "blocked",
      failureCategory: safeFailure(error),
      console: observer.report(),
    };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    requireCondition(
      process.argv.length === 3 && process.argv[2] === "--baseline",
      "baseline_probe_flag_required",
    );
    const receipt = await runBaselineConsoleDiagnostic();
    console.log(JSON.stringify(receipt));
    if (receipt.status !== "passed") process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ status: "blocked", failureCategory: safeFailure(error) }));
    process.exitCode = 1;
  }
}
