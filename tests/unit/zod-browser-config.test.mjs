import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The site's Content-Security-Policy has no 'unsafe-eval', so Zod must not
// try `new Function` in the browser: Firefox logs every refused try as an error.
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("the browser turns off Zod's eval check before the router is built", () => {
  const settings = read("src/lib/zod-browser-config.ts");
  assert.match(settings, /import \{ config \} from "zod";/);
  assert.match(
    settings,
    /if \(typeof window !== "undefined"\) config\(\{ jitless: true \}\);/,
    "only the browser changes; the server keeps compiled parsers",
  );
  const router = read("src/router.tsx");
  assert.match(router, /import \{ applyBrowserZodSettings \} from "\.\/lib\/zod-browser-config";/);
  const body = router.slice(router.indexOf("export const getRouter = () => {"));
  assert.ok(body.indexOf("applyBrowserZodSettings();") > 0, "getRouter applies the setting");
  assert.ok(
    body.indexOf("applyBrowserZodSettings();") < body.indexOf("createRouter("),
    "before the router (and any route loader) exists",
  );
});

test("the site's policy still forbids eval, so the setting is needed", () => {
  for (const path of ["src/server.ts", "src/start.ts"]) {
    const scriptSrc = read(path).match(/"script-src [^"]+"/)?.[0] ?? "";
    assert.ok(scriptSrc, `${path} sets script-src`);
    assert.doesNotMatch(scriptSrc, /unsafe-eval/);
  }
});

test("zod's jitless setting is a real option of the installed version", async () => {
  const zod = await import("zod");
  assert.equal(typeof zod.config, "function");
  const before = zod.config().jitless;
  assert.equal(zod.config({ jitless: true }).jitless, true);
  zod.config({ jitless: before });
});
