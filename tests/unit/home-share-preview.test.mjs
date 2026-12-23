import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("home search and sharing descriptions agree with the public FAQ", () => {
  const route = readFileSync("src/routes/index.tsx", "utf8");
  const home = readFileSync("src/components/public/PublicWebsite.tsx", "utf8");
  const tagline = "Your AI assistant for everything.";
  for (const key of ["description", "og:description", "twitter:description"]) {
    const field = route.split(`"${key}"`)[1]?.split("}")[0];
    assert.ok(field?.includes(JSON.stringify(tagline)), key);
  }
  assert.ok(home.includes(tagline));
  assert.match(home, /<div data-nosnippet="">\s*\{WEBSITE_FAQ\.map/);
  const path = "/og/kova-share-v2.jpg";
  assert.equal(route.split("https://kovagpt.com" + path).length - 1, 2);
  const jpg = readFileSync("public" + path);
  assert.equal(jpg.readUInt16BE(0), 0xffd8);
  const frame = jpg.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(frame > 0);
  assert.equal(jpg.readUInt16BE(frame + 5), 630);
  assert.equal(jpg.readUInt16BE(frame + 7), 1200);
});
