import assert from "node:assert/strict";
import test from "node:test";
import { checkApplicationHealth } from "../../src/lib/public-status.mjs";

const signal = () => new AbortController().signal;

test("service status verifies the actual health response without caching", async () => {
  const result = await checkApplicationHealth(async (path, options) => {
    assert.equal(path, "/api/health");
    assert.equal(options.cache, "no-store");
    return Response.json({
      ok: true,
      status: "ok",
      app: "KovaGPT",
      service: "kovagpt-web",
    });
  }, signal());
  assert.equal(result.state, "responding");
  assert.ok(Number.isFinite(Date.parse(result.checkedAt)));
});

test("service status never reports success for an error or unrelated payload", async () => {
  for (const response of [
    new Response("Unavailable", { status: 503 }),
    new Response("<html>Not a health response</html>"),
    Response.json({ ok: true }),
    Response.json({ ok: false, status: "ok", app: "KovaGPT", service: "kovagpt-web" }),
  ]) {
    assert.equal(
      (await checkApplicationHealth(async () => response, signal())).state,
      "unverified",
    );
  }
});

test("service status handles network failure and cancellation", async () => {
  assert.equal(
    (
      await checkApplicationHealth(async () => {
        throw new Error("Network unavailable");
      }, signal())
    ).state,
    "unverified",
  );
  const controller = new AbortController();
  controller.abort();
  const result = await checkApplicationHealth(async (_path, options) => {
    assert.equal(options.signal.aborted, true);
    throw new Error("Aborted");
  }, controller.signal);
  assert.equal(result.state, "unverified");
});
