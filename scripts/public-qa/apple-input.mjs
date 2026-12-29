// The UI test runner gets only fixed Safari gestures. It posts their results
// back over a private loopback channel and waits for one command at a time.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";

export function startupDeadlineMs(target) {
  assert.ok(["Mac", "iPhone", "iPad"].includes(target));
  return (target === "Mac" ? 5 : 20) * 60_000;
}

export function appleDestination(target, udid) {
  if (target === "Mac") return "platform=macOS";
  assert.ok(["iPhone", "iPad"].includes(target));
  assert.match(udid, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
  return "platform=iOS Simulator,id=" + udid;
}

export function channel({ heartbeatMs = 0 } = {}) {
  const path = "/__kova_" + randomUUID();
  let receiver = Promise.withResolvers(),
    response;
  let fault;
  async function post(req, res) {
    if (
      req.method !== "POST" ||
      req.url !== path ||
      req.socket.remoteAddress !== "127.0.0.1" ||
      response
    )
      return res.writeHead(403).end();
    const chunks = [];
    let length = 0;
    for await (const data of req) {
      length += data.length;
      if (length > 32 * 1024 * 1024) return res.writeHead(413).end();
      chunks.push(data);
    }
    res.setHeader("Cache-Control", "no-store");
    // XCTest waits for the next gesture while Safari loads and measures
    // the page. JSON permits leading whitespace. Keep the HTTP read alive
    // without issuing a gesture or fabricating an acknowledgement.
    if (heartbeatMs) {
      const timer = setInterval(() => {
        if (!res.destroyed && !res.writableEnded) res.write(" ");
      }, heartbeatMs);
      timer.unref();
      res.once("close", () => clearInterval(timer));
    }
    response = res;
    receiver.resolve(Buffer.concat(chunks));
  }
  function fail(error) {
    fault ??= error;
    receiver.resolve(null);
  }
  async function read(timeout, phase = "page measurement") {
    const timer = setTimeout(
      () => fail(Error("Missing native test acknowledgement for " + phase)),
      timeout,
    );
    try {
      const result = await receiver.promise;
      if (fault) throw fault;
      return result;
    } finally {
      clearTimeout(timer);
    }
  }
  function reply(code) {
    if (fault) throw fault;
    assert.ok(response && !response.destroyed, "Missing Safari test connection");
    const out = response;
    response = undefined;
    receiver = Promise.withResolvers();
    out.end(code);
  }
  return {
    path,
    post,
    read,
    reply,
    fail,
    get fault() {
      return fault;
    },
  };
}

// Do not start the XCTest acknowledgement clock while Xcode is compiling
// a cold simulator build. Both phases use the same isolated derived data.
export async function startAppleTests(
  target,
  destination,
  dir,
  launch,
  bootSimulator,
  list = readdirSync,
) {
  const args = [
    "-project",
    "AppleInput.xcodeproj",
    "-scheme",
    "AppleInput",
    "-sdk",
    target === "Mac" ? "macosx" : "iphonesimulator",
    "-destination",
    destination,
    "-derivedDataPath",
    join(dir, "DerivedData"),
    "-parallel-testing-enabled",
    "NO",
  ];
  const options = { cwd: dir, stdio: "inherit" };
  console.log("Building Safari UI tests for", target);
  const build = launch("xcodebuild", [...args, "-jobs", "1", "-quiet", "build-for-testing"], {
    ...options,
    timeout: 15 * 60_000,
  });
  const [code, signal] = await once(build, "close");
  assert.equal(code, 0, "Safari UI test build failed (" + (signal ?? code) + ")");
  if (target === "Mac") return launch("xcodebuild", [...args, "test-without-building"], options);

  // Resolve the artifacts while the simulator is still shut down. Avoid
  // reopening the project and resolving its scheme during the cold boot.
  const products = join(dir, "DerivedData", "Build", "Products");
  const manifests = list(products).filter((name) => name.endsWith(".xctestrun"));
  assert.equal(manifests.length, 1, "Expected one AppleInput XCTest manifest");
  const manifest = join(products, manifests[0]);
  await bootSimulator();
  console.log("Launching compiled Safari UI tests for", target, manifests[0]);
  return launch(
    "xcodebuild",
    [
      "-xctestrun",
      manifest,
      "-destination",
      destination,
      "-destination-timeout",
      "180",
      "-parallel-testing-enabled",
      "NO",
      "test-without-building",
    ],
    options,
  );
}

export async function appleInput(target) {
  assert.equal(process.platform, "darwin");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
  const destination = appleDestination(target, process.env.SIM_UDID);
  const wire = channel({ heartbeatMs: 15_000 });
  const server = createServer((req, res) => {
    // Only XCTest can use this channel. Browser requests belong on 4189.
    if (req.headers.origin || req.headers["content-type"] !== "application/octet-stream")
      return res.writeHead(403).end();
    return wire.post(req, res).catch(wire.fail);
  });
  const dir = mkdtempSync(join(tmpdir(), "kova-safari-"));
  let child;
  function cleanup() {
    if (child?.exitCode === null) child.kill();
    server.close();
    server.closeAllConnections();
    rmSync(dir, { recursive: true, force: true });
  }
  try {
    await new Promise((resolve, reject) =>
      server.once("error", reject).listen(0, "127.0.0.1", resolve),
    );
    const endpoint = "http://127.0.0.1:" + server.address().port + wire.path;
    cpSync(new URL("./apple/", import.meta.url), dir, { recursive: true });
    const source = join(dir, "AppleInputUITests.swift");
    writeFileSync(
      source,
      readFileSync(source, "utf8").replace("__KOVA_INPUT_ENDPOINT__", endpoint),
    );
    child = await startAppleTests(target, destination, dir, spawn, () =>
      execFileSync("bash", ["scripts/public-qa/native-run.sh", "--boot-simulator"], {
        stdio: "inherit",
        timeout: 5 * 60_000,
      }),
    );
    let stopping = false;
    const exit = new Promise((resolve) => {
      child.on("error", (error) => {
        wire.fail(error);
        resolve(-1);
      });
      child.on("exit", (code) => {
        if (!stopping) wire.fail(Error("Safari UI tests exited before completion (" + code + ")"));
        resolve(code);
      });
    });
    const startupMs = startupDeadlineMs(target);
    console.log("Waiting for XCTest readiness", target, startupMs, "ms maximum");
    assert.equal((await wire.read(startupMs, "XCTest startup")).toString(), "ready");
    console.log("XCTest ready", target);
    const perform = async (operation) => {
      wire.reply(JSON.stringify({ operation }));
      const result = await wire.read(60000, "Safari gesture " + operation);
      if (operation === "image") return result;
      assert.equal(result.toString(), "ok", "Missing Safari gesture acknowledgement");
    };
    return {
      get fatalSession() {
        return wire.fault;
      },
      async activate() {
        assert.notEqual(target, "Mac");
        return perform("activate");
      },
      async tap(operation) {
        assert.ok(operation === "skip" || operation === "compare");
        return perform(operation);
      },
      async shortcut(key) {
        assert.ok(target === "Mac" && ["0", "-", "="].includes(key));
        return perform(key);
      },
      async pinch(open) {
        assert.ok(target !== "Mac" && typeof open === "boolean");
        return perform(open ? "open" : "close");
      },
      screenshot: () => perform("image"),
      async close() {
        try {
          if (wire.fault) throw wire.fault;
          stopping = true;
          wire.reply(JSON.stringify({ operation: "stop" }));
          // Simulator teardown can outlast a gesture. Require xcodebuild's
          // status even when the last gesture was acknowledged.
          const timeout = setTimeout(() => child.kill(), 180000);
          try {
            assert.equal(await exit, 0, "Safari UI tests did not exit successfully");
          } finally {
            clearTimeout(timeout);
          }
        } finally {
          cleanup();
        }
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
