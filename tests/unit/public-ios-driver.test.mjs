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

test("Safari keeps the finger session until the delayed trusted click arrives", async () => {
  const point = { x: 77, y: 32, reachable: true, hit: "span" };
  const events = ["pointerdown", "click"].map((type) => ({
    type,
    pointer: "touch",
    trusted: true,
    onTarget: true,
  }));
  const responses = [null, point, point, null, events.slice(0, 1), events];
  const { driver, commands } = await fixture("iPad", (cmd) => {
    if (cmd === "POST /execute/sync") return Response.json({ value: responses.shift() });
  });
  const receipt = await driver.clickLink("a");
  assert.deepEqual(receipt.events, events);
  const presses = commands.filter(([cmd]) => cmd === "POST /actions");
  assert.equal(presses.length, 1);
  assert.deepEqual(presses[0][1].actions, [
    {
      type: "pointer",
      id: "finger",
      parameters: { pointerType: "touch" },
      actions: [
        { type: "pointerMove", duration: 0, origin: "viewport", x: point.x, y: point.y },
        { type: "pointerDown", button: 0 },
        { type: "pause", duration: 90 },
        { type: "pointerUp", button: 0 },
        { type: "pause", duration: 350 },
      ],
    },
  ]);
  assert.deepEqual(
    commands.slice(-3).map(([cmd]) => cmd),
    ["POST /execute/sync", "POST /execute/sync", "DELETE /actions"],
  );
  assert.equal(commands.filter(([cmd]) => cmd === "DELETE /actions").length, 1);
  assert.equal(responses.length, 0);
});
