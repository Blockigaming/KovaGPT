import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { androidDriver } from "../../scripts/public-qa/native-browser.mjs";

async function setup() {
  const sessions = [];
  const events = [];
  const page = new EventEmitter();
  const context = {
    async route() {},
    pages: () => [page],
    async newCDPSession(target) {
      assert.equal(target, page);
      const channel = {
        async send(command, input) {
          assert.equal(command, "Input.dispatchTouchEvent");
          assert.equal(channel.detached, undefined);
          events.push(input);
        },
        async detach() {
          channel.detached = true;
        },
      };
      sessions.push(channel);
      return channel;
    },
    async close() {
      page.emit("close");
    },
  };
  page.context = () => context;
  page.bringToFront = async () => {};
  const driver = await androidDriver(
    { setDefaultTimeout() {}, launchBrowser: async () => context, async close() {} },
    { browser: "Chrome" },
  );
  return { page, driver, sessions, events };
}

test("Android taps reuse their page channel across independent native pinch sessions", async () => {
  const { driver, sessions, events } = await setup();
  await driver.touchPoint({ x: 12, y: 35 });
  const pinch = await driver.touchSession();
  await pinch.detach();
  await driver.touchPoint({ x: 9, y: 21 });
  assert.equal(sessions.length, 2);
  assert.equal(sessions[1], pinch);
  assert.deepEqual(events, [
    { type: "touchStart", touchPoints: [{ x: 12, y: 35 }] },
    { type: "touchEnd", touchPoints: [] },
    { type: "touchStart", touchPoints: [{ x: 9, y: 21 }] },
    { type: "touchEnd", touchPoints: [] },
  ]);
  assert.equal(driver.fatalSession, undefined);
  await driver.close();
  assert.equal(driver.fatalSession, undefined);
});

test("Android Chrome preserves the first fatal session result when closing after a crash", async () => {
  for (const event of ["close", "crash"]) {
    const { driver, page } = await setup();
    page.emit(event);
    await driver.close();
    assert.equal(driver.fatalSession.message, "Android Chrome page " + event);
  }
});
