import test from "node:test";
import assert from "node:assert/strict";
import { syncAccountVoiceCatalog } from "../../src/lib/voice/account-catalog.server.mjs";
import { readVoiceCatalog } from "../../src/lib/voice/catalog.server.mjs";

const core = ["jessica", "jarnathan", "lauren"].map((id) => ({
  id,
  label: id,
  providerVoiceId: "fixture-" + id,
  allowedPlans: ["pro"],
}));
const env = (name) =>
  ({ ELEVENLABS_API_KEY: "fixture-only", KOVA_VOICE_CATALOG: JSON.stringify(core) })[name];
const voices = core.map((voice) => ({ voice_id: voice.providerVoiceId, name: voice.label }));
const extra = { voice_id: "fixture-extra", name: "Additional voice" };

test("account sync exhausts pagination, preserves core identities and grants exact plan access", async () => {
  const pages = [];
  const entries = await syncAccountVoiceCatalog(env, async (url, options) => {
    assert.equal(url.origin, "https://api.elevenlabs.io");
    assert.equal(url.pathname, "/v2/voices");
    assert.equal(options.redirect, "error");
    pages.push(url.searchParams.get("next_page_token"));
    return Response.json(
      pages.length === 1
        ? { voices, has_more: true, next_page_token: "page-2" }
        : { voices: [voices[0], extra], has_more: false },
    );
  });
  assert.deepEqual(pages, [null, "page-2"]);
  assert.equal(entries.length, 4);
  assert.deepEqual(entries.slice(0, 3).map((v) => v.id), core.map((v) => v.id));
  const read = (name) => (name === "KOVA_VOICE_CATALOG" ? JSON.stringify(entries) : env(name));
  const available = (tier) =>
    readVoiceCatalog(read, tier).entries.filter((v) => v.available).map((v) => v.id);
  assert.deepEqual(available("free"), ["jessica"]);
  assert.deepEqual(available("plus"), core.map((v) => v.id));
  assert.deepEqual(available("pro"), entries.map((v) => v.id));
  assert.match(entries[3].id, /^el-[a-f0-9]{32}$/u);
});

test("missing core voices, repeated pagination tokens and provider failures never produce a catalog", async () => {
  for (const response of [
    () => Response.json({ voices: [extra], has_more: false }),
    () => Response.json({ voices, has_more: true, next_page_token: "same" }),
    () => new Response(null, { status: 403 }),
  ])
    await assert.rejects(syncAccountVoiceCatalog(env, async () => response()));
});
