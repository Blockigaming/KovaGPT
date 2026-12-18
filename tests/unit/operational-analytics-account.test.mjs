import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

async function loadAnalytics() {
  const source = await read("src/lib/operational-analytics.ts");
  const code = stripTypeScriptTypes(source)
    .replace(/^import .*$/gmu, "")
    .concat("\nexport const sent = globalThis.__kovaSent;");
  globalThis.__kovaSent = [];
  globalThis.submitOperationalEvents = async ({ data }) => {
    globalThis.__kovaSent.push(...data.events);
    return { accepted: data.events.length };
  };
  globalThis.window = globalThis;
  globalThis.navigator ??= {};
  return import(
    `data:text/javascript,${encodeURIComponent(`const submitOperationalEvents = globalThis.submitOperationalEvents;\n${code}`)}#${Math.random()}`
  );
}

const view = (path) => ({
  name: "route.viewed",
  occurredAt: new Date().toISOString(),
  payload: { path },
});

test("signed-out visitors send no analytics the server would refuse", async () => {
  const analytics = await loadAnalytics();
  analytics.setOperationalAccount("signed-out");
  analytics.queueOperationalEvent(view("/library"));
  await analytics.flushOperationalEvents();
  assert.equal(analytics.sent.length, 0);
});

test("events from before the account loads wait, then go only for a signed-in person", async () => {
  const analytics = await loadAnalytics();
  analytics.queueOperationalEvent(view("/"));
  await analytics.flushOperationalEvents();
  assert.equal(analytics.sent.length, 0, "nothing is sent while the account is unknown");
  analytics.setOperationalAccount("signed-in");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    analytics.sent.map((event) => event.metadata.route),
    ["/"],
  );
});

test("signing out drops events that were waiting", async () => {
  const analytics = await loadAnalytics();
  analytics.queueOperationalEvent(view("/projects"));
  analytics.setOperationalAccount("signed-out");
  analytics.setOperationalAccount("signed-in");
  await analytics.flushOperationalEvents();
  assert.equal(analytics.sent.length, 0);
});

test("the app tells analytics whether the person is signed in", async () => {
  const runtime = await read("src/components/PlatformRuntime.tsx");
  assert.match(runtime, /setOperationalAccount\(isSignedIn \? "signed-in" : "signed-out"\)/u);
  assert.match(runtime, /if \(!isLoaded\) return;/u);
});
