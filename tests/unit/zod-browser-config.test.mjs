import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

// The site's Content-Security-Policy has no 'unsafe-eval', so Zod must not
// try `new Function` in the browser: Firefox logs every refused try as an error.
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const rootRoute = read("src/routes/__root.tsx");
const bootstrap = rootRoute.match(/const ZOD_JITLESS_BOOTSTRAP = `([^`]+)`;/)?.[1];

// Runs the page's script (if any) in a fresh process, then loads Zod and builds
// and uses a schema, counting every `new Function` Zod makes along the way.
function loadZodAfter(script) {
  const program = `
    let calls = 0;
    globalThis.Function = new Proxy(globalThis.Function, {
      construct(target, args) { calls++; return Reflect.construct(target, args); },
    });
    (0, eval)(${JSON.stringify(script)});
    const z = await import("zod");
    const schema = z.object({ a: z.string() });
    const parses = schema.safeParse({ a: "x" }).success && !schema.safeParse({}).success;
    console.log(JSON.stringify({ calls, parses, jitless: z.config().jitless === true }));
  `;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", program], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim());
}

test("the page sets Zod's browser setting in <head>, before any app script loads", () => {
  assert.ok(bootstrap, "__root.tsx defines ZOD_JITLESS_BOOTSTRAP");
  const head = rootRoute.slice(rootRoute.indexOf("<head>"), rootRoute.indexOf("</head>"));
  assert.match(head, /<ScriptOnce>\{ZOD_JITLESS_BOOTSTRAP\}<\/ScriptOnce>/);
  assert.ok(
    rootRoute.indexOf("{ZOD_JITLESS_BOOTSTRAP}") < rootRoute.indexOf("<Scripts />"),
    "the app's module scripts come after it",
  );
});

test("with the page's script, Zod never calls new Function and still parses", () => {
  assert.deepEqual(loadZodAfter(bootstrap), { calls: 0, parses: true, jitless: true });
});

test("without it, the installed Zod does call new Function (so the script is needed)", () => {
  const result = loadZodAfter("");
  assert.ok(result.calls > 0, "Zod probes eval on its own");
  assert.equal(result.parses, true);
  assert.equal(result.jitless, false);
});

test("the site's policy still forbids eval", () => {
  for (const path of ["src/server.ts", "src/start.ts"]) {
    const scriptSrc = read(path).match(/"script-src [^"]+"/)?.[0] ?? "";
    assert.ok(scriptSrc, `${path} sets script-src`);
    assert.doesNotMatch(scriptSrc, /unsafe-eval/);
  }
});
