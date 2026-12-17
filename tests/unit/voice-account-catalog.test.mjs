import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  syncAccountVoiceCatalog,
  syncAccountVoiceCatalogWithReport,
} from "../../src/lib/voice/account-catalog.server.mjs";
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
  category: ["jarnathan", "lauren"].includes(id) ? "professional" : "premade",
  ...(["jarnathan", "lauren"].includes(id) ? { sharing: { status: "copied" } } : {}),
}));
const extra = {
  voice_id: "fixture-extra",
  name: "Additional library voice",
  category: "professional",
  sharing: { status: "copied" },
};

test("account sync paginates and grants five Free, fifteen Plus and every provider voice on Pro", async () => {
  const pages = [];
  const { entries, inventory } = await syncAccountVoiceCatalogWithReport(
    env,
    async (url, options) => {
      assert.equal(url.origin, "https://api.elevenlabs.io");
      assert.equal(url.pathname, "/v2/voices");
      assert.equal(options.redirect, "error");
      pages.push(url.searchParams.get("next_page_token"));
      return Response.json(
        pages.length === 1
          ? { voices, has_more: true, next_page_token: "page-2" }
          : { voices: [voices[0], extra], has_more: false },
      );
    },
  );
  assert.deepEqual(pages, [null, "page-2"]);
  assert.deepEqual(inventory, {
    discovered: 16,
    eligible: 16,
    excluded: 0,
    excludedByCategory: {},
  });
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

test("personal voices stay excluded even when reviewed and names or sharing fields resemble library voices", async () => {
  const personal = [
    { voice_id: "private-clone", name: "Private clone", category: "cloned" },
    {
      voice_id: "private-generated",
      name: "Private generated voice",
      category: "generated",
      sharing: { status: "copied" },
    },
    {
      voice_id: "private-professional",
      name: "Private professional voice",
      category: "professional",
    },
    {
      voice_id: "private-shared",
      name: "Private shared professional voice",
      category: "professional",
      sharing: { status: "enabled" },
    },
    { voice_id: "private-unknown", name: "Unknown voice" },
  ];
  const existing = [
    ...core,
    ...personal.map((voice, index) => ({
      id: "old-personal-" + index,
      label: voice.name,
      providerVoiceId: voice.voice_id,
      allowedPlans: ["pro"],
    })),
  ];
  const read = (name) => (name === "KOVA_VOICE_CATALOG" ? JSON.stringify(existing) : env(name));
  const result = await syncAccountVoiceCatalogWithReport(read, async () =>
    Response.json({ voices: [...voices, extra, ...personal], has_more: false }),
  );
  assert.equal(result.entries.length, 16);
  assert.ok(result.entries.some((voice) => voice.providerVoiceId === extra.voice_id));
  assert.ok(result.entries.every((voice) => !voice.providerVoiceId.startsWith("private-")));
  assert.deepEqual(result.inventory, {
    discovered: 21,
    eligible: 16,
    excluded: 5,
    excludedByCategory: { cloned: 1, generated: 1, professional: 2, unrecognized: 1 },
  });
  assert.doesNotMatch(JSON.stringify(result.inventory), /Private|private-/u);
});

test("required reviewed voice mappings cannot opt personal voices into any tier", async () => {
  for (const category of ["cloned", "generated", "professional"]) {
    const inventory = voices.map((voice) =>
      voice.voice_id === "fixture-jessica" ? { ...voice, category } : voice,
    );
    await assert.rejects(
      syncAccountVoiceCatalog(env, async () =>
        Response.json({ voices: inventory, has_more: false }),
      ),
      /Reviewed voice is not an ElevenLabs-provided voice: jessica/u,
    );
  }
});

test("inventory CLI reports exclusions without publishing personal identities", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-voice-inventory-"));
  const output = join(directory, "catalog.json");
  const mock = join(directory, "provider-fixture.mjs");
  try {
    const fixture = {
      voices: [
        ...voices,
        extra,
        {
          voice_id: "private-identity",
          name: "Never print this personal name",
          category: "cloned",
        },
      ],
      has_more: false,
    };
    await writeFile(
      mock,
      `globalThis.fetch = async () => Response.json(${JSON.stringify(fixture)});\n`,
    );
    const result = spawnSync(
      process.execPath,
      ["--import", mock, "scripts/voice/sync-elevenlabs-catalog.mjs", "--output=" + output],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          ELEVENLABS_API_KEY: "fixture-only",
          KOVA_VOICE_CATALOG: JSON.stringify(core),
          KOVA_VOICE_DEFAULT_ID: "jessica",
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.inventory, {
      discovered: 17,
      eligible: 16,
      excluded: 1,
      excludedByCategory: { cloned: 1 },
    });
    assert.equal(report.pro, 16);
    // 100 waiting clips and 50 starters per voice.
    assert.equal(report.targetRecordings, 16 * 150);
    assert.equal(report.privateCatalogWritten, true);
    assert.doesNotMatch(result.stdout, /private-identity|Never print|fixture-/u);
    const catalog = JSON.parse(await readFile(output, "utf8"));
    assert.equal(catalog.length, 16);
    assert.ok(catalog.every((voice) => voice.providerVoiceId !== "private-identity"));
    assert.equal((await stat(output)).mode & 0o777, 0o600);
    // A second run never replaces an existing private catalog.
    const before = await readFile(output, "utf8");
    const again = spawnSync(
      process.execPath,
      ["--import", mock, "scripts/voice/sync-elevenlabs-catalog.mjs", "--output=" + output],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          ELEVENLABS_API_KEY: "fixture-only",
          KOVA_VOICE_CATALOG: JSON.stringify(core),
          KOVA_VOICE_DEFAULT_ID: "jessica",
        },
      },
    );
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /EEXIST/u);
    assert.equal(again.stdout, "");
    assert.equal(await readFile(output, "utf8"), before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("missing, ambiguous or unverified named account voices block catalog sync", async () => {
  const duplicate = { voice_id: "other-roger", name: "Rodger", category: "premade" };
  for (const [inventory, reason] of [
    [[extra], /Reviewed voice missing from account: jessica/u],
    [
      voices.filter((voice) => voice.voice_id !== "fixture-alice"),
      /Missing or ambiguous named account voice: alice/u,
    ],
    [[...voices, duplicate], /Missing or ambiguous named account voice: roger/u],
    [
      voices.map((voice) =>
        voice.voice_id === "fixture-charlie" ? { ...voice, category: "cloned" } : voice,
      ),
      /Missing or ambiguous named account voice: charlie/u,
    ],
  ]) {
    await assert.rejects(
      syncAccountVoiceCatalog(env, async () =>
        Response.json({ voices: inventory, has_more: false }),
      ),
      reason,
    );
  }
});

test("repeated pagination tokens and provider failures block catalog sync", async () => {
  for (const [response, reason] of [
    [
      () => Response.json({ voices, has_more: true, next_page_token: "same" }),
      /Incomplete or repeated voice inventory pagination/u,
    ],
    [() => new Response(null, { status: 403 }), /ElevenLabs voice inventory HTTP 403/u],
  ])
    await assert.rejects(
      syncAccountVoiceCatalog(env, async () => response()),
      reason,
    );
});
