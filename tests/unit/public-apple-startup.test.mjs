import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import {
  startupDeadlineMs,
  appleDestination,
  channel,
  startAppleTests,
} from "../../scripts/public-qa/apple-input.mjs";

const id = "01234567-aaaa-bbbb-cccc-0123456789ab";

for (const target of ["iPhone", "iPad", "Mac"]) {
  test(
    target + " launches XCTest only after a successful build on the same destination",
    async () => {
      const destination = appleDestination(target, id);
      const calls = [];
      const build = new EventEmitter();
      const runner = new EventEmitter();
      let boots = 0;
      const launched = startAppleTests(
        target,
        destination,
        "scratch",
        (cmd, args, options) => {
          calls.push({ cmd, args, options });
          return calls.length === 1 ? build : runner;
        },
        () => {
          assert.equal(calls.length, 1);
          boots++;
        },
        (products) => {
          assert.notEqual(target, "Mac");
          assert.equal(boots, 0);
          assert.equal(products, join("scratch", "DerivedData", "Build", "Products"));
          return ["Debug-iphonesimulator", "AppleInput_iphonesimulator27.0-arm64.xctestrun"];
        },
      );
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.length, 1);
      assert.equal(calls[0].args.at(-1), "build-for-testing");
      assert.equal(calls[0].options.timeout, 900000);
      assert.equal(calls[0].args[calls[0].args.indexOf("-jobs") + 1], "1");
      assert.equal(boots, 0);
      build.emit("close", 0, null);
      assert.equal(await launched, runner);
      assert.equal(calls.length, 2);
      assert.equal(boots, target === "Mac" ? 0 : 1);
      assert.equal(calls[1].args.at(-1), "test-without-building");
      assert.equal(calls[1].options.timeout, undefined);
      const discovery = calls[1].args.indexOf("-destination-timeout");
      if (target === "Mac") assert.equal(discovery, -1);
      else assert.equal(calls[1].args[discovery + 1], "180");
      for (const [index, { cmd, args, options }] of calls.entries()) {
        assert.equal(cmd, "xcodebuild");
        assert.equal(options.cwd, "scratch");
        assert.equal(args[args.indexOf("-destination") + 1], destination);
        assert.equal(args[args.indexOf("-parallel-testing-enabled") + 1], "NO");
        if (index === 1 && target !== "Mac") {
          assert.equal(args[0], "-xctestrun");
          assert.equal(
            args[1],
            join(
              "scratch",
              "DerivedData",
              "Build",
              "Products",
              "AppleInput_iphonesimulator27.0-arm64.xctestrun",
            ),
          );
          for (const flag of [
            "-scheme",
            "-project",
            "-sdk",
            "-derivedDataPath",
            "-only-testing",
            "-skip-testing",
          ])
            assert.ok(!args.includes(flag));
          continue;
        }
        assert.equal(args[args.indexOf("-project") + 1], "AppleInput.xcodeproj");
        assert.equal(args[args.indexOf("-scheme") + 1], "AppleInput");
        assert.equal(args[args.indexOf("-derivedDataPath") + 1], join("scratch", "DerivedData"));
        assert.equal(
          args[args.indexOf("-sdk") + 1],
          target === "Mac" ? "macosx" : "iphonesimulator",
        );
      }
    },
  );
}

test("Compilation errors, interruption and spawn failures prevent all Safari gestures", async () => {
  for (const event of [
    ["close", 65, null],
    ["close", null, "SIGTERM"],
    ["error", Error("missing compiler")],
  ]) {
    let calls = 0;
    const run = startAppleTests("Mac", appleDestination("Mac"), "scratch", () => {
      calls++;
      const build = new EventEmitter();
      queueMicrotask(() => build.emit(...event));
      return build;
    });
    await assert.rejects(run, /build failed|missing compiler/);
    assert.equal(calls, 1);
  }
});

test("A missing startup response stays fatal and identifies the failed stage", async () => {
  const wire = channel();
  await assert.rejects(wire.read(10, "XCTest startup"), /acknowledgement for XCTest startup/);
  assert.throws(() => wire.reply("stop"), /XCTest startup/);
});

test("a simulator boot failure prevents the XCTest launch", async () => {
  let launches = 0;
  const build = new EventEmitter();
  const run = startAppleTests(
    "iPad",
    appleDestination("iPad", id),
    "scratch",
    () => {
      launches++;
      return build;
    },
    () => {
      throw Error("boot failed");
    },
    () => ["AppleInput.xctestrun"],
  );
  build.emit("close", 0, null);
  await assert.rejects(run, /boot failed/);
  assert.equal(launches, 1);
});

test("Safari waits for foreground only on navigation and never accepts a background gesture", async () => {
  const { requireActivePreview } = await import("../../scripts/public-qa/apple-magnify.mjs");
  const url = "http://127.0.0.1:4189/terms";
  let attempts = 0;
  const wait = async () => {};
  await requireActivePreview(
    async (fn, expected) => {
      assert.equal(expected, url);
      return ++attempts === 3;
    },
    url,
    wait,
  );
  assert.equal(attempts, 3);
  await assert.rejects(
    requireActivePreview(async () => false, url, wait),
    /active Safari tab/,
  );
  await assert.rejects(
    requireActivePreview(
      async () => false,
      undefined,
      () => assert.fail("gesture waited"),
    ),
    /active Safari tab/,
  );
  await assert.rejects(
    requireActivePreview(
      async () => {
        throw Error("wrong tab");
      },
      url,
      () => assert.fail("retried wrong tab"),
    ),
    /wrong tab/,
  );
});

test("XCTest heartbeat keeps a pending request open without sending a command or an acknowledgement", async () => {
  const { createServer } = await import("node:http");
  const { once } = await import("node:events");
  const wire = channel({ heartbeatMs: 10 });
  const server = createServer((req, res) => wire.post(req, res).catch(wire.fail));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const pending = fetch("http://127.0.0.1:" + server.address().port + wire.path, {
      method: "POST",
      body: "ready",
    });
    assert.equal((await wire.read(2000)).toString(), "ready");
    const res = await pending;
    const reader = res.body.getReader();
    const first = await reader.read();
    assert.match(Buffer.from(first.value).toString(), /^ +$/);
    wire.reply(JSON.stringify({ operation: "image" }));
    const chunks = [first.value];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()), { operation: "image" });
    await assert.rejects(wire.read(20, "image"), /acknowledgement for image/);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test("only simulator startup gets the cold launch budget", () => {
  assert.equal(startupDeadlineMs("Mac"), 300000);
  for (const target of ["iPhone", "iPad"]) assert.equal(startupDeadlineMs(target), 1200000);
  assert.throws(() => startupDeadlineMs("unknown"));
});

test("missing or ambiguous simulator products cannot launch a partial suite", async () => {
  for (const files of [[], ["a.xctestrun", "b.xctestrun"]]) {
    const build = new EventEmitter();
    let launches = 0;
    const run = startAppleTests(
      "iPhone",
      appleDestination("iPhone", id),
      "scratch",
      () => {
        launches++;
        return build;
      },
      () => assert.fail("booted before validating products"),
      () => files,
    );
    build.emit("close", 0, null);
    await assert.rejects(run, /Expected one AppleInput XCTest manifest/);
    assert.equal(launches, 1);
  }
});
