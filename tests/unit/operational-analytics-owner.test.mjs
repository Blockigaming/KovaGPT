import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const route = (path) => ({
  name: "route.viewed",
  occurredAt: "2026-12-18T12:00:00.000Z",
  payload: { path },
});

function client() {
  const requests = [];
  const timers = new Map();
  let id = 0;
  const { createOperationalAnalytics } = loadUiModule(
    "src/lib/operational-analytics.ts",
    {
      "./operational-analytics.functions": {
        submitOperationalEvents: ({ data }) => requests.push(data),
      },
    },
    {
      navigator: {},
      window: {
        setTimeout(fn) {
          timers.set(id, fn);
          return id++;
        },
        clearTimeout(key) {
          timers.delete(key);
        },
      },
    },
  );
  return { createOperationalAnalytics, timers, requests };
}

test("sign-out discards pending analytics even when a late callback is already scheduled", () => {
  const { createOperationalAnalytics, timers, requests } = client();
  const first = createOperationalAnalytics("first");
  first.queueOperationalEvent(route("/projects/first"));
  const lateCallback = timers.get(0);
  first.dispose();
  first.queueOperationalEvent(route("/projects/late"));
  lateCallback();
  assert.equal(timers.size, 0);
  assert.equal(requests.length, 0);
});

test("a new owner gets a fresh batch and deduplication state", () => {
  const { createOperationalAnalytics, timers, requests } = client();
  const first = createOperationalAnalytics("first");
  first.queueOperationalEvent(route("/projects/first"));
  first.queueOperationalEvent(route("/library"));
  first.dispose();
  const second = createOperationalAnalytics("second");
  second.queueOperationalEvent(route("/library"));
  for (const tick of timers.values()) tick();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].expectedOwner, "second");
  assert.equal(requests[0].events.length, 1);
  assert.equal(requests[0].events[0].metadata.route, "/library");
});

test("the server ignores an in-flight batch after the authenticated owner changes", async () => {
  const writes = [];
  const supabase = {
    from: () => ({
      insert: (rows) => {
        writes.push(...rows);
        return {};
      },
    }),
  };
  const { submitOperationalEvents } = loadUiModule("src/lib/operational-analytics.functions.ts", {
    "@tanstack/react-start": {
      createServerFn: () => ({
        middleware: () => ({
          validator: (parse) => ({
            handler: (run) => (input, userId) =>
              run({ data: parse(input), context: { userId, supabase } }),
          }),
        }),
      }),
    },
    "@/integrations/supabase/auth-middleware": { requireSupabaseAuth: {} },
    zod: { z },
  });
  const events = [
    {
      eventName: "route.viewed",
      occurredAt: route("/").occurredAt,
      metadata: { route: "/library" },
    },
  ];
  const request = { expectedOwner: "first", events };
  assert.throws(() => submitOperationalEvents({ events }, "second"));
  assert.equal((await submitOperationalEvents(request, "second")).accepted, 0);
  assert.equal(writes.length, 0);
  assert.equal((await submitOperationalEvents(request, "first")).accepted, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].owner_id, "first");
});
