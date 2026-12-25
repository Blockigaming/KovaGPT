import assert from "node:assert/strict";
import test from "node:test";
import { developerAgentToolObservations as observe } from "../../src/lib/pricing/developer-agent-tool-observations.mjs";

const search = {
  type: "web_search_call",
  status: "completed",
  id: "private-provider-id",
  action: { query: "private-query", sources: [{ url: "private-url" }] },
  authorization: "private-token",
  started_at: "private-timestamp",
};

test("observes only approved search calls in stored output order", () => {
  assert.deepEqual(
    observe({ web_search_calls: 2 }, [
      search,
      { type: "reasoning" },
      { ...search, status: "failed" },
    ]),
    [
      { ordinal: 1, type: "web_search", status: "completed" },
      { ordinal: 2, type: "web_search", status: "failed" },
    ],
  );
});
test("never exposes provider IDs, private queries, credentials, or unverified timestamps", () => {
  assert.doesNotMatch(JSON.stringify(observe({ web_search_calls: 1 }, [search])), /private-/);
});
test("does not claim a tool call when the stored output contains none", () => {
  assert.deepEqual(observe({ web_search_calls: 2 }, [{ type: "message" }]), []);
});
test("ignores unapproved and unknown tool types", () => {
  assert.deepEqual(observe({}, [search]), []);
  assert.deepEqual(observe({ web_search_calls: 1 }, [{ type: "function_call" }]), []);
});
test("rejects recorded calls beyond the exact authorized bound", () => {
  assert.throws(() => observe({ web_search_calls: 1 }, [search, search]), /agent_run_unavailable/);
});
test("rejects malformed search limits and oversized stored output", () => {
  for (const limit of [0, 4, 1.5, "1", null]) {
    assert.throws(() => observe({ web_search_calls: limit }, []), /agent_run_unavailable/);
  }
  assert.throws(() => observe({ web_search_calls: 1 }, null), /agent_run_unavailable/);
  assert.throws(
    () => observe({ web_search_calls: 1 }, Array(129).fill(null)),
    /agent_run_unavailable/,
  );
});
test("unknown or missing provider status becomes null, never an invented success", () => {
  for (const status of [undefined, "private-status", { secret: true }]) {
    assert.deepEqual(observe({ web_search_calls: 1 }, [{ ...search, status }]), [
      { ordinal: 1, type: "web_search", status: null },
    ]);
  }
});
