import assert from "node:assert/strict";
import test from "node:test";
import { batchSameTurnReads } from "../../src/lib/same-turn-reads.mjs";

test("simultaneous identical reads dispatch one request without sharing owners", async () => {
  const calls = [];
  const read = batchSameTurnReads(async (owner) => {
    calls.push(owner);
    return [owner];
  });
  const first = read("owner-a");
  const second = read("owner-a");
  const other = read("owner-b");
  assert.equal(first, second);
  assert.notEqual(first, other);
  assert.deepEqual(await Promise.all([first, second, other]), [
    ["owner-a"],
    ["owner-a"],
    ["owner-b"],
  ]);
  assert.deepEqual(calls, ["owner-a", "owner-b"]);
});

test("later refreshes do not reuse an in-flight or completed result", async () => {
  const settle = [];
  const read = batchSameTurnReads(() => new Promise((resolve) => settle.push(resolve)));
  const first = read("owner");
  await Promise.resolve();
  const next = read("owner");
  assert.notEqual(first, next);
  await Promise.resolve();
  assert.equal(settle.length, 2);
  settle[1]("new");
  settle[0]("old");
  assert.equal(await next, "new");
  assert.equal(await first, "old");
  const later = read("owner");
  await Promise.resolve();
  assert.equal(settle.length, 3);
  settle[2]("fresh");
  assert.equal(await later, "fresh");
});

test("a shared failure never poisons a later request", async () => {
  let attempts = 0;
  const read = batchSameTurnReads(async () => {
    if (++attempts === 1) throw new Error("temporary failure");
    return "recovered";
  });
  const first = read("owner");
  const second = read("owner");
  assert.equal(first, second);
  await assert.rejects(first, /temporary failure/);
  assert.equal(await read("owner"), "recovered");
  assert.equal(attempts, 2);
});
