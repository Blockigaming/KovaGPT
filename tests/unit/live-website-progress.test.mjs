import assert from "node:assert/strict";
import test from "node:test";
import { createLiveActivityResponse } from "../../src/lib/live-activity-response.server.mjs";
import { consumeChatSse } from "../../src/lib/chat-sse-client.mjs";
import { messageActivitiesFromDelta } from "../../src/lib/message-activity-list.mjs";
import {
  createWebsiteProgress,
  providerWebsiteActivity,
} from "../../src/lib/ai/provider-activity.mjs";
import { activityHostname } from "../../src/lib/activity-display.mjs";
import { publicWorkActivity } from "../../src/lib/work-progress.mjs";
import {
  portalPlanChange,
  portalPlanChangesReady,
} from "../../scripts/release/billing-portal-plan-change.mjs";

const searchDone = (sources) => ({
  type: "response.output_item.done",
  item: {
    id: "call-1",
    type: "web_search_call",
    status: "completed",
    action: { type: "search", sources },
  },
});
const page = (type, status) => ({
  type,
  item: {
    id: "open-1",
    type: "web_search_call",
    status,
    action: { type: "open_page", url: "https://www.example.com/path?token=secret" },
  },
});

test("each observed website gets its own safe update; private URLs and reasoning never leak", () => {
  const rows = providerWebsiteActivity(
    searchDone([
      { url: "https://github.com/a?token=secret" },
      { url: "https://docs.google.com/document/private" },
      { url: "http://127.0.0.1/admin" },
    ]),
  );
  assert.deepEqual(
    rows.map((row) => row.hostname),
    ["github.com", "docs.google.com"],
  );
  assert.doesNotMatch(JSON.stringify(rows), /secret|private|token/);
  assert.deepEqual(providerWebsiteActivity({ type: "response.reasoning_text.delta" }), []);
  assert.deepEqual(providerWebsiteActivity(page("response.output_item.added", "in_progress")), [
    { hostname: "example.com", label: "Opening example.com", status: "running" },
  ]);
  assert.equal(
    providerWebsiteActivity(page("response.output_item.done", "failed"))[0].status,
    "failed",
  );
  for (const value of [
    "https://user:password@example.com",
    "https://localhost",
    "http://127.0.0.1",
    "https://a.internal",
    "javascript:alert(1)",
  ])
    assert.equal(activityHostname(value), undefined);
});

test("one website keeps one row, and the number of rows is bounded", () => {
  const sent = [];
  const progress = createWebsiteProgress((row) => sent.push(row), "search-1", 2);
  for (const row of providerWebsiteActivity(page("response.output_item.added", "in_progress")))
    progress.observe(row);
  for (const row of providerWebsiteActivity(page("response.output_item.done", "completed")))
    progress.observe(row);
  for (const row of providerWebsiteActivity(
    searchDone(
      ["example.com", "github.com", "third.com"].map((host) => ({ url: `https://${host}` })),
    ),
  ))
    progress.observe(row);
  progress.finish([{ url: "https://github.com/a" }, { url: "https://fourth.com" }]);
  assert.deepEqual(
    sent.map((row) => [row.activity_id, row.label]),
    [
      ["search-1-site-0", "Opening example.com"],
      ["search-1-site-0", "Opened example.com"],
      ["search-1-site-1", "Found a source on github.com"],
    ],
  );
  assert.ok(sent.every((row) => row.parent_id === "search-1" && row.tool === "read_source"));
});

test("a website never keeps spinning after its search ends", () => {
  const sent = [];
  const progress = createWebsiteProgress((row) => sent.push(row), "search-1");
  progress.observe({ hostname: "a.com", label: "Opening a.com", status: "running" });
  progress.observe({ hostname: "b.com", label: "Opening b.com", status: "running" });
  progress.finish([{ url: "https://a.com/article" }]);
  assert.deepEqual(
    sent.slice(2).map((row) => [row.hostname, row.status]),
    [
      ["a.com", "done"],
      ["b.com", "failed"],
    ],
  );
});

test("observed websites reach the chat before the search finishes, nested under it", async () => {
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const live = createLiveActivityResponse(new AbortController().signal, "request-1");
  const response = await live.run(async () => {
    live.emit({
      activity_id: "search-1",
      tool: "search_web",
      label: "Searching the web",
      status: "running",
    });
    const websites = createWebsiteProgress(live.emit, "search-1");
    websites.observe({
      hostname: "github.com",
      label: "Found a source on github.com",
      status: "done",
    });
    await pending;
    return new Response(
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Answer" } }] })}\n\ndata: [DONE]\n\n`,
      { headers: { "Content-Type": "text/event-stream" } },
    );
  });
  let activities = [];
  let answer = "";
  const reading = consumeChatSse(response.body, {
    onEvent(event) {
      const delta = event.choices[0].delta;
      if (delta.kind === "activity") activities = messageActivitiesFromDelta(activities, delta);
      else answer += delta.content;
    },
  });
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answer, "");
  assert.equal(activities.length, 2);
  assert.equal(activities[1].hostname, "github.com");
  assert.equal(activities[1].parentId, "search-1");
  finish();
  await reading;
  assert.equal(answer, "Answer");
});

test("Work progress is a public projection with a stable browser operation identity", () => {
  const run = {
    revision: 4,
    effect: { id: "effect-a", status: "started" },
    approval: {
      action: "browser_interact",
      canonicalInput: JSON.stringify({
        url: "https://github.com/private?token=hidden",
        text: "password",
      }),
    },
  };
  const row = publicWorkActivity(run, "effect_started");
  assert.equal(row.hostname, "github.com");
  assert.equal(row.status, "running");
  assert.doesNotMatch(JSON.stringify(row), /hidden|password|private/);
  const done = publicWorkActivity(
    { ...run, effect: { ...run.effect, status: "completed" } },
    "step_completed",
    { browserAction: true },
  );
  assert.equal(done.activityId, row.activityId);
  assert.equal(done.status, "done");
});
test("the reviewed portal repair enables the two plan choices without changing payment or trial terms", () => {
  const config = {
    active: true,
    livemode: true,
    features: {
      subscription_update: {
        enabled: true,
        default_allowed_updates: ["quantity"],
        proration_behavior: "always_invoice",
        trial_update_behavior: "end_trial",
      },
    },
  };
  const catalog = ["price_1UAzhHAEZlsb6DBYWw2oUCeO", "price_1UEw6FAEZlsb6DBYuksCKOBR"].map(
    (id, index) => ({
      id,
      product: `product-${index}`,
      active: true,
      livemode: true,
      currency: "usd",
      recurring: { interval: "month", interval_count: 1 },
    }),
  );
  const patch = portalPlanChange(config, catalog);
  assert.deepEqual(patch.features.subscription_update.default_allowed_updates, [
    "quantity",
    "price",
  ]);
  assert.deepEqual(Object.keys(patch.features.subscription_update), [
    "default_allowed_updates",
    "products",
  ]);
  assert.equal(portalPlanChangesReady(config, catalog), false);
  assert.equal(portalPlanChangesReady(config, []), false);
  assert.throws(() => portalPlanChange(config, [catalog[0], catalog[0]]), /catalog_mismatch/);
  assert.equal(
    portalPlanChangesReady(
      {
        ...config,
        features: {
          subscription_update: {
            ...config.features.subscription_update,
            ...patch.features.subscription_update,
          },
        },
      },
      catalog,
    ),
    true,
  );
  assert.throws(
    () =>
      portalPlanChange(
        config,
        catalog.map((p) => ({ ...p, active: false })),
      ),
    /catalog_mismatch/,
  );
});
