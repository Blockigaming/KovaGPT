import assert from "node:assert/strict";
import test from "node:test";
import {
  canReadConnection,
  hasConnectionScopes,
} from "../../src/integrations/connection-flows.mjs";
import {
  connectionReadRequest,
  readConnection,
} from "../../src/integrations/connection-read.server.mjs";

const token = "fixture-token";
const account = { provider_id: "microsoft", status: "connected", token_expires_at: null };

test("Graph resource scope formats preserve the exact independent service grants", () => {
  const grants = {
    outlook: "Mail.Read",
    "outlook-calendar": "Calendars.Read",
    onedrive: "Files.Read",
    "ms-teams": "Team.ReadBasic.All",
    "ms-teams-messages": "Chat.Read",
    sharepoint: "Sites.Read.All",
  };
  for (const [service, scope] of Object.entries(grants)) {
    for (const prefix of [
      "",
      "https://graph.microsoft.com/",
      "https%3A%2F%2Fgraph.microsoft.com%2F",
    ]) {
      const granted_scopes = [prefix + scope.toLowerCase()];
      for (const id of Object.keys(grants))
        assert.equal(canReadConnection({ ...account, granted_scopes }, id), id === service);
      for (const write of [
        "Mail.Send",
        "ChatMessage.Send",
        "Calendars.ReadWrite",
        "Files.ReadWrite",
        "Sites.ReadWrite.All",
      ])
        assert.equal(hasConnectionScopes(granted_scopes, [write]), false);
    }
  }
  for (const scope of [
    "http://graph.microsoft.com/mail.read",
    "https://graph.microsoft.com.example.test/mail.read",
    "https%3A%2F%2Fother.example%2Fmail.read",
    "https://graph.microsoft.com/Mail.Read.Shared",
    "mail.read%20mail.send",
    "mail.read.extra",
    "https://graph.microsoft.com/read",
  ]) {
    assert.equal(hasConnectionScopes([scope], ["Mail.Read"]), false);
    assert.equal(hasConnectionScopes([scope], ["read"]), false);
  }
  assert.equal(hasConnectionScopes(["WRITE"], ["issues:create"]), false);
  assert.equal(
    hasConnectionScopes(["https://graph.microsoft.com/write"], ["issues:create"]),
    false,
  );
});

test("Outlook agendas resolve both offsets independently and omit cancelled events and private fields", async () => {
  const result = await readConnection(
    "outlook-calendar",
    "range:2026-11-01T00:00:00-04:00/2026-11-02T00:00:00-05:00",
    token,
    async (target, init) => {
      const url = new URL(target);
      assert.equal(
        url.origin + url.pathname,
        "https://graph.microsoft.com/v1.0/me/calendar/calendarView",
      );
      assert.equal(url.searchParams.get("startDateTime"), "2026-11-01T04:00:00.000Z");
      assert.equal(url.searchParams.get("endDateTime"), "2026-11-02T05:00:00.000Z");
      assert.equal(url.searchParams.get("$select"), "id,subject,start,end,webLink,isCancelled");
      assert.equal(url.searchParams.get("$orderby"), "start/dateTime asc");
      assert.equal(url.searchParams.get("$top"), "10");
      assert.equal(url.searchParams.has("$filter"), false);
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.Prefer, 'outlook.timezone="UTC"');
      return Response.json({
        value: [
          { id: "cancelled", subject: "Private cancelled event", isCancelled: true },
          {
            id: "occurrence",
            subject: "Operations",
            start: { dateTime: "2026-11-01T17:00:00", timeZone: "UTC" },
            end: { dateTime: "2026-11-01T18:00:00", timeZone: "UTC" },
            bodyPreview: "Private preview",
            attendees: ["Private attendee"],
          },
        ],
      });
    },
  );
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].title, "Operations");
  assert.match(result.results[0].snippet, /17:00:00.*18:00:00/u);
  assert.doesNotMatch(JSON.stringify(result), /Private|fixture-token/);
  const before = Date.now();
  const upcoming = new URL(connectionReadRequest("outlook-calendar", "upcoming", token).url);
  const start = Date.parse(upcoming.searchParams.get("startDateTime"));
  assert.ok(start >= before && start <= Date.now());
  assert.equal(Date.parse(upcoming.searchParams.get("endDateTime")) - start, 7 * 86_400_000);
});

test("Outlook refuses invalid or oversized time windows before any request", async () => {
  const end = "2026-03-02T00:00:00Z";
  let calls = 0;
  for (const range of [
    "invalid",
    "2026-02-30T00:00Z",
    "2026-03-01T00:00",
    "2026-03-01T00:00+15:00",
    "2026-01-01T00:00Z",
    "2026-03-03T00:00Z",
    end,
    "2026-03-01T00:00Z/extra",
  ])
    await assert.rejects(
      readConnection("outlook-calendar", "range:" + range + "/" + end, token, async () => {
        calls++;
        return Response.json({ value: [] });
      }),
      /invalid_connection_query/,
    );
  assert.equal(calls, 0);
});

test("Outlook inbox modes request just the inbox while keywords remain searchable across mail", async () => {
  for (const mode of ["inbox:recent", "inbox:unread"]) {
    const result = await readConnection("outlook", mode, token, async (target) => {
      const url = new URL(target);
      assert.equal(url.pathname, "/v1.0/me/mailFolders/inbox/messages");
      assert.equal(url.searchParams.has("$search"), false);
      assert.equal(url.searchParams.get("$top"), "10");
      assert.equal(
        url.searchParams.get("$filter"),
        mode === "inbox:unread" ? "isRead eq false" : null,
      );
      assert.equal(
        url.searchParams.get("$orderby"),
        mode === "inbox:recent" ? "receivedDateTime desc" : null,
      );
      return Response.json({
        value: [
          {
            subject: "Travel",
            from: { emailAddress: { name: "Casey", address: "private@example.test" } },
            receivedDateTime: "2026-02-01T12:00:00Z",
            bodyPreview: "Trip",
            body: "private message",
          },
        ],
      });
    });
    assert.equal(result.results[0].snippet, "Casey · 2026-02-01T12:00:00Z · Trip");
    assert.doesNotMatch(JSON.stringify(result), /private|fixture-token/u);
  }
  const url = new URL(connectionReadRequest("outlook", "inbox:recent meeting", token).url);
  assert.equal(url.pathname, "/v1.0/me/messages");
  assert.equal(url.searchParams.get("$search"), '"inbox:recent meeting"');
});

test("OneDrive returns bounded modification metadata and Teams lists joined teams without a keyword", async () => {
  const folder = await readConnection("onedrive", "root:recent", token, async (target) => {
    const url = new URL(target);
    assert.equal(url.pathname, "/v1.0/me/drive/root/children");
    assert.equal(url.searchParams.get("$orderby"), "lastModifiedDateTime desc");
    assert.equal(url.searchParams.get("$top"), "10");
    return Response.json({
      value: [
        {
          name: "Budget",
          lastModifiedDateTime: "2026-01-01T00:00Z",
          description: "Versions",
          content: "private",
        },
      ],
    });
  });
  assert.equal(folder.results[0].snippet, "2026-01-01T00:00Z · Versions");
  assert.doesNotMatch(JSON.stringify(folder), /private/u);
  const teams = await readConnection("ms-teams", "teams:joined", token, async (target) => {
    assert.equal(target, "https://graph.microsoft.com/v1.0/me/joinedTeams");
    return Response.json({
      value: Array.from({ length: 12 }, (_, i) => ({ displayName: "Group " + i })),
    });
  });
  assert.equal(teams.results.length, 10);
  assert.equal(teams.results[0].title, "Group 0");
  const chat = connectionReadRequest("ms-teams-messages", "review", token);
  assert.equal(chat.init.headers.Prefer, "include-unknown-enum-members");
  assert.deepEqual(JSON.parse(chat.init.body).requests[0].entityTypes, ["chatMessage"]);
});

test("rejected agenda and sorted folder requests never fall back to broader searches", async () => {
  for (const [id, query] of [
    ["outlook-calendar", "upcoming"],
    ["onedrive", "root:recent"],
  ]) {
    let calls = 0;
    await assert.rejects(
      readConnection(id, query, token, async () => {
        calls++;
        return new Response(null, { status: 400 });
      }),
      /connection_read_failed/,
    );
    assert.equal(calls, 1);
  }
});
