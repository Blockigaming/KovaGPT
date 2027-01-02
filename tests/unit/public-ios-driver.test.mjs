import assert from "node:assert/strict";
import test from "node:test";
import { createSafariDriver, safariTarget } from "../../scripts/public-qa/native-browser.mjs";

async function fixture(target, respond) {
  const requested = safariTarget(target, "00000000-0000-0000-0000-000000000001");
  const commands = [];
  const driver = await createSafariDriver(requested, async (url, opts) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "http://127.0.0.1:4445");
    const body = opts.body && JSON.parse(opts.body);
    if (pathname === "/session") {
      assert.deepEqual(body.capabilities.alwaysMatch, requested);
      return Response.json({ value: { sessionId: "test", capabilities: requested } });
    }
    const command = opts.method + " " + pathname.replace(/^\/session\/test/, "");
    commands.push([command, body]);
    return respond?.(command) ?? Response.json({ value: null });
  });
  return { driver, commands };
}

for (const target of ["iPhone", "iPad"]) {
  test(target + " presses the account control once and ends at its measured center", async () => {
    const { driver, commands } = await fixture(target);
    const point = { x: 315, y: 77 };
    await driver.pressPoint(point);
    assert.deepEqual(
      commands.map(([cmd]) => cmd),
      ["POST /actions", "DELETE /actions"],
    );
    const move = { type: "pointerMove", duration: 0, origin: "viewport", ...point };
    assert.deepEqual(commands[0][1].actions, [
      {
        type: "pointer",
        id: "finger",
        parameters: { pointerType: "touch" },
        actions: [
          move,
          { type: "pointerDown", button: 0 },
          { type: "pause", duration: 90 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ]);
    assert.equal(commands[1][1], undefined);
    assert.equal(driver.fatalSession, undefined);
  });
}

test("a stalled Safari action never sends another press, reset, capture or close", async () => {
  const timeout = new DOMException("Timed out", "TimeoutError");
  const { driver, commands } = await fixture("iPad", () => {
    throw timeout;
  });
  await assert.rejects(
    driver.pressPoint({ x: 42, y: 9 }),
    /SafariDriver POST .*actions: Timed out/,
  );
  const failure = driver.fatalSession;
  assert.equal(failure.fatalSession, true);
  assert.equal(failure.cause, timeout);
  await assert.rejects(driver.screenshot(), (e) => e === failure);
  await assert.rejects(driver.go("http://127.0.0.1:4189/"), (e) => e === failure);
  await driver.close();
  assert.deepEqual(
    commands.map(([cmd]) => cmd),
    ["POST /actions"],
  );
  assert.deepEqual(
    commands[0][1].actions.flatMap((finger) => finger.actions.map((step) => step.type)),
    ["pointerMove", "pointerDown", "pause", "pointerUp"],
  );
});

test("an expired WebDriver session cannot be reused or mask its first failure", async () => {
  const { driver, commands } = await fixture("iPhone", () =>
    Response.json({ value: { error: "invalid session id" } }, { status: 404 }),
  );
  await assert.rejects(driver.pressPoint({ x: 42, y: 9 }), /invalid session id/);
  assert.equal(driver.fatalSession.fatalSession, true);
  await driver.close();
  assert.equal(commands.length, 1);
});

test("an ordinary Safari action error remains a test failure and resets input", async () => {
  const { driver, commands } = await fixture("iPhone", (cmd) =>
    cmd === "POST /actions"
      ? Response.json(
          { value: { error: "move target out of bounds", message: "Bad point" } },
          { status: 400 },
        )
      : undefined,
  );
  await assert.rejects(driver.pressPoint({ x: 42, y: 9 }), /Bad point/);
  assert.equal(driver.fatalSession, undefined);
  await driver.close();
  assert.deepEqual(
    commands.map(([cmd]) => cmd),
    ["POST /actions", "DELETE /actions", "DELETE "],
  );
});

test("a stalled touch release never replays the gesture or resets a dead session", async () => {
  const { driver, commands } = await fixture("iPhone", (cmd) => {
    if (cmd === "DELETE /actions") throw new DOMException("Timed out", "TimeoutError");
  });
  await assert.rejects(
    driver.pressPoint({ x: 363, y: 28 }),
    /SafariDriver DELETE .*actions: Timed out/,
  );
  assert.equal(driver.fatalSession.fatalSession, true);
  await driver.close();
  assert.deepEqual(
    commands.map(([cmd]) => cmd),
    ["POST /actions", "DELETE /actions"],
  );
  const steps = commands[0][1].actions.flatMap((finger) => finger.actions);
  assert.equal(steps.filter((step) => step.type === "pointerDown").length, 1);
  assert.equal(steps.filter((step) => step.type === "pointerUp").length, 1);
});

test("Mac Safari verifies native email field activation with both trusted mouse events", async () => {
  const point = { x: 200, y: 481, reachable: true, hit: "input" };
  const events = ["pointerdown", "click"].map((type) => ({
    type,
    pointer: "mouse",
    trusted: true,
    onTarget: true,
  }));
  const responses = [null, point, point, null, events];
  const { driver, commands } = await fixture("Mac", (cmd) => {
    if (cmd === "POST /execute/sync") return Response.json({ value: responses.shift() });
    if (cmd === "POST /element")
      return Response.json({ value: { "element-6066-11e4-a52e-4f735466cecf": "email" } });
  });
  const receipt = await driver.clickField("#support-email");
  assert.deepEqual(receipt.events, events);
  assert.deepEqual(
    commands.filter(([cmd]) => cmd.endsWith("/click")),
    [["POST /element/email/click", {}]],
  );
  assert.equal(responses.length, 0);
});

for (const target of ["iPad", "iPhone"]) {
  test(
    target + " requires a delayed trusted touch and click from a single native element activation",
    async () => {
      const point = { x: 77, y: 32, reachable: true, hit: "span" };
      const events = ["pointerdown", "click"].map((type) => ({
        type,
        pointer: "touch",
        trusted: true,
        onTarget: true,
      }));
      const responses = [null, point, point, null, events.slice(0, 1), events];
      const { driver, commands } = await fixture(target, (cmd) => {
        if (cmd === "POST /execute/sync") return Response.json({ value: responses.shift() });
        if (cmd === "POST /element")
          return Response.json({ value: { "element-6066-11e4-a52e-4f735466cecf": "link" } });
      });
      const receipt = await driver.clickLink("a");
      assert.deepEqual(receipt.events, events);
      assert.deepEqual(receipt.center, point);
      assert.deepEqual(
        commands.map(([command]) => command),
        [
          ...Array(4).fill("POST /execute/sync"),
          "POST /element",
          "POST /element/link/click",
          "POST /execute/sync",
          "POST /execute/sync",
        ],
      );
      assert.deepEqual(commands[4][1], { using: "css selector", value: "a" });
      assert.deepEqual(commands[5][1], {});
      assert.deepEqual(commands[6][1], commands[7][1]);
      assert.match(commands[6][1].script, /__kovaNativeTap/);
      assert.equal(responses.length, 0);
    },
  );
  test(
    target + " rejects mouse-only or intercepted activation without falling back or pressing twice",
    async () => {
      for (const pointer of ["mouse", "touch"]) {
        const point = { x: 77, y: 32, reachable: true, hit: "button" };
        const events = ["pointerdown", "click"].map((type) => ({
          type,
          pointer,
          trusted: true,
          onTarget: pointer === "mouse",
        }));
        const responses = [null, point, point, null, events];
        const { driver, commands } = await fixture(target, (cmd) => {
          if (cmd === "POST /execute/sync") return Response.json({ value: responses.shift() });
          if (cmd === "POST /element")
            return Response.json({ value: { "element-6066-11e4-a52e-4f735466cecf": "button" } });
        });
        await assert.rejects(driver.click("button"), /No trusted tap/);
        assert.deepEqual(
          commands.filter(([cmd]) => cmd !== "POST /execute/sync").map(([cmd]) => cmd),
          ["POST /element", "POST /element/button/click"],
        );
      }
    },
  );
}

test("a stalled simulator element tap is fatal and never gets a second input", async () => {
  const point = { x: 42, y: 9, reachable: true, hit: "button" };
  const responses = [null, point, point, null];
  const { driver, commands } = await fixture("iPhone", (cmd) => {
    if (cmd === "POST /execute/sync") return Response.json({ value: responses.shift() });
    if (cmd === "POST /element")
      return Response.json({ value: { "element-6066-11e4-a52e-4f735466cecf": "target" } });
    if (cmd === "POST /element/target/click") throw new DOMException("Timed out", "TimeoutError");
  });
  await assert.rejects(driver.click("button"), /Timed out/);
  assert.equal(driver.fatalSession.fatalSession, true);
  await assert.rejects(driver.clickLink("button"), (err) => err === driver.fatalSession);
  await driver.close();
  assert.deepEqual(
    commands.slice(4).map(([cmd]) => cmd),
    ["POST /element", "POST /element/target/click"],
  );
});
