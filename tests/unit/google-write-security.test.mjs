import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as googlePolicy from "../../src/lib/google-account-policy.mjs";
import * as googleValidation from "../../src/lib/google-write-validation.server.mjs";

import { BoundedJsonError, readBoundedJsonObject } from "../../src/lib/bounded-json.server.mjs";
import {
  encodeMimeTextBody,
  foldEmailAddressHeader,
  GoogleWriteValidationError,
  validateSupportedGoogleWrite,
} from "../../src/lib/google-write-validation.server.mjs";

async function expectBodyError(request, code, status, maxBytes = 64) {
  await assert.rejects(
    readBoundedJsonObject(request, maxBytes),
    (error) => error instanceof BoundedJsonError && error.code === code && error.status === status,
  );
}

test("bounded JSON rejects oversized streamed bodies even when content-length is absent", async () => {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"value":"'));
      controller.enqueue(encoder.encode("x".repeat(100)));
      controller.enqueue(encoder.encode('"}'));
      controller.close();
    },
  });
  const request = new Request("https://kovagpt.com/api/google/gmail", {
    method: "POST",
    body,
    duplex: "half",
  });
  await expectBodyError(request, "request_too_large", 413);
});

test("bounded JSON counts bytes instead of trusting a spoofed short content-length", async () => {
  const request = new Request("https://kovagpt.com/api/google/calendar", {
    method: "POST",
    headers: { "content-length": "2" },
    body: JSON.stringify({ value: "x".repeat(100) }),
  });
  await expectBodyError(request, "request_too_large", 413);
});

test("bounded JSON rejects malformed content-length and invalid JSON deterministically", async () => {
  await expectBodyError(
    new Request("https://kovagpt.com/api/chat/confirm", {
      method: "POST",
      headers: { "content-length": "not-a-number" },
      body: "{}",
    }),
    "invalid_content_length",
    400,
  );
  await expectBodyError(
    new Request("https://kovagpt.com/api/chat/confirm", {
      method: "POST",
      body: "{",
    }),
    "invalid_json",
    400,
  );
});

test("bounded JSON rejects invalid UTF-8 and non-object payloads", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from([0xc3, 0x28]));
      controller.close();
    },
  });
  await expectBodyError(
    new Request("https://kovagpt.com/api/chat/confirm", {
      method: "POST",
      body,
      duplex: "half",
    }),
    "invalid_utf8",
    400,
  );
  await expectBodyError(
    new Request("https://kovagpt.com/api/chat/confirm", {
      method: "POST",
      body: "[]",
    }),
    "invalid_json",
    400,
  );
});

test("draft validation blocks CRLF injection in every MIME header", () => {
  const base = {
    to: "owner@example.com",
    subject: "Status",
    body: "Safe body",
  };
  for (const [field, value] of [
    ["to", "owner@example.com\r\nBcc: attacker@example.com"],
    ["cc", "copy@example.com\nBcc: attacker@example.com"],
    ["bcc", "hidden@example.com\rX-Test: injected"],
    ["subject", "Status\r\nBcc: attacker@example.com"],
  ]) {
    assert.throws(
      () =>
        validateSupportedGoogleWrite("gmail_create_draft", {
          ...base,
          [field]: value,
        }),
      GoogleWriteValidationError,
      field,
    );
  }
});

test("draft validation normalizes and validates to, cc, and bcc together", () => {
  const result = validateSupportedGoogleWrite("gmail_create_draft", {
    to: "first@example.com, second@example.org",
    cc: "copy@example.net",
    bcc: "hidden@example.co.uk",
    subject: "  Status update  ",
    body: "Safe body",
    unexpected: "not persisted",
  });
  assert.deepEqual(result, {
    to: "first@example.com, second@example.org",
    cc: "copy@example.net",
    bcc: "hidden@example.co.uk",
    subject: "Status update",
    body: "Safe body",
  });

  for (const field of ["to", "cc", "bcc"]) {
    assert.throws(
      () =>
        validateSupportedGoogleWrite("gmail_create_draft", {
          to: "owner@example.com",
          subject: "Status",
          body: "Safe body",
          [field]: "not-an-email",
        }),
      GoogleWriteValidationError,
      field,
    );
  }
});

test("draft validation caps total recipients and relevant field lengths", () => {
  const recipients = Array.from({ length: 25 }, (_, index) => `person${index}@example.com`);
  assert.throws(
    () =>
      validateSupportedGoogleWrite("gmail_create_draft", {
        to: recipients.join(","),
        cc: "extra@example.com",
        subject: "Status",
        body: "Safe body",
      }),
    /25 total recipients/,
  );
  assert.throws(
    () =>
      validateSupportedGoogleWrite("gmail_create_draft", {
        to: "owner@example.com",
        subject: "x".repeat(301),
        body: "Safe body",
      }),
    GoogleWriteValidationError,
  );
});

test("confirmed send validation uses the same strict MIME envelope as drafts", () => {
  const result = validateSupportedGoogleWrite("gmail_send", {
    to: "recipient@example.com",
    cc: "copy@example.net",
    subject: "  Release update  ",
    body: "The release is ready.",
    ignored: "never persisted",
  });
  assert.deepEqual(result, {
    to: "recipient@example.com",
    cc: "copy@example.net",
    subject: "Release update",
    body: "The release is ready.",
  });
  assert.throws(
    () =>
      validateSupportedGoogleWrite("gmail_send", {
        to: "recipient@example.com\r\nBcc: attacker@example.com",
        subject: "Release update",
        body: "Unsafe",
      }),
    GoogleWriteValidationError,
  );
});

test("recipient headers fold at address boundaries below the MIME hard limit", () => {
  const recipients = Array.from(
    { length: 20 },
    (_, index) => `person-${String(index + 1).padStart(2, "0")}@example.com`,
  ).join(", ");
  const folded = foldEmailAddressHeader("To", recipients);
  const lines = folded.split("\r\n");
  assert.ok(lines.length > 1);
  assert.ok(lines.every((line) => line.length <= 78));
  assert.ok(lines.slice(1).every((line) => line.startsWith(" ")));
  assert.equal(folded.replace(/\r\n /g, " "), `To: ${recipients}`);
  assert.throws(
    () => foldEmailAddressHeader("To", "recipient@example.com\r\nBcc: attacker@example.com"),
    GoogleWriteValidationError,
  );
});

test("MIME text bodies use transport-safe base64 lines without data loss", () => {
  const body = `Release notes: ${"🚀 alpha beta ".repeat(500)}`;
  const encoded = encodeMimeTextBody(body);
  assert.ok(encoded.split("\r\n").every((line) => line.length <= 76));
  assert.equal(Buffer.from(encoded.replace(/\r\n/g, ""), "base64").toString("utf8"), body);
});

test("calendar validation is strict, bounded, and removes unexpected fields", () => {
  const result = validateSupportedGoogleWrite("calendar_create_event", {
    summary: "  Review  ",
    start: "2026-08-02T10:00:00Z",
    end: "2026-08-02T10:30:00Z",
    attendees: ["person@example.com"],
    timezone: "UTC",
    unexpected: "not persisted",
  });
  assert.deepEqual(result, {
    summary: "Review",
    start: "2026-08-02T10:00:00.000Z",
    end: "2026-08-02T10:30:00.000Z",
    attendees: ["person@example.com"],
    timezone: "UTC",
  });
  assert.throws(
    () =>
      validateSupportedGoogleWrite("calendar_create_event", {
        summary: "Review",
        start: "2026-08-02T10:00:00Z",
        attendees: ["person@example.com\r\nBcc: attacker@example.com"],
      }),
    GoogleWriteValidationError,
  );
  assert.throws(() => validateSupportedGoogleWrite("gmail_reply", {}), /not supported/);
});

test("calendar validation requires real RFC 3339 instants with explicit timezones", () => {
  for (const start of [
    "2026-08-02",
    "2026-08-02T10:00:00",
    "2026-02-30T10:00:00Z",
    "2026-08-02T10:00:00+15:00",
    "2026-08-02T24:00:00Z",
  ]) {
    assert.throws(
      () =>
        validateSupportedGoogleWrite("calendar_create_event", {
          summary: "Review",
          start,
        }),
      GoogleWriteValidationError,
      start,
    );
  }
  assert.equal(
    validateSupportedGoogleWrite("calendar_create_event", {
      summary: "Review",
      start: "2026-08-02T10:00:00-07:00",
    }).start,
    "2026-08-02T17:00:00.000Z",
  );
});

test("calendar rename accepts a single event and ignores untrusted version and patch fields", () => {
  assert.deepEqual(
    validateSupportedGoogleWrite("calendar_rename_event", {
      event_id: "recurring_20261202T190000Z",
      summary: "  Updated title  ",
      etag: '"untrusted"',
      attendees: ["unexpected@example.com"],
    }),
    { event_id: "recurring_20261202T190000Z", summary: "Updated title" },
  );
  assert.throws(
    () =>
      validateSupportedGoogleWrite("calendar_rename_event", {
        event_id: "../another",
        summary: "Title",
      }),
    /Event ID is invalid/,
  );
});

test("Google writes enforce scopes and only mutate on owner confirmation", async () => {
  const owner = "owner";
  const connection = {
    id: "google-account",
    grant_id: "grant",
    google_sub: "subject",
    email: "owner@example.com",
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
  };
  let row;
  let status = 200;
  let writeAllowed = true;
  const event = {
    id: "event123",
    summary: "Original",
    etag: '"provider-version"',
    organizer: { self: true },
    start: { dateTime: "2026-12-04T10:00:00-05:00" },
    end: { dateTime: "2026-12-04T10:30:00-05:00" },
    attendees: [],
  };
  const requests = [];
  const db = {
    from(table) {
      assert.equal(table, "pending_tool_actions");
      const filters = [];
      let update;
      const query = {
        select: () => query,
        eq(key, value) {
          filters.push([key, value]);
          return query;
        },
        insert(values) {
          row = {
            ...values,
            id: "pending-action",
            status: "pending",
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          };
          return query;
        },
        single: async () => ({ data: { id: row.id } }),
        update(values) {
          update = values;
          return query;
        },
        async maybeSingle() {
          if (!row || !filters.every(([key, value]) => row[key] === value)) return { data: null };
          if (update) Object.assign(row, update);
          return { data: { ...row } };
        },
      };
      return query;
    },
  };
  const modules = {
    "@supabase/supabase-js": { createClient: () => db },
    "@/lib/google-oauth.server": {
      getGoogleConnection: async () => connection,
      getValidGoogleAccessToken: async (userId, binding) => {
        assert.equal(userId, owner);
        assert.deepEqual(binding, {
          connectionId: connection.id,
          grantId: connection.grant_id,
          expectedGoogleSub: connection.google_sub,
          capability: connection.scopes[0].endsWith("gmail.modify")
            ? "gmail.modify"
            : "calendar.write",
        });
        return "fixture-token";
      },
      logAudit: async () => {},
    },
    "@/lib/google-write-validation.server.mjs": googleValidation,
    "@/lib/google-account-policy.mjs": googlePolicy,
    "@/lib/connectors.server": {},
    "@/lib/lockdown-policy.mjs": { assertLockdownAllows: async () => {} },
    "@/lib/billing-entitlement.server": { resolveEffectiveBillingTier: async () => "plus" },
    "@/lib/connector-write-policy.server": {
      connectorWriteAllowed: async (userId, connector, accountId) => {
        assert.deepEqual([userId, accountId], [owner, connection.id]);
        assert.equal(
          connector,
          connection.scopes[0].endsWith("gmail.modify") ? "gmail" : "google-calendar",
        );
        return writeAllowed;
      },
    },
  };
  const exports = {};
  const source = readFileSync(
    new URL("../../src/lib/google-tools.server.ts", import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", "fetch", "console", compiled)(
    exports,
    (path) => modules[path],
    async (url, init) => {
      if (url.startsWith("https://gmail.googleapis.com/")) {
        requests.push(init);
        const base = "https://gmail.googleapis.com/gmail/v1/users/me/messages/mail123";
        if (init.method === "POST") {
          assert.equal(url, base + "/modify");
          return Response.json({ id: "mail123" });
        }
        assert.equal(url, base + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From");
        return Response.json({
          id: "mail123",
          payload: {
            headers: [
              { name: "Subject", value: "Test message" },
              { name: "From", value: "sender@example.com" },
            ],
          },
        });
      }
      assert.equal(url, "https://www.googleapis.com/calendar/v3/calendars/primary/events/event123");
      requests.push(init);
      if (init.method === "PATCH") return new Response(null, { status });
      return Response.json(event);
    },
    { ...console, error: () => {} },
  );

  const stage = () =>
    exports.stagePendingAction(owner, "calendar_rename_event", {
      event_id: "event123",
      summary: "New title",
      etag: '"model-version"',
    });
  const [writeScope] = connection.scopes;
  connection.scopes = ["https://www.googleapis.com/auth/calendar.events.readonly"];
  await assert.rejects(stage(), /Reconnect Google/);
  assert.equal(requests.length, 0);
  connection.scopes = [writeScope];
  writeAllowed = false;
  await assert.rejects(stage(), /Enable write access/);
  assert.equal(requests.length, 0);
  assert.equal(row, undefined);
  writeAllowed = true;

  const action = await stage();
  assert.match(action.summary, /Original.*New title/);
  assert.equal(requests.length, 1);
  assert.equal((await exports.executePendingAction("another-user", action.id)).ok, false);
  assert.equal(requests.length, 1);

  assert.equal((await exports.executePendingAction(owner, action.id)).ok, true);
  assert.equal(requests[1].method, "PATCH");
  assert.equal(requests[1].headers["If-Match"], '"provider-version"');
  assert.deepEqual(JSON.parse(requests[1].body), { summary: "New title" });
  assert.equal((await exports.executePendingAction(owner, action.id)).ok, true);
  assert.equal(requests.length, 2);

  const stale = await stage();
  status = 412;
  const result = await exports.executePendingAction(owner, stale.id);
  assert.equal(result.ok, false);
  assert.match(result.error, /changed after review/);
  assert.equal(row.status, "failed");

  status = 200;
  const start = "2026-12-04T11:00:00-05:00";
  const end = "2026-12-04T11:30:00-05:00";
  const stageTime = () =>
    exports.stagePendingAction(owner, "calendar_reschedule_event", {
      event_id: event.id,
      start,
      end,
    });
  assert.throws(
    () =>
      validateSupportedGoogleWrite("calendar_reschedule_event", {
        event_id: event.id,
        start: end,
        end: start,
      }),
    /start and end times are invalid/,
  );
  event.attendees = [{ email: "guest@example.com" }];
  await assert.rejects(stageTime(), /without guests/);
  assert.equal(row.status, "failed");
  event.attendees = [];
  const reschedule = await stageTime();
  assert.match(reschedule.summary, /10:00:00.*10:30:00/);
  assert.equal(reschedule.args_preview.start, "2026-12-04T16:00:00.000Z");
  assert.equal(requests.at(-1).method, undefined);
  assert.equal((await exports.executePendingAction(owner, reschedule.id)).ok, true);
  assert.equal(requests.at(-1).headers["If-Match"], '"provider-version"');
  assert.deepEqual(JSON.parse(requests.at(-1).body), {
    start: { dateTime: "2026-12-04T16:00:00.000Z" },
    end: { dateTime: "2026-12-04T16:30:00.000Z" },
  });

  const stageRead = () =>
    exports.stagePendingAction(owner, "gmail_set_read_status", {
      message_id: "mail123",
      read: false,
    });
  connection.scopes = ["https://www.googleapis.com/auth/gmail.compose"];
  const requestCount = requests.length;
  await assert.rejects(stageRead(), /Reconnect Google/);
  assert.equal(requests.length, requestCount);

  connection.scopes = ["https://www.googleapis.com/auth/gmail.modify"];
  const readChange = await stageRead();
  assert.match(readChange.summary, /Test message.*sender@example.com.*unread/);
  assert.equal(requests.at(-1).method, undefined);
  assert.equal((await exports.executePendingAction(owner, readChange.id)).ok, true);
  assert.deepEqual(JSON.parse(requests.at(-1).body), { addLabelIds: ["UNREAD"] });
});
