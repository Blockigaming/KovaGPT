import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../src/routes/${path}`, import.meta.url), "utf8");

test("Team, Sites, Checkout and Download name themselves in the browser tab", () => {
  assert.match(read("team.tsx"), /title: "KovaGPT Business"/);
  assert.match(read("sites.tsx"), /title: "KovaGPT Sites"/);
  assert.match(read("subscribe.tsx"), /title: "KovaGPT Checkout"/);
  assert.match(read("download.tsx"), /title: "Download KovaGPT"/);
});

test("Team says 1 additional seat, not 1 additional seats", () => {
  assert.match(
    read("../components/TeamWorkspacePage.tsx"),
    /standard \+ premium - 1 === 1 \? "seat" : "seats"/,
  );
});
