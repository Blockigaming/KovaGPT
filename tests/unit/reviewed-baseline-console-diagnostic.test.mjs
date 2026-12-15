import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import {
  AZURE_PRIVATE_ENV,
  BASELINE,
  SELECT_APP,
} from "../../scripts/azure/reviewed-release-guards.mjs";
import { revisionProbeCommand } from "../../scripts/azure/reviewed-revision-probe.mjs";
import {
  createDiagnosticConsoleRunner,
  inspectSafeRuntimeMarker,
  observedErrorCategories,
  observedTransportDetails,
  runBaselineConsoleDiagnostic,
} from "../../scripts/azure/reviewed-baseline-console-diagnostic.mjs";
import {
  PRIVATE_CANARY,
  RELEASE,
  operatorFixture,
} from "../helpers/reviewed-release-operator-fixture.mjs";

const replica = `${BASELINE.revision}-fixture-123`;
const args = () => [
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
const marker = (extra = {}) =>
  `KOVA_REVIEWED_REVISION_PROBE=${JSON.stringify({
    schemaVersion: 1,
    status: "passed",
    sourceSha: BASELINE.sha,
    platformIdentity: "matched",
    health: "ok",
    readiness: "ready",
    ...extra,
  })}\n`;

function harness(action) {
  const modes = [];
  const terminal = { isTTY: true, isRaw: false, setRawMode: (value) => modes.push(value) };
  const signals = new EventEmitter();
  const f = operatorFixture();
  const spawned = [];
  const execute = (_program, argv, _options, callback) => {
    assert.deepEqual(argv.slice(-3), ["--only-show-errors", "--output", "json"]);
    f.az(argv.slice(0, -3)).then(
      (value) => callback(null, JSON.stringify(value)),
      (error) => callback(error),
    );
  };
  const spawnImpl = (program, argv, options) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kills = [];
    child.finish = (code = 0, signal = null) => {
      child.emit("exit", code, signal);
      child.stdout.end();
      child.stderr.end();
      child.emit("close", code, signal);
    };
    child.kill = (signal) => {
      child.kills.push(signal);
      queueMicrotask(() => child.finish(null, signal));
      return true;
    };
    spawned.push({ program, argv, options, child });
    queueMicrotask(() => action(child));
    return child;
  };
  return { ...f, execute, spawnImpl, terminal, signals, modes, spawned };
}

test("baseline diagnostic keeps the original exact proof and successful close requirements", async () => {
  const privateLocation = new URL("wss://example.invalid/");
  privateLocation.searchParams.set("token", PRIVATE_CANARY);
  const h = harness((child) => {
    child.stdout.write(marker({ private: PRIVATE_CANARY }));
    child.stderr.write(privateLocation.href);
    child.finish();
  });
  const result = await runBaselineConsoleDiagnostic(h);
  assert.equal(result.status, "passed");
  assert.equal(h.spawned.length, 1);
  assert.deepEqual(h.spawned[0].argv, args());
  assert.equal(result.console.exitCode, 0);
  assert.equal(result.console.exitSignal, null);
  assert.equal(result.console.exitObserved, true);
  assert.equal(result.console.closeObserved, true);
  assert.equal(result.console.killRequested, false);
  assert.equal(result.console.stdoutMarker.status, "valid");
  assert.equal(result.console.stdoutMarker.result.sourceSha, BASELINE.sha);
  assert.equal(result.console.stderrBytes, Buffer.byteLength(privateLocation.href));
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
  assert.equal(JSON.stringify(result).includes("wss://"), false);
  assert.deepEqual(h.modes, [true, false, false]);
  assert.equal(h.state.mutations.length, 0);
});

test("valid marker followed by nonzero exit remains blocked with separate exit evidence", async () => {
  const h = harness((child) => {
    child.stdout.write(marker());
    child.stderr.write(PRIVATE_CANARY);
    child.finish(1);
  });
  const result = await runBaselineConsoleDiagnostic(h);
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCategory, "azure_exec_failed");
  assert.equal(result.console.stdoutMarker.status, "valid");
  assert.equal(result.console.exitCode, 1);
  assert.equal(result.console.killRequested, false);
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
});

test("timeout after a valid marker is observed but never converted into accepted proof", async () => {
  const h = harness((child) => child.stdout.write(marker()));
  const observer = createDiagnosticConsoleRunner(h);
  await assert.rejects(
    observer.executeConsole(args(), { env: AZURE_PRIVATE_ENV, timeout: 10 }),
    /azure_exec_failed/u,
  );
  const result = observer.report();
  assert.equal(result.stdoutMarker.status, "valid");
  assert.equal(result.exitSignal, "SIGKILL");
  assert.equal(result.exitObserved, true);
  assert.equal(result.closeObserved, true);
  assert.equal(result.killRequested, true);
  assert.equal(result.deadlineElapsedAtKill, true);
  assert.equal(
    result.classifications.includes("kill_after_deadline_with_valid_stdout_marker"),
    true,
  );
  assert.equal(result.firstCompleteStdoutMarkerMs <= result.killElapsedMs, true);
  assert.deepEqual(h.spawned[0].child.kills, ["SIGKILL"]);
  assert.equal(h.signals.listenerCount("SIGINT"), 0);
  assert.equal(h.signals.listenerCount("SIGTERM"), 0);
});

test("timeout without marker remains distinguishable from runtime rejection or a completed probe", async () => {
  const h = harness((child) => child.stderr.write(PRIVATE_CANARY));
  const observer = createDiagnosticConsoleRunner(h);
  await assert.rejects(
    observer.executeConsole(args(), { env: AZURE_PRIVATE_ENV, timeout: 10 }),
    /azure_exec_failed/u,
  );
  const result = observer.report();
  assert.equal(result.stdoutMarker.status, "absent");
  assert.equal(
    result.classifications.includes("kill_after_deadline_without_valid_stdout_marker"),
    true,
  );
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
});

test("only fixed marker fields can be reported, including fixed runtime rejection", () => {
  const rejected = `KOVA_REVIEWED_REVISION_PROBE=${JSON.stringify({ schemaVersion: 1, status: "blocked", failureCategory: "runtime_probe_rejected", private: PRIVATE_CANARY })}\n`;
  assert.deepEqual(inspectSafeRuntimeMarker(rejected), {
    present: true,
    count: 1,
    status: "rejected",
    result: { schemaVersion: 1, status: "blocked", failureCategory: "runtime_probe_rejected" },
  });
  assert.equal(inspectSafeRuntimeMarker(marker() + marker()).status, "ambiguous");
  assert.equal(inspectSafeRuntimeMarker(marker({ sourceSha: RELEASE.sha })).status, "invalid");
  assert.equal(
    inspectSafeRuntimeMarker(`KOVA_REVIEWED_REVISION_PROBE=${PRIVATE_CANARY}\n`).status,
    "invalid",
  );
  for (const value of [
    rejected,
    marker({ private: PRIVATE_CANARY }),
    `KOVA_REVIEWED_REVISION_PROBE=${PRIVATE_CANARY}\n`,
  ])
    assert.equal(JSON.stringify(inspectSafeRuntimeMarker(value)).includes(PRIVATE_CANARY), false);
});

test("known syntax/auth/transport/terminal text produces literal categories without raw diagnostics", () => {
  const categories = observedErrorCategories(
    `ERROR: SyntaxError: ${PRIVATE_CANARY}\n`,
    `ERROR: Handshake status 403 ${PRIVATE_CANARY}\ntermios.error: Inappropriate ioctl for device\n_enter_buffered_busy: could not acquire lock at interpreter shutdown\n`,
  );
  assert.equal(categories.includes("command_syntax_error_observed"), true);
  assert.equal(categories.includes("transport_authentication_error_observed"), true);
  assert.equal(categories.includes("websocket_transport_error_observed"), true);
  assert.equal(categories.includes("terminal_error_observed"), true);
  assert.equal(categories.includes("python_shutdown_lock_error_observed"), true);
  assert.equal(categories.includes("stdout_proxy_error_line_observed"), true);
  assert.equal(categories.includes("stderr_cli_error_line_observed"), true);
  assert.equal(JSON.stringify(categories).includes(PRIVATE_CANARY), false);
});

test("transport detail exposes only a bounded explicit handshake integer and allowlisted exception type", () => {
  const output = `websocket._exceptions.WebSocketBadStatusException: Handshake status 400 Bad Request - ${PRIVATE_CANARY}\n`;
  assert.deepEqual(observedTransportDetails("", output), {
    handshakeStatus: 400,
    handshakeStatusAmbiguous: false,
    iis404Substatus: null,
    iis404SubstatusAmbiguous: false,
    exceptionTypes: ["WebSocketBadStatusException"],
  });
  assert.deepEqual(observedTransportDetails("", `Handshake status 400 Bad Request\n${output}`), {
    handshakeStatus: 400,
    handshakeStatusAmbiguous: false,
    iis404Substatus: null,
    iis404SubstatusAmbiguous: false,
    exceptionTypes: ["WebSocketBadStatusException"],
  });
  assert.equal(
    JSON.stringify(observedTransportDetails("", output)).includes(PRIVATE_CANARY),
    false,
  );
});

test("ambiguous, out-of-range, embedded, and malformed status values cannot become a guessed HTTP status", () => {
  assert.deepEqual(
    observedTransportDetails(
      "Handshake status 400 Bad Request\n",
      "Handshake status 502 Bad Gateway\n",
    ),
    {
      handshakeStatus: null,
      handshakeStatusAmbiguous: true,
      iis404Substatus: null,
      iis404SubstatusAmbiguous: false,
      exceptionTypes: [],
    },
  );
  for (const value of ["099", "600", "999", "4000", "400.5", "400secret", "-400", "4e2"]) {
    assert.equal(
      observedTransportDetails("", `Handshake status ${value} ${PRIVATE_CANARY}`).handshakeStatus,
      null,
    );
  }
  assert.equal(observedTransportDetails("", "HTTP/1.1 414 URI Too Long").handshakeStatus, null);
  assert.equal(observedTransportDetails("", PRIVATE_CANARY).handshakeStatus, null);
});

test("transport exception names are exact allowlisted line types and never arbitrary message content", () => {
  const output = `ssl.SSLCertVerificationError: ${PRIVATE_CANARY}\nsocket.gaierror: ${PRIVATE_CANARY}\nrequests.exceptions.ProxyError: ${PRIVATE_CANARY}\nWebSocketPrivateCanaryError: ${PRIVATE_CANARY}\nmessage mentions WebSocketTimeoutException: ${PRIVATE_CANARY}\n`;
  assert.deepEqual(observedTransportDetails("", output).exceptionTypes, [
    "SSLCertVerificationError",
    "gaierror",
    "ProxyError",
  ]);
  assert.equal(
    JSON.stringify(observedTransportDetails("", output)).includes(PRIVATE_CANARY),
    false,
  );
});

test("IIS substatus and query-length evidence require literal bounded text rather than a generic 404", () => {
  const text = `<title>IIS Detailed Error - 404.15 - Not Found</title>\nThe query string is too long. ${PRIVATE_CANARY}`;
  assert.equal(observedTransportDetails("", text).iis404Substatus, 15);
  assert.equal(observedTransportDetails("", text).iis404SubstatusAmbiguous, false);
  assert.equal(observedErrorCategories("", text).includes("query_string_too_long_observed"), true);
  assert.equal(
    observedTransportDetails("", "Handshake status 404 Not Found").iis404Substatus,
    null,
  );
  assert.equal(
    observedErrorCategories("", "HTTP Error 404.15 - Not Found").includes(
      "query_string_too_long_observed",
    ),
    false,
  );
  assert.equal(JSON.stringify(observedTransportDetails("", text)).includes(PRIVATE_CANARY), false);
});

test("conflicting, unbounded, or out-of-context IIS substatus values cannot become a guessed cause", () => {
  const details = observedTransportDetails(
    "HTTP Error 404.15 - Not Found",
    "HTTP Error 404.14 - Not Found",
  );
  assert.equal(details.iis404Substatus, null);
  assert.equal(details.iis404SubstatusAmbiguous, true);
  for (const text of [
    "HTTP Error 404.999 - Error",
    "HTTP Error 404.-1 - Error",
    "HTTP Error 404.15secret - Error",
    "HTTP Error 404.15.2 - Error",
    "status=404.15",
    "HTTP Error 500.15 - Error",
  ])
    assert.equal(observedTransportDetails("", text).iis404Substatus, null);
});

test("literal size/command categories do not infer URI length or malformed commands from numeric status", async () => {
  assert.equal(
    observedErrorCategories("", "Handshake status 414 failure").includes(
      "request_uri_too_long_observed",
    ),
    false,
  );
  const cases = [
    ["Request-URI Too Long", "request_uri_too_long_observed"],
    ["Request Header Fields Too Large", "request_header_too_large_observed"],
    ["Failed to parse startup command", "malformed_command_observed"],
  ];
  for (const [text, category] of cases)
    assert.equal(
      observedErrorCategories("", `${text}: ${PRIVATE_CANARY}`).includes(category),
      true,
    );
  const h = harness((child) => {
    child.stderr.write(
      `ERROR: Handshake status 431 Request Header Fields Too Large ${PRIVATE_CANARY}\nwebsocket._exceptions.WebSocketBadStatusException: ${PRIVATE_CANARY}\n`,
    );
    child.finish(1);
  });
  const result = await runBaselineConsoleDiagnostic(h);
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCategory, "azure_exec_failed");
  assert.equal(result.console.transport.handshakeStatus, 431);
  assert.deepEqual(result.console.transport.exceptionTypes, ["WebSocketBadStatusException"]);
  assert.equal(result.console.classifications.includes("request_header_too_large_observed"), true);
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
});

test("candidate, arbitrary command, or altered logging options cannot spawn a diagnostic child", async () => {
  for (const change of [
    (argv, _options) => {
      argv[argv.indexOf("--revision") + 1] = RELEASE.revision;
    },
    (argv, _options) => {
      argv[argv.indexOf("--command") + 1] = "printenv";
    },
    (argv, _options) => {
      argv.push("--debug");
    },
    (_argv, options) => {
      options.env.AZURE_LOGGING_ENABLE_LOG_FILE = "true";
    },
  ]) {
    const h = harness(() => assert.fail("must not run child"));
    const observer = createDiagnosticConsoleRunner(h);
    const argv = args();
    const options = { env: { ...AZURE_PRIVATE_ENV }, timeout: 10 };
    change(argv, options);
    await assert.rejects(observer.executeConsole(argv, options), /azure_exec_failed/u);
    assert.equal(h.spawned.length, 0);
    assert.equal(
      observer.report().classifications.includes("diagnostic_console_scope_rejected"),
      true,
    );
  }
});

test("capture overflow is bounded, kills once through the original adapter, and reports no payload", async () => {
  const h = harness((child) => child.stdout.write(PRIVATE_CANARY.repeat(50_000)));
  const observer = createDiagnosticConsoleRunner(h);
  await assert.rejects(
    observer.executeConsole(args(), { env: AZURE_PRIVATE_ENV, timeout: 1000 }),
    /azure_exec_failed/u,
  );
  const result = observer.report();
  assert.equal(result.captureTruncated, true);
  assert.equal(result.classifications.includes("adapter_output_limit_exceeded"), true);
  assert.equal(result.stdoutBytes > 2 * 1024 * 1024, true);
  assert.equal(JSON.stringify(result).length < 2000, true);
  assert.equal(JSON.stringify(result).includes(PRIVATE_CANARY), false);
  assert.deepEqual(h.spawned[0].child.kills, ["SIGKILL"]);
});

test("a marker in CLI stderr is visible as diagnostic evidence but cannot satisfy original stdout proof", async () => {
  const h = harness((child) => {
    child.stderr.write(marker());
    child.finish();
  });
  const result = await runBaselineConsoleDiagnostic(h);
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCategory, "runtime_probe_output_invalid");
  assert.equal(result.console.stdoutMarker.status, "absent");
  assert.equal(result.console.stderrMarker.status, "valid");
});

test("wrong live target blocks before any console child and adds no Azure mutation", async () => {
  const h = harness(() => assert.fail("must not spawn"));
  h.state.account.tenantId = "another-tenant";
  const result = await runBaselineConsoleDiagnostic(h);
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCategory, "azure_account_or_cloud_mismatch");
  assert.equal(result.console.attempted, false);
  assert.equal(h.spawned.length, 0);
  assert.equal(h.state.mutations.length, 0);
});
