# 100 recordings per voice

The recording bank selects 34 search, 33 reasoning and 33 general delay utterances.
Each is a complete short phrase, not the beginning of a fabricated answer. The
nine legacy recordings must be regenerated to establish provider and voice
provenance. Playback never switches voices or starts an acknowledgment after
substantive speech starts.

## Plan access

- Free (5): Jessica, Roger, Charlie, River, Alice.
- Plus (15): all Free voices, Jarnathan, Lauren, Sarah, Laura, George, Callum,
  Harry, Liam, Matilda, Daniel.
- Pro: every account voice in the verified, authorized provider catalog.

Use the canonical `roger` ID for Roger (also referred to as Rodger).
Jessica remains the default. The server enforces the authenticated tier and
opaque catalog IDs; catalog configuration can narrow but cannot widen access.
Plus includes Free and preserves all three original voice choices.

## Operator sequence

Use a trusted checkout with Node.js and ffmpeg, the existing private
ELEVENLABS_API_KEY and reviewed KOVA_VOICE_CATALOG environment. Never paste
credentials into chat, commit the private catalog, or put a key into client
configuration. Preserve the current production configuration until the new
recording bank and catalog are verified.

1. Run `node scripts/voice/sync-elevenlabs-catalog.mjs` to list the public voice
   names by tier and count all account voices, following pagination. Reviewed
   identities take precedence. Unmapped required voices must match exactly one
   premade provider voice; missing or ambiguous names stop the operation.
   Review commercial-use permission, model compatibility and custom rates
   for every additional voice before recording or exposing it publicly.
2. In a private directory, rerun with
   `--output=/private/kova-voice-catalog.json`. The file is created exclusively
   with mode 0600. It is deployment configuration, not a repository artifact.
3. Preview the Free bank with
   `node scripts/generate-voice-acks.mjs --catalog-file=/private/kova-voice-catalog.json --plan=free`.
   Preview Plus with `--plan=plus` (1500 total recordings) and Pro with
   `--plan=pro` (100 times the full verified account count).
   Previews make no synthesis calls. Check account credits and actual rates,
   then approve the character budget.
4. Generate the Free bank with the reviewed maximum in
   KOVA_ACK_GENERATION_MAX_CHARACTERS and the same command with `--generate`.
   The script checkpoints each completed clip. Every file must decode with
   ffmpeg, contain non-silent audio and last 0.2 to 5 seconds.
5. Repeat with `--verify` instead of `--generate` to check all 500 Free
   recordings. Repeat the preview, generation and verification for Plus and
   Pro; verified files are reused across tiers. Full Pro verification is
   required for release. The verifier checks exact 100-file inventories,
   duplicate audio, hashes, voice fingerprints, model, text, decoded duration
   and matching per-voice manifests. The Pro check requires the exact set of
   reviewed account voice directories and manifest entries. The production
   build and release tests also run `node scripts/voice/verify-recording-bank.mjs`
   against the committed files, without contacting ElevenLabs.
6. Listen to samples from each voice and test actual conversational playback.
   A structural file check is not a substitute for decoded playback, current
   account inventory verification or listening acceptance.
   Commit only the intended audio assets and public manifests, not the private
   catalog. Configure Azure privately using the reviewed catalog and Jessica
   as the default. Deploy matched catalog and image together after CI, audio
   verification and tier acceptance. Preserve the previous revision for rollback.

Inaccessible or unsuitable voices, catalog overflow, insufficient credits, and
failed synthesis block a claim of full coverage. No voice is silently truncated,
and no paid synthesis takes place in CI.

The generator's ffmpeg fixture regression runs with
`node --test tests/operator/voice-recording-bank.test.mjs`. It checks complete
100-clip inventories, including phrase IDs that prefix other IDs, and valid
200–250 ms MP3s below 4000 bytes. All test audio is synthetic and confined to a
temporary directory; it is never part of the published recording bank.
