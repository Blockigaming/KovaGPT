import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const worker = readFileSync("public/kova-sw.js", "utf8");
function fixture(fetch, online = true) {
  const origin = "https://example.test";
  let handle;
  vm.runInNewContext(worker, {
    URL,
    Response,
    fetch,
    self: {
      location: { origin },
      navigator: { onLine: online },
      addEventListener(type, fn) {
        if (type === "fetch") handle = fn;
      },
    },
    caches: { match: async () => undefined },
    setTimeout: (fn) => fn(),
  });
  return (path, method = "GET", mode = "navigate") => {
    let result;
    handle({
      request: {
        url: new URL(path, origin).href,
        method,
        mode,
        signal: new AbortController().signal,
      },
      respondWith(promise) {
        result = promise;
      },
    });
    return result;
  };
}

test("no replay of sign-in, account URLs, private fetches or form submissions", async () => {
  const calls = [];
  const load = fixture(async (req) => {
    calls.push(req.url);
    return new Response("unavailable", { status: 503 });
  });
  for (const url of [
    "/?code=once",
    "/~oauth/callback?code=once",
    "/api/chat/history",
    "/share-inbox?ticket=once",
    "/chat/private",
  ]) {
    const response = await load(url);
    assert.equal(response.status, 503);
    assert.equal(await response.text(), "unavailable");
  }
  assert.equal(load("/", "POST"), undefined);
  assert.equal(load("/api/chat/history", "GET", "cors"), undefined);
  assert.equal(calls.length, 5);
});
test("gateway retries are bounded and never turn an authentication denial into an offline page", async () => {
  for (const status of [408, 502, 503, 504, 401, 403, 429]) {
    let hits = 0;
    const load = fixture(async () => {
      hits++;
      return new Response("private", { status });
    });
    const result = await load("/");
    const transient = [408, 502, 503, 504].includes(status);
    assert.equal(hits, transient ? 3 : 1);
    assert.equal(result.status, transient ? 503 : status);
    if (transient) {
      assert.equal(result.headers.get("cache-control"), "no-store");
      assert.doesNotMatch(await result.text(), /private/);
    }
  }
});
test("offline and Retry-After avoid automatic retries even without a cached fallback", async () => {
  for (const online of [false, true]) {
    let hits = 0;
    const load = fixture(async () => {
      hits++;
      if (!online) throw new TypeError("offline");
      return new Response(null, { status: 503, headers: { "Retry-After": "30" } });
    }, online);
    const result = await load("/");
    assert.equal(hits, 1);
    assert.match(await result.text(), /Try again/);
  }
});
