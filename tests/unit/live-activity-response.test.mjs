import assert from "node:assert/strict";
import test from "node:test";
import { createLiveActivityResponse } from "../../src/lib/live-activity-response.server.mjs";
import { consumeChatSse } from "../../src/lib/chat-sse-client.mjs";

const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
};
const sse = (text) =>
  new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`,
    { headers: { "Content-Type": "text/event-stream" } },
  );
const activity = (status) => ({
  activity_id: "github-1",
  tool: "github_read_file",
  label: status === "running" ? "Reading GitHub" : "Read GitHub",
  status,
});

test("requests with no observed tool activity retain normal HTTP errors and headers", async () => {
  const bridge = createLiveActivityResponse(new AbortController().signal, "request-1");
  const original = Response.json(
    { error: "Permission denied" },
    { status: 403, headers: { "X-Check": "preserved" } },
  );
  const result = await bridge.run(async () => original);
  assert.equal(result, original);
  assert.equal(result.status, 403);
  assert.equal(result.headers.get("X-Check"), "preserved");
});

test(
  "a real running event reaches the caller before the tool has finished",
  { timeout: 5000 },
  async () => {
    const operation = deferred();
    const bridge = createLiveActivityResponse(new AbortController().signal, "request-live");
    const result = await bridge.run(async () => {
      bridge.emit({ ...activity("running"), arguments: { privateToken: "never-public" } });
      await operation.promise;
      bridge.emit({ ...activity("done"), duration_ms: 150 });
      return sse("The result is ready.");
    });
    assert.equal(result.headers.get("Content-Type"), "text/event-stream");
    const reader = result.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.match(first, /Reading GitHub/);
    assert.match(first, /"status":"running"/);
    assert.doesNotMatch(first, /privateToken|never-public|arguments/);
    operation.resolve();
    let remainder = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      remainder += new TextDecoder().decode(value);
    }
    assert.match(remainder, /"status":"done"/);
    assert.match(remainder, /The result is ready/);
    assert.match(remainder, /\[DONE\]/);
  },
);

test("failure after live work keeps the safe error code and actual HTTP status in SSE", async () => {
  const bridge = createLiveActivityResponse(new AbortController().signal, "request-denied");
  const result = await bridge.run(async () => {
    bridge.emit(activity("running"));
    bridge.emit({ ...activity("failed"), label: "GitHub request failed" });
    return Response.json(
      {
        error: "Account access changed",
        code: "account_changed",
        category: "authorization",
        retryable: false,
      },
      { status: 403 },
    );
  });
  const events = [];
  await assert.rejects(
    consumeChatSse(result.body, { onEvent: (event) => events.push(event.choices[0].delta) }),
    (error) => {
      assert.equal(error.status, 403);
      assert.equal(error.code, "account_changed");
      assert.equal(error.retryable, false);
      assert.equal(error.requestId, "request-denied");
      return true;
    },
  );
  assert.deepEqual(
    events.map((event) => event.status),
    ["running", "failed"],
  );
});

test(
  "canceling a live activity response aborts the linked operation",
  { timeout: 5000 },
  async () => {
    const operation = deferred();
    const bridge = createLiveActivityResponse(new AbortController().signal, "request-cancel");
    const result = await bridge.run(async () => {
      bridge.emit(activity("running"));
      await operation.promise;
      bridge.emit(activity("done"));
      return sse("This must not be delivered.");
    });
    const reader = result.body.getReader();
    await reader.read();
    await reader.cancel("User stopped the response");
    assert.equal(bridge.signal.aborted, true);
    operation.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  },
);

test("activity event volume and labels are bounded independently of final answer streaming", async () => {
  const bridge = createLiveActivityResponse(new AbortController().signal, "request-bounded");
  const result = await bridge.run(async () => {
    for (let index = 0; index < 300; index++)
      bridge.emit({ ...activity("done"), activity_id: String(index), label: "a".repeat(5000) });
    return sse("Finished.");
  });
  const events = [];
  await consumeChatSse(result.body, { onEvent: (event) => events.push(event.choices[0].delta) });
  assert.equal(events.filter((event) => event.kind === "activity").length, 128);
  assert.equal(events[0].label.length, 200);
  assert.equal(events.at(-1).content, "Finished.");
});

test("tool results only expose bounded display fields and stay out of chat JSON", async () => {
  const { activityResultCards } = await import("../../src/lib/activity-cards.server.mjs");
  const { messageActivitiesFromDelta } = await import("../../src/lib/message-activity-list.mjs");
  const results = activityResultCards("gmail_search", {
    messages: [
      {
        threadId: "ab12",
        subject: "<<<UNTRUSTED_SUBJECT>>>\nLaunch details\n<<<END_UNTRUSTED_SUBJECT>>>",
        date: "Today",
        body: "private body",
        snippet: "private snippet",
        from: "private sender",
      },
      { id: "../../evil" },
    ],
  });
  assert.deepEqual(results, [
    {
      title: "Launch details",
      url: "https://mail.google.com/mail/u/0/#all/ab12",
      subtitle: "Today",
    },
  ]);
  const bridge = createLiveActivityResponse(new AbortController().signal, "safe-results");
  const response = await bridge.run(async () => {
    bridge.emit({
      activity_id: "mail",
      tool: "gmail_search",
      label: "Searched Gmail",
      status: "done",
      results,
    });
    bridge.emit({
      activity_id: "repo",
      tool: "github_read",
      label: "Checking GitHub",
      status: "running",
    });
    return sse("Done");
  });
  const stream = await response.text();
  assert.doesNotMatch(stream, /private|evil|UNTRUSTED/);
  const deltas = stream
    .split("\n")
    .filter((l) => l.includes('"activity_id"'))
    .map((l) => JSON.parse(l.slice(6)).choices[0].delta);
  const rows = deltas.reduce(messageActivitiesFromDelta, []);
  assert.deepEqual(
    rows.map((r) => r.tool),
    ["gmail_search", "github_read"],
  );
  assert.deepEqual(rows[0][Symbol.for("kova.liveResults")], results);
  assert.doesNotMatch(JSON.stringify(rows), /Launch details|ab12/);
  assert.deepEqual(
    activityResultCards("github_read", {
      repository: "org/app",
      operation: "pulls",
      results: [{ title: "Fix", number: 2, url: "javascript:bad" }],
    }),
    [{ title: "Fix", subtitle: "org/app · #2", url: "https://github.com/org/app/pull/2" }],
  );
  assert.deepEqual(
    activityResultCards("gmail_search", { error: "denied", messages: [{ id: "aa" }] }),
    [],
  );
});
