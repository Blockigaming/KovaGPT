import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const engines = ["chromium", "webkit", "firefox", "chrome", "msedge"];
const profiles = [
  "composer-390",
  "320x700",
  "375x812",
  "390x844",
  "412x915",
  "430x932",
  "landscape-844x390",
];
const expected = new Set([
  "phone:original",
  ...["tablet-768x1024", "tablet-1024x768"].flatMap((size) =>
    ["light", "dark"].map((theme) => size + ":" + theme),
  ),
  "account-desktop:dark",
  "account-desktop:light",
  ...profiles.flatMap((size) =>
    ["light", "dark"].map((theme) => "phone-" + size + ":" + theme),
  ),
]);
for (const engine of engines) {
  const report = JSON.parse(
    readFileSync("test-results/sidebar-" + engine + "/result.json", "utf8"),
  );
  assert.equal(report.errors.length, 0);
  assert.equal(report.stats.expected, 21);
  for (const stat of ["unexpected", "skipped", "flaky"])
    assert.equal(report.stats[stat], 0);
  const covered = new Set();
  for (const suite of report.suites)
    for (const spec of suite.specs) {
      assert.equal(spec.ok, true);
      for (const t of spec.tests) {
        assert.equal(t.expectedStatus, "passed");
        assert.equal(t.results.length, 1);
        assert.equal(t.results[0].status, "passed");
        assert.equal(t.results[0].retry, 0);
        const original =
          spec.title ===
          "requested polish: phone sidebar leaves a chat preview and settings has touch navigation";
        covered.add(
          t.projectName +
            ":" +
            (original ? "original" : spec.title.split(" ").at(-1)),
        );
      }
    }
  assert.deepEqual(covered, expected);
  console.log(engine, "21 passed without skips or retries");
}
