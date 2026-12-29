import assert from "node:assert/strict";
import test from "node:test";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

function statusHandler({ authenticated = true, health, writeAllowed }) {
  const owner = "fixture-owner";
  const account = "fixture-account";
  const calls = [];
  const { Route } = loadUiModule(
    "src/routes/api/google/status.ts",
    {
      "@tanstack/react-router": {
        createFileRoute: () => (options) => options,
      },
      "@/lib/api-auth.server": {
        requireUser: async () =>
          authenticated
            ? { userId: owner, supabaseAdmin: {} }
            : new Response(null, { status: 401 }),
      },
      "@/lib/google-oauth.server": {
        getGoogleAccountsHealth: async (userId) => {
          assert.equal(userId, owner);
          return health;
        },
      },
      "@/lib/google-rate-limit.server": {
        enforceGoogleRateLimit: async () => null,
      },
      "@/lib/connectors.server": { safeConnectorError: () => "fixture-error" },
      "@/lib/lockdown-policy.mjs": {
        enforceLockdownCapability: async () => null,
      },
      "@/lib/connector-write-policy.server": {
        connectorWriteAllowed: async (userId, connector, targetId) => {
          assert.equal(userId, owner);
          assert.equal(targetId, account);
          calls.push(connector);
          return writeAllowed(connector);
        },
      },
    },
    { Response },
  );
  return {
    calls,
    request: () =>
      Route.server.handlers.GET({
        request: new Request("https://kovagpt.com/api/google/status"),
      }),
  };
}

test("Google read status survives a failed write-policy lookup without granting write access", async () => {
  const health = {
    connected: true,
    selectedConnectionId: "fixture-account",
    accounts: [{ id: "fixture-account" }],
    has: { calendar: true, gmail: true },
  };
  const { request, calls } = statusHandler({
    health,
    writeAllowed: (connector) => {
      if (connector === "gmail") throw new Error("write policy unavailable");
      return true;
    },
  });
  const response = await request();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), {
    ...health,
    writeAccess: { gmail: false, calendar: true, drive: false },
  });
  assert.deepEqual(calls.sort(), ["gmail", "google-calendar"]);
});

test("both failed write-policy lookups preserve read health and deny both writes", async () => {
  const health = { connected: true, selectedConnectionId: "fixture-account" };
  const { request } = statusHandler({
    health,
    writeAllowed: () => {
      throw new Error("unavailable");
    },
  });
  const response = await request();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ...health,
    writeAccess: { gmail: false, calendar: false, drive: false },
  });
});

test("disconnected and unauthenticated requests cannot acquire write permissions", async () => {
  const disconnected = statusHandler({
    health: { connected: false, selectedConnectionId: null },
    writeAllowed: () => {
      throw new Error("must not run");
    },
  });
  assert.deepEqual((await (await disconnected.request()).json()).writeAccess, {
    gmail: false,
    calendar: false,
    drive: false,
  });
  assert.deepEqual(disconnected.calls, []);
  const anonymous = statusHandler({ authenticated: false });
  assert.equal((await anonymous.request()).status, 401);
  assert.deepEqual(anonymous.calls, []);
});

test("Drive and Docs write status requires both provider capability and successful account-specific policy", async () => {
  for (const driveWrite of [false, true]) {
    for (const policy of ["allow", "deny", "unavailable"]) {
      const health = {
        connected: true,
        selectedConnectionId: "fixture-account",
        has: { drive: true, driveWrite },
      };
      const { calls, request } = statusHandler({
        health,
        writeAllowed: (connector) => {
          if (connector !== "google-drive") return false;
          if (policy === "unavailable") throw new Error("lookup failed");
          return policy === "allow";
        },
      });
      const result = await (await request()).json();
      assert.equal(result.has.drive, true);
      assert.equal(result.writeAccess.drive, driveWrite && policy === "allow");
      assert.equal(calls.includes("google-drive"), driveWrite);
    }
  }
});
