# 100 recordings per voice

The recording bank selects 34 search, 33 reasoning and 33 general delay utterances.
Each is a complete, short phrase, not the beginning of a fabricated answer. The
original nine legacy recordings must be regenerated to establish provider and voice
provenance. Playback never switches voices or plays a prerecorded acknowledgment
after substantive speech starts.

## Operator sequence

Use a trusted checkout with Node.js and ffmpeg, the existing private
ELEVENLABS_API_KEY and the existing reviewed KOVA_VOICE_CATALOG environment.
Do not paste credentials into chat, commit private catalog data, or put the key in
client configuration. Preserve the current production voice configuration until
the replacement is verified.

1. Run `node scripts/voice/sync-elevenlabs-catalog.mjs` to count every voice returned
   by the account inventory, following pagination. The three existing core
   provider mappings must be present. Review every additional voice's name,
   commercial-use permission, rate and suitability for the public product.
2. In a private directory, rerun with
   `--output=/private/kova-voice-catalog.json`. The file is created exclusively
   with mode 0600. It is deployment configuration, not a repository artifact.
3. Preview the first 300 recordings:
   `node scripts/generate-voice-acks.mjs --catalog-file=/private/kova-voice-catalog.json --core`.
   This is read-only and requires no synthesis calls. Inspect the character count,
   check the account's remaining credits and approve a bounded character budget.
4. With the reviewed maximum set in KOVA_ACK_GENERATION_MAX_CHARACTERS, repeat the
   same command with `--generate`. The script checkpoints after each clip.
   Each new file must decode using ffmpeg and last between 0.2 and 5 seconds.
   Failures stop the batch; do not repeatedly retry a rejected provider request.
5. Repeat with `--verify` instead of `--generate` to verify all 300 files,
   hashes, selected voice fingerprints, model, text, decoded duration and
   per-voice manifests. Browsers load only the selected voice's manifest, not
   the full account inventory.
6. Preview without `--core` for the remaining account voices, review their
   separate budget, then generate and verify the full inventory. A fourth voice
   requires 400 total files, a fifth 500, and so on. The provider inventory is a
   snapshot; refresh and verify when the account changes.
7. Review the audio and public manifest before committing only the intended
   recording assets. Never commit the private catalog. Configure Azure with the
   reviewed catalog and Jessica as the default, through its private environment
   configuration. Deploy the matched image and catalog together only after CI,
   full recording verification and tier acceptance. Preserve the previous
   revision for rollback.

Free selects Jessica; Plus selects Jessica, Jarnathan and Lauren; Pro selects
every entry in the verified account catalog. The server continues to enforce
the authenticated tier and opaque catalog IDs. The operator sync assigns the
exact plan lists, without weakening the server's existing allowlist behavior.
An inaccessible or unsuitable voice, catalog overflow, unavailable credits or
failed synthesis blocks a claim of full account coverage; no voice is silently
truncated and no paid synthesis occurs in CI.
