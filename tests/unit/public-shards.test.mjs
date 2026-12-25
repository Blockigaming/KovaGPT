import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "js-yaml";
import { textSizes } from "../../scripts/public-qa/matrix.mjs";
import { joinReports, joinTarget } from "../../scripts/public-qa/join-shards.mjs";
import { verifyHandoff } from "../../scripts/public-qa/handoffs.mjs";

test("all four shards are required and failures survive joining", () => {
  const parts = Array.from({ length: 4 }, (_, i) => ({
    config: { shard: { current: i + 1, total: 4 } },
    stats: { expected: 50, skipped: 0, unexpected: 0, flaky: 0 },
    suites: [{ specs: [{ title: String(i) }] }],
    errors: [],
  }));
  assert.throws(() => joinReports(parts.slice(1)));
  assert.throws(() => joinReports(parts.with(2, parts[1])));
  parts[2].stats.unexpected++;
  parts[3].errors.push({ message: "broken fixture" });
  const result = joinReports(parts);
  assert.equal(result.stats.expected, 200);
  assert.equal(result.stats.unexpected, 1);
  assert.equal(result.suites.length, 4);
  assert.deepEqual(result.errors, parts[3].errors);
});

test("One sparse target job downloads exactly its own parts and retains every original receipt", () => {
  const { jobs } = load(readFileSync(".github/workflows/public-50-interactions.yml", "utf8"));
  const job = jobs.interactive;
  const { steps } = job;
  const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@")).with;
  assert.equal(checkout["fetch-depth"], 1);
  assert.equal(checkout["sparse-checkout-cone-mode"], false);
  assert.deepEqual(checkout["sparse-checkout"].trim().split("\n"), [
    "docs/public-destination-review.md",
    "scripts/public-qa",
    "src/lib/public-website-footer.mjs",
  ]);
  const setup = steps.find((step) => step.uses?.startsWith("actions/setup-node@")).with;
  assert.equal(setup["package-manager-cache"], false);
  assert.equal(job.container, undefined);
  assert.ok(!steps.some((step) => step.run?.includes("npm ci")));
  const downloads = steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
  assert.equal(downloads.length, 1);
  const raw = jobs.part1.steps.find((step) => step.with?.name?.startsWith("shard-")).with;
  assert.deepEqual(downloads[0].with, {
    pattern: raw.name.replace("${{ matrix.text }}-${{ matrix.part }}", "*"),
    path: "parts",
    "merge-multiple": false,
  });
  const command = steps.find((step) => step.run?.includes("coverage.mjs")).run;
  assert.ok(steps.some((step) => step.run === "node scripts/public-qa/join-shards.mjs"));
  assert.ok(command.includes("for size in " + textSizes.join(" ") + "; do"));
  assert.ok(command.includes('cd "joined/$size"'));
  assert.ok(
    command.includes(
      'TEXT_SIZE="$size" node "$GITHUB_WORKSPACE/scripts/public-qa/coverage.mjs" collect',
    ),
  );
  assert.ok(command.includes('exit "$failed"'));
  const uploads = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(uploads.length, 5);
  const base = raw.name.slice("shard-".length).split("-${{ matrix.text }}")[0];
  for (const size of textSizes) {
    const receipt = uploads.find((step) => step.with.path === "joined/" + size + "/receipt.json");
    assert.equal(
      receipt.with.name,
      base.replace("${{ env.MODE }}", "controls-${{ env.MODE }}") + "-" + size,
    );
    assert.equal(receipt.with["retention-days"], 45);
    assert.equal(receipt.with["if-no-files-found"], "error");
    assert.equal(receipt.with.overwrite, true);
    assert.equal(receipt.if, "${{ !cancelled() }}");
  }
  const details = uploads.find((step) => step.with.path === "details.tgz").with;
  assert.equal(details.name, base.replace("${{ env.MODE }}", "details-${{ env.MODE }}"));
  assert.equal(details["retention-days"], 7);
  assert.ok(
    steps.some(
      (step) => step.run?.includes("tar -czf details.tgz") && step.run.endsWith("parts joined"),
    ),
  );
});

test("Target joins isolate all 16 reports, reject wrong parts and preserve unaffected sizes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "public-shards-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parts = join(root, "parts");
  const env = { MODE: "chromium_standard", TARGET: "phone390-125", KOVA_FULL_EDGE: "true" };
  const shard = (size, part) =>
    join(parts, "shard-edge-chromium_standard-phone390-125-" + size + "-" + part);
  for (const size of textSizes)
    for (const part of [1, 2, 3, 4]) {
      const dir = shard(size, part);
      mkdirSync(join(dir, "public-interactions"), { recursive: true });
      writeFileSync(
        join(dir, "public-interactions", part + ".json"),
        JSON.stringify({ size, part }),
      );
      writeFileSync(
        join(dir, "control-results.json"),
        JSON.stringify({
          config: { shard: { current: part, total: 4 } },
          stats: { expected: 50, skipped: 0, unexpected: 0, flaky: 0 },
          suites: [{ size, part }],
          errors: [],
        }),
      );
    }
  const read = (folder, size, file) =>
    JSON.parse(readFileSync(join(root, folder, String(size), file), "utf8"));
  joinTarget(parts, join(root, "joined"), env);
  assert.deepEqual(readdirSync(join(root, "joined")).sort(), textSizes.map(String));
  for (const size of textSizes) {
    const report = read("joined", size, "control-results.json");
    assert.equal(report.stats.expected, 200);
    assert.deepEqual(
      report.suites,
      [1, 2, 3, 4].map((part) => ({ size, part })),
    );
    for (const part of [1, 2, 3, 4])
      assert.deepEqual(read("joined", size, "public-interactions/" + part + ".json"), {
        size,
        part,
      });
  }
  assert.throws(
    () => joinTarget(parts, join(root, "brand"), { ...env, KOVA_FULL_EDGE: "false" }),
    AggregateError,
  );
  mkdirSync(shard(250, 1));
  assert.throws(() => joinTarget(parts, join(root, "extra"), env), AggregateError);
  rmSync(shard(250, 1), { recursive: true });
  writeFileSync(join(shard(125, 2), "public-interactions", "1.json"), "{}");
  assert.throws(() => joinTarget(parts, join(root, "duplicate"), env), AggregateError);
  rmSync(shard(125, 2), { recursive: true });
  assert.throws(() => joinTarget(parts, join(root, "missing"), env), AggregateError);
  assert.throws(() => read("missing", 125, "control-results.json"), { code: "ENOENT" });
  for (const size of [100, 150, 200])
    assert.deepEqual(
      read("missing", size, "control-results.json"),
      read("joined", size, "control-results.json"),
    );
});

test("a sample download must match its selected preset, filename and local asset", () => {
  for (const selected of ["Origami", "Watercolor", "Interior design"]) {
    const slug = selected.toLowerCase().replaceAll(" ", "-");
    const href = "http://127.0.0.1:4189/assets/" + slug + "-BjYnqa8_.jpg";
    const intent = {
      trusted: true,
      onTarget: true,
      blocked: true,
      input: "mouse",
      href,
      selected,
      filename: "kova-" + slug + ".jpg",
      download: true,
    };
    verifyHandoff(intent, href, "mouse");
    assert.throws(() => verifyHandoff({ ...intent, selected: "Different" }, href, "mouse"));
    const wrong = href.replace(slug, "unknown");
    assert.throws(() => verifyHandoff({ ...intent, href: wrong }, wrong, "mouse"));
  }
});

test("Edge runs every full Chrome control configuration independently", async () => {
  const jobs = load(readFileSync(".github/workflows/public-50-browser.yml", "utf8")).jobs;
  for (const motion of ["standard", "reduced"])
    for (const suffix of ["", "_pinch_a", "_pinch_b"]) {
      const key = motion + suffix;
      const expected = jobs["chromium_" + key];
      const edge = jobs["edge_" + key];
      assert.equal(edge.uses, expected.uses);
      assert.deepEqual(edge.with, { ...expected.with, edge: true });
      assert.ok(jobs["interaction-coverage"].needs.includes("edge_" + key));
    }
});

test("the image metric detects loss of fine detail without resizing", async () => {
  const { detail } = await import("../../scripts/public-qa/image-detail.mjs");
  const { default: sharp } = await import("sharp");
  const path = "public/images/about/structure.webp";
  const original = await detail(path);
  const blurred = await detail(await sharp(path).blur(3).png().toBuffer());
  assert.equal(original.width, blurred.width);
  assert.equal(original.height, blurred.height);
  assert.ok(blurred.energy < original.energy * 0.9);
});
