import { test } from "node:test";
import assert from "node:assert/strict";
import { decision, preferences, execute, validate, plan, names } from "../computer-policy.mjs";
import { readFileSync } from "node:fs";
for (const platform of ["win32", "darwin"]) {
  test(platform + " permissions default to ask and apply by action", () => {
    for (const arg of Object.keys(names(platform))) {
      const a = { kind: "open", arg };
      assert.equal(decision(a, preferences(null, platform)), "ask");
      for (const value of ["allow", "block", "ask"])
        assert.equal(
          decision(
            a,
            preferences({ mode: "custom", choices: { ["open:" + arg]: value } }, platform),
          ),
          value,
        );
    }
    assert.equal(
      decision(
        { kind: "draft" },
        preferences(
          {
            mode: "custom",
            choices: { "open:editor": "block", draft: "allow" },
          },
          platform,
        ),
      ),
      "block",
    );
    assert.equal(decision({ kind: "press", arg: "Send" }, { mode: "always" }), "ask");
    assert.equal(decision({ kind: "press", arg: "Back" }, { mode: "always" }), "allow");
    assert.equal(decision({ kind: "draft" }, preferences({ mode: "always" }, platform)), "allow");
  });
  test(platform + " rejects unsupported plans before execution", () => {
    for (const bad of [
      [],
      [{ open: "constructor" }],
      [{ open: "cmd.exe" }],
      [{ open: "files", arg: "xx" }],
      [{ press: "Save" }],
      [{ draft: "a\0b" }],
      [{ shell: "test" }],
      Array(7).fill({ open: "files" }),
    ])
      assert.throws(() => validate(bad, platform, false));
    assert.throws(() => validate([{ press: "Back" }, { open: "files" }], platform, true));
    assert.equal(
      validate([{ open: "files" }, { draft: "Hi" }, { press: "Zoom in" }], platform, true).length,
      3,
    );
  });
}
test("decline and stop prevent further actions", async () => {
  const a = [{ kind: "draft" }, { kind: "open" }],
    c = new AbortController();
  let calls = 0;
  assert.equal(
    await execute(
      a,
      () => false,
      () => calls++,
      c.signal,
    ),
    0,
  );
  await assert.rejects(
    execute(
      a,
      () => {
        c.abort();
        return true;
      },
      () => calls++,
      c.signal,
    ),
  );
  assert.equal(calls, 0);
});
const frames =
  "data: " +
  JSON.stringify({ choices: [{ delta: { content: '[{"open":"files"}]' } }] }) +
  "\n\ndata: [DONE]\n\n";
const headers = {
  "x-kova-computer-use": "v1",
  "content-type": "text/event-stream",
};
test("only complete approved responses from standard temporary chat are executable", async () => {
  const result = await plan(
    async (url, init) => {
      assert.equal(url, "https://kovagpt.com/api/chat");
      assert.equal(init.redirect, "error");
      const body = JSON.parse(init.body);
      assert.equal(body.temporaryContext, "clean");
      assert.equal(body.mode, "instant");
      assert.equal(body.messages[0].attachments, undefined);
      assert.equal(body.plan, undefined);
      return new Response(frames, { headers });
    },
    "Open files",
    "darwin",
  );
  assert.equal(result[0].arg, "files");
  for (const response of [
    new Response(frames),
    new Response(
      frames.replace(
        "data: [DONE]",
        'data: {"kind":"error","code":"accounting_finalize_failed"}\n\ndata: [DONE]',
      ),
      { headers },
    ),
    new Response(frames.replace("[DONE]", ""), { headers }),
    ...[401, 403, 429, 503].map((status) => new Response(frames, { status, headers })),
  ])
    await assert.rejects(plan(async () => response, "Open files", "win32"));
});
test("server checks effective seats before generation and only marks the metered stream", () => {
  const code = readFileSync(new URL("../../src/routes/api/chat.ts", import.meta.url), "utf8");
  const indexes = [
    "getCallerTier(auth)",
    'callerTier !== "plus" && callerTier !== "pro"',
    "acquireGeneration({",
    '"X-Kova-Computer-Use": "v1"',
  ].map((x) => code.indexOf(x));
  assert.ok(indexes.every((v, i) => v >= 0 && (!i || v > indexes[i - 1])));
  assert.match(code, /!computerUse && email === OWNER_EMAIL/);
});
for (const platform of ["win32", "darwin"]) {
  test(platform + " scoped text, checkbox and scrolling controls", () => {
    const actions = [
      { fill: { field: "Title", text: "Weekly update" } },
      { toggle: "Word wrap" },
      { scroll: "down" },
      { press: "Preview" },
    ];
    assert.throws(() => validate(actions, platform, false));
    const plan = validate(actions, platform, true);
    assert.deepEqual(plan[0], { kind: "fill", arg: "Title", text: "Weekly update" });
    for (const action of plan.slice(0, 2))
      assert.equal(decision(action, { mode: "always" }), "ask");
    assert.equal(
      decision(plan[2], preferences({ mode: "custom", choices: { scroll: "block" } }, platform)),
      "block",
    );
    for (const invalid of [
      { fill: { field: "Password", text: "test" } },
      { fill: { field: "Name", text: "a\nb" } },
      { toggle: "" },
      { scroll: "sideways" },
      { fill: { field: "Title", text: "x", extra: true } },
    ])
      assert.throws(() => validate([invalid], platform, true));
  });
}
