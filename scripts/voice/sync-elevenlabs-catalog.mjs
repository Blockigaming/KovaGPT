#!/usr/bin/env node
// Operator-only inventory. Never write provider IDs or private catalog data to stdout.
import { writeFile } from "node:fs/promises";
import { syncAccountVoiceCatalogWithReport } from "../../src/lib/voice/account-catalog.server.mjs";
import { VOICE_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";

const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => !arg.startsWith("--output=")))
  throw new Error("Usage: sync-elevenlabs-catalog.mjs [--output=/private/catalog.json]");
const output = args[0]?.slice("--output=".length);
if (args.length && !output) throw new Error("Missing output path");
const { entries, inventory } = await syncAccountVoiceCatalogWithReport((name) => process.env[name]);
if (output)
  await writeFile(output, JSON.stringify(entries, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
console.log(
  JSON.stringify({
    inventory,
    voices: entries.length,
    free: entries.filter((v) => v.allowedPlans.includes("free")).length,
    plus: entries.filter((v) => v.allowedPlans.includes("plus")).length,
    pro: entries.filter((v) => v.allowedPlans.includes("pro")).length,
    voiceNamesByTier: Object.fromEntries(
      ["free", "plus", "pro"].map((tier) => [
        tier,
        entries.filter((voice) => voice.allowedPlans.includes(tier)).map((voice) => voice.label),
      ]),
    ),
    targetRecordings: entries.length * VOICE_RECORDING_PLAN.length,
    privateCatalogWritten: Boolean(output),
  }),
);
