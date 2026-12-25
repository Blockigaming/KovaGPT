import { verifyTraversal } from "./traverse.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { profiles, routes, themes } from "../matrix.mjs";
import { readerSettings, verifyReaderDisplay } from "./display.mjs";
import { verifyReaderSkip, verifySpeech } from "./speech.mjs";

// The reader job must publish its actual utterances for each page state.
// A green Playwright summary alone cannot verify the uploaded evidence.
export function verifyReaderReport(report, env = process.env) {
  const { KOVA_BUILD_SHA: sha, KOVA_READER: reader, PROFILE: profile, ENGINE, KOVA_CHANNEL } = env;
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.ok(Object.hasOwn(profiles, profile));
  const browser = KOVA_CHANNEL || ENGINE;
  const { text, contrast } = readerSettings(env);
  assert.ok(
    ["nvda/chrome", "nvda/msedge", "nvda/firefox", "orca/firefox"].includes(reader + "/" + browser),
  );
  const system = reader === "nvda" ? "win32" : "linux";
  const expected = new Map();
  for (const [index, route] of routes.entries())
    for (const theme of themes)
      for (const motion of ["reduce", "no-preference"]) {
        const title = [
          reader,
          browser,
          profile,
          index + 1,
          route,
          theme,
          motion,
          text,
          contrast,
        ].join(" ");
        expected.set(title, {
          sha,
          reader,
          system,
          route,
          theme,
          motion,
          profile,
          browser,
          text,
          contrast,
        });
      }
  assert.equal(expected.size, 200);
  assert.equal(report.stats.expected, expected.size);
  for (const key of ["skipped", "flaky", "unexpected"]) assert.equal(report.stats[key], 0);
  assert.deepEqual(report.errors, []);
  for (const spec of report.suites.flatMap((s) => s.specs)) {
    const identity = expected.get(spec.title);
    assert.ok(identity, "Unexpected or duplicate reader test " + spec.title);
    assert.equal(spec.tests.length, 1);
    const [test] = spec.tests;
    assert.equal(test.expectedStatus, "passed");
    assert.equal(test.status, "expected");
    assert.equal(test.results.length, 1);
    const [result] = test.results;
    assert.equal(result.status, "passed");
    const speech = result.attachments.filter((a) => a.name === "speech");
    assert.equal(speech.length, 1, "Expected one speech recording for " + spec.title);
    assert.equal(speech[0].contentType, "application/json");
    const evidence = JSON.parse(Buffer.from(speech[0].body, "base64").toString("utf8"));
    for (const [key, value] of Object.entries(identity))
      assert.equal(evidence[key], value, spec.title + " " + key);
    for (const field of ["beforeHeading", "beforeTraversal", "afterTraversal"])
      verifyReaderDisplay(evidence, evidence[field]);
    verifySpeech(evidence.headingSpeech, evidence.heading);
    verifySpeech(evidence.focusSpeech, evidence.focusName);
    assert.notEqual(evidence.nextName, evidence.focusName);
    verifySpeech(evidence.nextSpeech, evidence.nextName);
    assert.equal(evidence.reverseName, evidence.focusName);
    verifySpeech(evidence.reverseSpeech, evidence.reverseName);
    verifyReaderSkip(evidence);
    verifyTraversal(evidence.traversal);
    const [first, second] = evidence.traversal.controls;
    assert.equal(first.name, evidence.skip.resumeName);
    assert.deepEqual(first.speech, evidence.skip.resumeSpeech);
    assert.equal(second?.name, evidence.skip.resumeNextName);
    expected.delete(spec.title);
  }
  assert.deepEqual([...expected.keys()], [], "Missing screen reader evidence");
}

if (import.meta.main) verifyReaderReport(JSON.parse(readFileSync("reader.json", "utf8")));
