import test from "node:test";
import assert from "node:assert/strict";
import { syncAccountVoiceCatalog } from "../../src/lib/voice/account-catalog.server.mjs";
import { readVoiceCatalog } from "../../src/lib/voice/catalog.server.mjs";

const free = ["jessica", "roger", "charlie", "river", "alice"];
const plus = [
  ...free,
  "jarnathan",
  "lauren",
  "sarah",
  "laura",
  "george",
  "callum",
  "harry",
  "liam",
  "matilda",
  "daniel",
];
const core = ["jessica", "jarnathan", "lauren"].map((id) => ({
  id,
  label: id,
  providerVoiceId: "fixture-" + id,
  allowedPlans: ["pro"],
}));
const env = (name) =>
  ({ ELEVENLABS_API_KEY: "fixture-only", KOVA_VOICE_CATALOG: JSON.stringify(core) })[name];
const voices = plus.map((id) => ({
  voice_id: "fixture-" + id,
  name: id === "roger" ? "Roger - Conversational" : id,
  category: "premade",
}));
const extra = { voice_id: "fixture-extra", name: "Additional voice" };

test("account sync paginates and grants five Free, fifteen Plus and every Pro voice", async () => {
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
  assert.equal(entries.length, 16);
  assert.deepEqual(
    entries.slice(0, 15).map((voice) => voice.id),
    plus,
  );
  const read = (name) => (name === "KOVA_VOICE_CATALOG" ? JSON.stringify(entries) : env(name));
  const available = (tier) =>
    readVoiceCatalog(read, tier)
      .entries.filter((voice) => voice.available)
      .map((voice) => voice.id);
  assert.deepEqual(available("free"), free);
  assert.deepEqual(available("plus"), plus);
  assert.deepEqual(
    available("pro"),
    entries.map((voice) => voice.id),
  );
  assert.match(entries[15].id, /^el-[a-f0-9]{32}$/u);
  assert.equal(entries.find((voice) => voice.id === "roger").label, "Roger");
  for (const voice of core)
    assert.equal(
      entries.find((entry) => entry.id === voice.id).providerVoiceId,
      voice.providerVoiceId,
    );
});

test("missing, ambiguous or unverified named account voices block catalog sync", async () => {
  const duplicate = { voice_id: "other-roger", name: "Rodger", category: "premade" };
  for (const inventory of [
    [extra],
    voices.filter((voice) => voice.voice_id !== "fixture-alice"),
    [...voices, duplicate],
    voices.map((voice) =>
      voice.voice_id === "fixture-charlie" ? { ...voice, category: "cloned" } : voice,
    ),
  ]) {
    await assert.rejects(
      syncAccountVoiceCatalog(env, async () =>
        Response.json({ voices: inventory, has_more: false }),
      ),
    );
  }
});

test("repeated pagination tokens and provider failures block catalog sync", async () => {
  for (const response of [
    () => Response.json({ voices, has_more: true, next_page_token: "same" }),
    () => new Response(null, { status: 403 }),
  ])
    await assert.rejects(syncAccountVoiceCatalog(env, async () => response()));
});
