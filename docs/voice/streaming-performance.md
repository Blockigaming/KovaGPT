# Voice streaming, acknowledgments and latency

Live (hands-free) Voice speaks while the Kova reply is still being generated. Saved-message Read aloud and
the existing `live-reply` path are unchanged and remain the fallback.

## Flow

1. The browser sends the chat request exactly as before (same model, reasoning effort, plan limits).
2. While the eligible model streams, `relayEligibleVoiceChat` cuts the text into speakable segments
   (`speech-segmenter.mjs`: first cut at the earliest clause, then whole sentences; punctuation stays in
   the text so the TTS model can pause and intone; markdown and code are not spoken) and emits a
   `voice_segment` SSE event for each, signed with an HMAC receipt.
3. The browser (`streaming-playback.mjs`) POSTs each segment to `/api/speech` (`mode: "live-segment"`),
   up to three in parallel, and appends the returned audio, in order, to one gapless Web Audio
   timeline (24 kHz PCM for live segments; the MP3 `MediaSource` sink only where Web Audio is missing).
4. When the reply is saved, the existing whole-reply receipt flow completes unchanged. If nothing was
   spoken (no speakable text, or streaming failed before audio), the old `live-reply` path plays instead.

## What is preserved

| Property                              | How                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication                        | Same `requireVerifiedUser`, origin check and principal revalidation on every segment.                                                                                                                                                                                                                                                                                                                     |
| Model provenance                      | A segment receipt (`v: 2`, keys `c,h,i,m,n,o,p,v`) binds owner, chat, reply ID, segment index, exact text digest, provider and model. It is signed only by the chat route for an allowlisted model (`KOVA_VOICE_OPENAI_MODELS_JSON`, approved hosted models) and cannot be accepted as a whole-reply receipt, nor the reverse. Tampered text, another reply, another index or an unlisted model gets 403. |
| Moderation / output authorization     | Only text relayed from the authenticated, already-moderated chat stream is signed. The speech route never accepts unsigned text in this mode.                                                                                                                                                                                                                                                             |
| Usage accounting                      | Plan daily voice quota (`enforceQuota(..., "voice", ...)`) and the three paid-provider rate buckets are charged **once per reply**, even when segments arrive in parallel (per-turn admission ledger). A different reply is a new charge. A denied reply stays denied.                                                                                                                                    |
| Abuse limits                          | Max 48 segments, 1000 characters per segment, 4000 per reply; replaying a segment index is 409; ledger is bounded and expires after 10 minutes.                                                                                                                                                                                                                                                           |
| Model and effort                      | The selected model is never changed. A live spoken turn uses that model's Lite (instant) effort so the first words arrive in a conversational window; typed chat and saved Read aloud are unchanged. Client hints (`search`, `reasoning`) only select which acknowledgment may play.                                                                                                                      |
| Plan entitlements and voice selection | Free: five voices; Plus: fifteen; Pro: all verified ElevenLabs-provided voices. Personal voices are permanently excluded.                                                                                                                                                                                                                                                                                 |

Multi-replica note: the ledger is per instance. A reply whose segments hit two replicas can be charged
twice (conservative, never free). Sticky sessions or a shared ledger would remove this; not needed for
correctness.

## Speech models

`/api/speech` live segments use `KOVA_VOICE_STREAM_TTS_MODEL`, allowlisted to `eleven_flash_v2_5`
(default) or `eleven_v4_turbo` (`STREAM_TTS_MODEL_IDS`). Catalog voices keep their own models; adding
the streaming allowlist does not change what a catalog entry may select.

Evaluation (from ElevenLabs' published material, September 2026; not measured on our account):

| Model                                   | Median inference                  | Notes                                                                             |
| --------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------- |
| Eleven v4 Turbo (`eleven_v4_turbo`)     | ~100 ms (~150 ms to first speech) | Most expressive low-latency option; audio tags; bidirectional streaming.          |
| Eleven Flash v2.5 (`eleven_flash_v2_5`) | ~75 ms                            | Lowest latency, less expressive. Current default; already used by direct speech.  |
| Eleven v3 Conversational                | ~280 ms                           | Expressive, slower. Its API model ID was not confirmed, so it is not allowlisted. |

**Eleven v4 Turbo is confirmed working on our existing subscription** (owner-confirmed; no plan change). Set
`voiceStreamTtsModel=eleven_v4_turbo` in the production parameters (maps to `KOVA_VOICE_STREAM_TTS_MODEL`) to use it;
leave it empty for Flash v2.5.

Each segment is sent with the previous segment as `previous_text` so intonation continues across cuts.

## Acknowledgments

The phrase library contains 259 candidates; the recording bank selects 100 per voice:
34 search, 33 reasoning and 33 general delay acknowledgments. All selected transitions
are complete delay utterances, so an unfinished connective cannot be joined to an unrelated answer. Search clips require an actual running search/source activity.
Source attribution such as “According to [source]” is generated within the signed answer using
the evidence available to the model, not spliced into it. When a prerecorded clip actually begins
playing, its exact text is recorded in the Voice session transcript and the corresponding saved
assistant message's display metadata. The original answer remains unchanged for receipt verification,
read-aloud authorization and future model context. Missing or unplayed clips are not transcribed. Clips are chosen within
the selected voice, never across voices. The original nine files are retained until the owner
generates the expanded catalog. Only the three original clips are preloaded per voice; each turn
tries at most two fresh alternatives and then the original same-voice clip, preventing a burst of
requests when new assets are missing. The client discovers the static asset manifest and rotates only recorded alternatives with ElevenLabs provenance; while that inventory loads, the original same-voice clip is used. If the inventory download is lost to the network or the server briefly fails, it is asked for again on a later turn; a voice with no inventory of its own falls back once to the shared one. The full bank requires 750 recordings for Free, 2250 for Plus, and 150 per Pro voice (100 delay clips and 50 exact response openings). See the [recording-bank operator sequence](recording-bank.md).

Run the generator in an authorized environment with the existing catalog configured. Preview first;
it makes no provider calls. The printed character count covers all missing or unverified clips.

```sh
node scripts/generate-voice-acks.mjs --voice=jessica --limit=30
# Only after reviewing the preview and authorizing the character budget:
KOVA_ACK_GENERATION_MAX_CHARACTERS=<reviewed-count> node scripts/generate-voice-acks.mjs --voice=jessica --limit=30 --generate
```

Set ELEVENLABS_API_KEY through the existing secure environment, never a committed file. The generator
uses only ElevenLabs, records model, phrase, voice fingerprint and MP3 SHA-256, and skips matching
previously generated assets. Commit the resulting files and manifest to the PR. The nine legacy MP3s
have only length/duration metadata; their origin cannot be independently certified from that manifest.
Policy (`acknowledgments.mjs`):

- Search/tool or reasoning delay: clip due after 1200 ms from transcript commitment.
- Unknown reason: 1500 ms. When the first signed segment is already synthesizing, delay feedback
  until 2200 ms so a normal reply has a chance to arrive first.
- At most one per turn, and never for a direct answer (greetings, the time or date, arithmetic,
  very short questions). An acknowledgment that has started
  plays naturally to completion before generated speech, including the whole-reply fallback.
  Both audio paths retain ordered playback. User-initiated interruption still stops playback.
  Chat request ownership remains valid while acknowledgment or reply audio plays.

## Experience

Realtime Scribe ends a turn with Scribe v3 Live turn prediction (`commit_strategy=turn_prediction`,
`end_of_turn_threshold=0.8`, 1.2 s silence fallback for mid-sentence pauses), so a finished question
commits from what was said rather than after a fixed pause. If the provider refuses turn prediction
as an invalid request before the session starts, the page switches once to Scribe v2 silence
endpointing at 0.45 s. A quota, sign-in, terms or rate error, or a lost connection, keeps turn
prediction for the next turn.
Physical-device testing must check that normal pauses are not cut short. The first complete spoken
sentence can be emitted at three characters rather than twenty, while the minimum opening-clause
length remains twenty. Static acknowledgment warmup runs alongside microphone startup, not on the
reply's critical path. These are configuration/implementation changes, not measured live latency.

- One glow stays visible through connecting, listening, thinking, searching and speaking (breathing while
  not audio-driven, audio-reactive while listening and speaking).
- No visible "Starting Voice…", "Kova is speaking…" or "Resume" text. Status is still announced via a
  polite live region; errors stay visible; a small icon-only "Resume Voice" button appears only when paused.
- After the reply finishes, listening resumes automatically.
- Barge-in: while Kova speaks, the microphone (echo-cancelled) is compared with Kova's own output level
  (`barge-in.mjs`); sustained speech clearly above it stops playback and cancels the owned chat request,
  then starts listening using the already-authorized microphone stream. Whole-reply playback also
  supports barge-in. A cancelled turn cannot restart playback or cancel the next turn.

## Latency measurement

The browser keeps timing measurements in memory. They contain no transcript, audio, account data or voice fingerprint.

- `firstFeedback` measures time to any audio, including a waiting clip.
- `firstSubstantive` measures reply onset and can include a prerecorded opening.
- `firstGenerated` estimates time from the last detected microphone speech to the first non-silent generated sample scheduled for playback. This includes device output latency when reported. If a recording plays first, the measurement includes the full wait behind it.
- `speechModel` records the recognized model returned by the speech server for that generated segment. Account settings alone do not establish the model used.
- `interrupt` measures how long playback takes to stop after the user starts speaking over Kova.

For an isolated staging check, read `window.__kovaVoiceLatency.currentTurn()` in the browser console after each reply. The server model and generated playback estimate stay out of the composer, even with older timing links. A missing endpoint, unsupported sink, or fallback without a measured onset leaves the generated estimate unavailable. Count these turns separately. Never treat an unavailable estimate as a pass. Compare with real speaker and microphone recordings before accepting live responsiveness.

Use `window.__kovaVoiceLatency.generatedStats()` for the most recent 200 submitted turns.
It reports the measured mean, p95, maximum and counts below and at or above 500 ms. Turns
with no measured endpoint or generated output are included in `unmeasured`. A turn in progress
stays unmeasured until the first generated audio is scheduled. A failure before transcription
cannot reach this tracker and must be counted separately in a first-question test.

Use `window.__kovaVoiceLatency.summary().firstGenerated` for count, p50 and p95 in the recent event log. Check individual results for misses. The benchmark script uses simulated model and synthesis delays.

## Known limits

- Live Voice plays through a Web Audio segment sink (`webaudio-sink.mjs`) in every browser that has
  Web Audio, which also covers iOS Safari (no MP3 `MediaSource`): the AudioContext is unlocked inside
  the mic/voice tap. Signed live segments negotiate raw 24 kHz PCM and
  schedule an initial 40 ms block followed by 80 ms blocks without waiting for compressed segment completion. Cached acknowledgments
  and older MP3 responses remain supported in the same ordered queue. The per-instance speech handler
  is reused so signed segments share reply admission instead of recharging quota. No production
  latency or provider-format compatibility has been measured on a physical iOS device yet.
- Barge-in thresholds are conservative and untested on physical speakers/headsets here.
- Web Audio estimates onset from the first sample above the speech threshold and the device's
  reported output latency. After a waiting clip, the reply must also reach the playback boundary.
  Older sinks use a clip-duration estimate. A physical microphone test is still needed to confirm
  what listeners hear.

A verified response starter is an exact prefix of the signed first segment, not a waiting phrase. Normally the rest of the first sentence streams as PCM right after the recording on the same Web Audio timeline (see below); where only MP3 is available, both pieces are fully buffered and decoded before they play as one. The cached starter must match the voice fingerprint and live streaming model the speech server reports; otherwise the original segment is synthesized intact. The text, authorization, admission and saved reply remain unchanged. Real audio listening is a separate release requirement.

## Sub-half-second path

The live target is less than 500 ms from the end of speech to the first generated words.
Free v4 and paid v4 Turbo turns that can still meet the target stream the full signed text
when a long recording would consume the remaining time. Delayed turns can still use a matching
opening. A recording alone cannot satisfy the generated speech target.

The voice browser tests run separately from simultaneous rendering tests on the same CI runner.
They use the checked-in opening recordings and simulated microphone, chat and speech services.
Each measured direct or starter turn must take less than 500 ms in total and less than 200 ms
of browser time. Deliberately delayed replies exercise waiting behavior separately. Report the
live provider measurements separately, including any missed turns and the maximum. A waiting
clip never counts. For openings, also report when the generated continuation starts.

Each spoken turn is classified in the browser (`opening-plan.mjs`, `planVoiceOpening`):

| Kind      | Examples                                                                          | What plays first                                                                 |
| --------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `direct`  | greetings, small talk ("How are you?"), "what time is it", arithmetic, short asks | The answer itself. No waiting clip, even if it is slow.                          |
| `starter` | explanations, why/how, comparisons, advice, yes/no + reason                       | A fitting opening, streamed with the answer or joined from a matching recording. |
| `search`  | current events, scores, prices, places nearby, products (not settled history)     | The answer; a search clip only if a search really runs and the answer is late.   |
| `wait`    | connector work (my mail, my calendar), long writing tasks, turns no opening fits  | A random, fitting waiting clip if the answer is late.                            |

Server side (`/api/chat`, voice turns only):

- The user's own current time or date is answered from the server clock in the browser-reported time
  zone (`fast-path.mjs`), with no model call, search or reasoning.
- Connector tool planning runs only when the request needs a connector (`voiceNeedsConnectorTools`). Calendar words ("calendar", "meeting", "appointment") count with the user's own "my", a request to act, or, outside a question about the past, "I", "any", a near day or "with" someone, so "the first meeting of the Continental Congress" and "Explain the Mayan calendar to me" answer at once. "Outlook" counts only as the app's name. A request to remind, invite or send to someone counts however politely it is asked ("Can you remind me about the game tonight?", "Send Sam the score"). So does a question about the user's own classes, homework, plans or new messages ("What's my next class?", "Do I have anything after school?", "Any new messages?"); such a turn may get a waiting clip, never a forced opening, even when it asks for a time ("What time is my practice?").
  Words that are often about school or the world ("events", "notes", "teams", "linear") count only
  with the user's own "my" or "our", or as a request to act ("Send a message to Sam").
- Settled topics ("Tell me about the American Revolution", "Who was George Washington?") are answered
  without optional web research (`voiceShouldResearch`), and so are questions like "How did the
  Revolutionary War start?" or "What is DNA?". A war, attack or crisis of the past ("the War of
  1812") is history, not news. Anything current, local, a fact that changes ("Who is the CEO of
  Nvidia?", a store's hours, a price; not "Who is Zeus?" or "When is Christmas?"), a current
  season, playoff or game ("When is the next Patriots game?") or a numbered product ("GTA 6", but
  not "Article 1") still researches. "Open", "hours", "last" and product names that are also
  everyday words or names ("Windows", "Claude") count only outside a question about the past, so
  "Who was the last king of France?" and "Who was Claude Monet?" do not research. Questions about
  how the world works ("Where do penguins live?", "What causes weather?", "What is a stock?", "How
  does an election work?") answer at once even though "live", "weather", "stock" or "election"
  would research in a question about today; they still research when they name a time ("today",
  "this week", "now"), a current topic or product, or ask how something stands now ("How is the
  weather?", "Why is the stock market down?", "Why do stocks keep falling?", "Why does gas cost so
  much these days?"). A battle of the past is history too ("Who won the Battle of Saratoga?").
  Telling Kova how you feel ("I'm sad today", "I had a bad day") never waits on a search, even
  though "today" would start one in a question; a question said as a statement ("I was wondering if
  it will snow tomorrow") is judged like any question. Traffic, a road, line or store that may be
  closed or busy now, who owns something, the team someone plays for, someone's wealth and the date
  of a yearly event ("When is the Boston Marathon?") still research. "Where did Lincoln live?" is
  history, not a live stream. A question about the user's own schedule or reminders ("Do I have any
  meetings tomorrow?", "Remind me to study tomorrow") comes from their apps and is never sent to web
  search, unless it also asks about the weather, prices or news.
  The browser plans its opening by the same rule.
- Optional auto research is capped at 4 s (`VOICE_AUTO_RESEARCH_TIMEOUT_MS`); an explicit search keeps
  its normal limit.
- Lite effort of the selected model (see the table above).

### Recorded openings joined to the live answer

For a `starter` turn the browser picks one of the 50 recorded openings for the voice (only ones whose
verified recording is in the manifest and whose file has not failed to load or match on this page; a
download lost to the network is tried again next turn), avoiding the last 15 heard (when every fitting one was heard
that recently, only the last three are avoided), and sends its id as
`X-Kova-Voice-Opening`. The chat route honors it only for a reply that is relayed as signed voice
segments: it emits the opening as the first answer text, tells the model the reply already began with
those exact words, and tidies the model's first words (`continueOpening`) so nothing is repeated. The
stored, displayed and spoken reply is one continuous answer that starts with the opening. A reply that says
nothing after the opening gets no signed voice segments or receipt, and the browser treats it as no
answer rather than speaking the opening alone.

The browser starts the recording at one of three points (`commitAt`):

- `begin`: immediately at end of speech, when the speech server's voice and model match the recording,
  the server honored an opening for this chat model in the last day on this device (in any chat, and
  remembered across reloads; a temporary chat, a custom Kova or a skill never plans one, and a refusal forgets the model),
  and none of the last three turns would leave more than 500 ms of pause between the recording and
  the rest of the sentence. With no turns measured yet it starts at once, so the first explanation in a
  new chat or after a reload is not held back waiting for the server. A short pause after an opening
  such as "Here's why:" sounds like thinking; when two of the last four early starts paused longer than
  500 ms, the device waits for the server instead.
- `stream`: when the first answer text confirms the opening (the default once the speech server has
  reported that it uses the recording's voice and model).
- `segment`: when the first sentence's speech request is answered (used before the speech server has
  confirmed the recording's voice and model on this device, and after rough joins).

The first sentence's remainder is synthesized with the opening as `previous_text`, streamed as 24 kHz
PCM, and scheduled on the same Web Audio timeline. The recording's trailing silence and the
continuation's leading silence are trimmed to 20 ms each. The opening keeps up to 10 ms of leading padding before its first audible sample. The recording is decoded and trimmed as soon
as it is chosen, so starting it costs no decode on the way to the first word. The gap between them is measured on every
join (`openingGap`); when two of the last four joins left more than 100 ms of silence, the device
falls back to later commit points and finally to waiting clips until joins are smooth again. If the
answer does not start with the planned opening and nothing has played yet, the opening is dropped and
the answer plays as normal. If the recording itself fails to play, the whole first sentence is spoken
instead, so no words are lost. Yes-or-no, advice, safety and plain-fact questions only get openings
that don't hedge (never "It depends on" or "Generally speaking,"). A request for a recommendation
("What should I eat for dinner?", "What's the best laptop for school?") counts as advice, so it never
opens with an explanation such as "So, basically,". A request for names, ideas or a list ("What are
some good books?", "What's a good name for a dog?") gets no forced opening, and neither does an
opinion ("What do you think about cats?") or "What did you say?". A who-question
("Who wrote the Declaration?") opens only with "In short," or "The short answer is", and a
why-question about the user's own situation ("Why does my stomach hurt?") never opens with "Here's
why:" or "The reason is", since Kova cannot know one definite cause. The time or date somewhere
else (also "Is it night in Tokyo?", "How long until midnight?" or a time zone), a percentage, Kova's own favorite things, small talk ("What's going on?") and questions about
Kova itself ("What can you do?", "Who made you?") are answered directly.

### Waiting clips

Clips are picked at random from the recordings that fit the reason, excluding the last eight heard for
that voice (fewer when a voice has few recordings). If every fitting clip was heard recently, no clip
plays rather than repeating one. A clip that is missing is skipped for the rest of the page; a
download lost to the network is tried again on a later turn.

### First turn

The browser prepares the audio processor while the account capability check runs. Only after
authorization can it request the microphone. If the processor is still downloading when the
microphone opens, a temporary audio analyser keeps the incoming samples in memory. The processor
resamples them in order before continuing with live input. The browser keeps the original
speech timing when those samples arrive together. While waiting for the token and transcription
session, it buffers 40 ms frames for up to eight seconds. A connection
failure before the session starts can hand the same frames to recorded transcription. The
microphone stays open until the question ends, and the browser can still stream the signed
answer. This slower recovery path requires a silence interval and cannot meet a 500 ms
deadline. An explicit policy or quota refusal prevents recovery. Closing Voice discards
buffered audio. Speech before microphone permission is granted is unavailable.

Opening Voice starts loading the code the first spoken turn runs (the request builder, personality
and voice reply settings, and the sign-in client) while the microphone starts, so the first turn
does not wait on several downloads in a row after it is spoken.

### Prompt order

The lines that change on every spoken turn (the chosen opening and, only when the question needs
it, the current UTC time) are added after the memory, project, workspace and tool blocks. The
provider can then reuse its cached copy of everything before them, which keeps the first token fast
on long chats. The current time is added only for questions about the time somewhere or how long
until a time, because a line that changes every minute would stop that reuse.

### Measuring

The clock starts at the end of the last loud 10 ms of microphone audio. Web Audio estimates
when a sample will play by including the scheduling lead and the reported output latency.
It uses base latency when the browser omits output latency. This estimate cannot establish
when sound physically left the speaker. `window.__kovaVoiceLatency.summary()` reports all
turns. Pass `"direct"`, `"starter"`, `"search"` or `"wait"` to filter by question type.
Per-turn stages include `endpoint` (last speech to commit), `firstSegment`, `firstAudioBytes`,
`opening`, `continuation` and `openingGap`. The chat route logs
`[chat] preflight stage` durations, which show where server time goes before the model starts.
