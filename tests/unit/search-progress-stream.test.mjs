import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeChatSse } from "../../src/lib/chat-sse-client.mjs";
import { createSearchProgressStream } from "../../src/lib/ai/search-progress-stream.server.ts";

const event = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const fresh = () => createSearchProgressStream(new AbortController().signal, "request-1", event);
const decode = (chunk) => new TextDecoder().decode(chunk);

test("authorized search starts streaming while the search provider is in flight", async () => {
  const progress = fresh();
  const provider = Promise.withResolvers();
  const response = progress.attach(provider.promise);
  progress.start();
  const reader = (await response).body.getReader();
  const running = decode((await reader.read()).value);
  assert.match(running, /Searching the web/);
  assert.match(running, /"status":"running"/);

  progress.complete({ status: "ok", kovaSources: [{}] });
  const complete = decode((await reader.read()).value);
  assert.match(complete, /"activity_id":"request-1:search"/);
  assert.match(complete, /Searched 1 source/);
  provider.resolve(
    new Response(`${event({ content: "Result" })}data: [DONE]\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    }),
  );
  assert.match(decode((await reader.read()).value), /Result/);
  assert.equal((await reader.read()).done, true);
});

test("authenticated preflight errors stay HTTP errors until a real search starts", async () => {
  const forbidden = Response.json({ error: "Access denied" }, { status: 403 });
  assert.equal(await fresh().attach(Promise.resolve(forbidden)), forbidden);
});

test("preflight errors after search starts preserve their status and code in the stream", async () => {
  const progress = fresh();
  progress.start();
  progress.complete({ status: "timeout", kovaSources: [] });
  const response = await progress.attach(
    Promise.resolve(
      Response.json(
        {
          error: "Web search could not be completed.",
          code: "web_search_unavailable",
        },
        { status: 503 },
      ),
    ),
  );
  const seen = [];
  await assert.rejects(
    consumeChatSse(response.body, { onEvent: ({ choices }) => seen.push(choices[0].delta) }),
    { code: "web_search_unavailable", status: 503, retryable: true },
  );
  assert.deepEqual(
    seen.map(({ status }) => status),
    ["running", "failed"],
  );
});

test("canceling early search progress cancels the underlying chat operation", async () => {
  const progress = fresh();
  const provider = Promise.withResolvers();
  const response = progress.attach(provider.promise);
  progress.start();
  const reader = (await response).body.getReader();
  await reader.read();
  await reader.cancel();
  assert.equal(progress.signal.aborted, true);
  provider.resolve(new Response(null, { status: 499 }));
});
