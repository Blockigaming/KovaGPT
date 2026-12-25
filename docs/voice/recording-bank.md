# 150 recordings per voice

The recording bank selects 34 search, 33 reasoning and 33 general delay utterances.
Each is a complete short phrase, not the beginning of a fabricated answer. The
50 exact response openings are additionally recorded in the live streaming model. The
nine legacy recordings are replaced, from history or by new synthesis, so each
records its provider and voice provenance. Playback never switches voices or starts an acknowledgment after
substantive speech starts.

## Plan access

- Free (5): Jessica, Roger, Charlie, River, Alice.
- Plus (15): all Free voices, Jarnathan, Lauren, Sarah, Laura, George, Callum,
  Harry, Liam, Matilda, Daniel.
- Pro: every eligible ElevenLabs-provided voice in the verified provider catalog.

Use the canonical `roger` ID for Roger (also referred to as Rodger).
Jessica remains the default. The server enforces the authenticated tier and
opaque catalog IDs; catalog configuration can narrow but cannot widen access.
Plus includes Free and preserves all three original voice choices.

Personal voices are permanently excluded. Inventory synchronization admits only
ElevenLabs `premade` voices and `professional` library voices whose sharing status
is `copied`. Personally cloned, generated, owned professional and unrecognized
voice categories are excluded on every synchronization, including voices that
were previously configured. A required named mapping to an excluded voice stops
the operation; prior review cannot override this rule. There is no option to
enable personal voices. The operator report includes discovered, eligible and
excluded counts and exclusion categories, never excluded names or provider IDs.

## Operator sequence

Use a trusted checkout with Node.js, the existing private ELEVENLABS_API_KEY and
reviewed KOVA_VOICE_CATALOG environment. ffmpeg is needed only to download
(`--write`), generate or verify clips; the history preview runs without it. Where
ffmpeg is not on PATH (a cloud shell, for example), set `FFMPEG` to the full path of
a static build; both scripts use it. Where no
catalog is configured yet, seed KOVA_VOICE_CATALOG with the three reviewed core
voices (`jessica` for Free, Plus and Pro; `jarnathan` and `lauren` for Plus and
Pro), each with its account voice ID; the sync then adds every other voice. Never paste
credentials into chat, commit the private catalog, or put a key into client
configuration. Preserve the current production configuration until the new
recording bank and catalog are verified.

1. Run `node scripts/voice/sync-elevenlabs-catalog.mjs` to list the public voice
   names by tier and count discovered, eligible and excluded voices, following
   pagination. Reviewed identities take precedence only after the permanent
   provider-only filter. Unmapped required voices must match exactly one premade
   provider voice; missing, personal or ambiguous names stop the operation.
   Review commercial-use permission, model compatibility and custom rates
   for every additional voice before recording or exposing it publicly.
2. In a private directory, rerun with
   `--output=/private/kova-voice-catalog.json`. The file is created exclusively
   with mode 0600. It is deployment configuration, not a repository artifact.
   Before any paid preview, bring back clips the account already generated:
   `node scripts/voice/recover-from-history.mjs --catalog-file=/private/kova-voice-catalog.json`
   reports how many planned lines each voice's ElevenLabs history can supply;
   rerun with `--write` to download them. History downloads use no characters.
   Only takes made with the same provider voice and exact planned text are used,
   starters only from a streaming model, and every file must pass the same decode,
   size and per-voice uniqueness checks. Recovered clips keep their original model
   (`"recovered": "history"` in the manifest), and the generator reuses them, so the
   step 3 preview then budgets only what history could not supply. A voice's
   waiting clips come from the model most of its history used (the report's
   `waitModel`); a line found only in another model is counted in
   `otherModelTakes` and regenerated, and new clips for that voice are made in the
   same model, so each voice stays on one model as the verifier requires.
   A line whose history takes all fail those checks is counted once, in `unusable`
   and `missing`, and left for the generator.
   Starters are recovered only in `KOVA_STARTER_TTS_MODEL`, else
   `KOVA_VOICE_STREAM_TTS_MODEL` (default Flash v2.5; a blank value counts as unset,
   as on the speech server), the same setting the generator uses. Its regression
   runs with `node --test tests/operator/voice-history-recovery.test.mjs`.

3. Preview the Free bank with
   `node scripts/generate-voice-acks.mjs --catalog-file=/private/kova-voice-catalog.json --plan=free`.
   Preview Plus with `--plan=plus` (2250 total recordings) and Pro with
   `--plan=pro` (150 times the verified eligible provider-voice count).
   Previews make no synthesis calls. Check account credits and actual rates,
   then approve the character budget.
   A reviewed voice that cannot use the default model may use an explicit
   `KOVA_ACK_MODEL_OVERRIDES` JSON map from its opaque catalog ID to an allowed
   model ID, such as `{"reviewed-voice-id":"eleven_multilingual_v2"}`.
   Unknown voice IDs or models fail before generation. The default remains
   `eleven_flash_v2_5`; no model fallback is automatic. Preview reports
   `voiceModels` and the exact pending batch's `charactersByModel` for checking
   model-specific credit rates. Use the same override map for generation and
   verification; cached clips are reused only when their model matches.
4. Generate the Free bank with the reviewed maximum in
   KOVA_ACK_GENERATION_MAX_CHARACTERS and the same command with `--generate`.
   The script checkpoints each completed clip. Every file must decode with
   ffmpeg, contain non-silent audio and last 0.2 to 5 seconds.
5. Repeat with `--verify` instead of `--generate` to check all 750 Free
   recordings. Repeat the preview, generation and verification for Plus and
   Pro; verified files are reused across tiers. Full Pro verification is
   required for release. The verifier checks exact 150-file inventories,
   duplicate audio, hashes, voice fingerprints, model, text, decoded duration
   and matching per-voice manifests. The Pro check requires the exact set of
   reviewed eligible provider-voice directories and manifest entries. Personal
   voice directories or manifest entries cannot remain in the published bank.
   The production
   build and release tests also run `node scripts/voice/verify-recording-bank.mjs`
   against the committed files, without contacting ElevenLabs.
6. Listen to samples from each voice and test actual conversational playback.
   A structural file check is not a substitute for decoded playback, current
   account inventory verification or listening acceptance.
   Commit only the intended audio assets and public manifests, not the private
   catalog. Configure Azure privately using the reviewed catalog and Jessica
   as the default. Deploy matched catalog and image together after CI, audio
   verification and tier acceptance. Preserve the previous revision for rollback.

Inaccessible or unsuitable provider voices, catalog overflow, insufficient credits,
and failed synthesis block a claim of full coverage. Personal voices are explicitly
excluded and reported, not counted as a missing public voice. No eligible voice is
silently truncated, and no paid synthesis takes place in CI.

The generator's ffmpeg fixture regression runs with
`node --test tests/operator/voice-recording-bank.test.mjs`. It checks complete
150-clip inventories, including phrase IDs that prefix other IDs, and valid
200–250 ms MP3s below 4000 bytes. All test audio is synthetic and confined to a
temporary directory; it is never part of the published recording bank.

## Starter expansion

Keep the verified 100 waiting clips and their original per-voice models. Set
`KOVA_STARTER_TTS_MODEL` to the same allowed model as the deployed
`KOVA_VOICE_STREAM_TTS_MODEL` (default Flash v2.5). Run the Pro dry run
against the recovered bank before allocating credits. A complete 38-voice
release has 5,700 MP3s, including 1,900 new starters. Never substitute test tones
or audio from a different voice to satisfy the release gate.

Only exact opening words already in the signed first segment can be reused.
The client requests the suffix when a verified cache entry matches the voice
fingerprint and live model. The suffix streams as PCM right after the recording
on the same Web Audio timeline; where only MP3 is available, it buffers the full
suffix and decodes both pieces before starting their joined audio. Otherwise the existing generated speech or
waiting acknowledgment path is used. The starter is not added a second time
to the visible transcript. Human listening and measured real-browser
acceptance remain required; the splice test alone cannot establish prosody.
