import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MASTER_CONNECTOR_IDS } from "../../src/lib/connector-master-list.mjs";
import { PUBLIC_WEBSITE_PAGES } from "../../src/lib/public-website-catalog.mjs";
import {
  loadPublicWebsitePage,
  PUBLIC_WEBSITE_INDEXABLE_PATHS,
} from "../../src/lib/public-website-paths.mjs";

const guidePaths = MASTER_CONNECTOR_IDS.map(
  (id) => `/connections/${id === "ms-teams" ? "microsoft-teams" : id}`,
).sort();
const directoryPaths = [...guidePaths, "/connections/health"].sort();

test("each listed connector has a unique public guide with its own review entry", async () => {
  const directory = await loadPublicWebsitePage("/connections");
  const review = readFileSync(
    new URL("../../docs/public-destination-review.md", import.meta.url),
    "utf8",
  ).split("### Connector coverage")[1];
  const guides = Array.from(review.matchAll(/\x60(\/connections\/[^\x60]+)\x60 — (.+)/g));
  assert.equal(guides.length, 37);
  const paths = guides.map(([, path]) => path);
  assert.equal(new Set(paths).size, paths.length);
  assert.deepEqual(paths.sort(), guidePaths);
  assert.ok(paths.includes("/connections/box"));
  assert.equal(await loadPublicWebsitePage("/connections/salesforce"), undefined);
  assert.deepEqual(directory.related.map(({ to }) => to).sort(), directoryPaths);
  assert.deepEqual(
    PUBLIC_WEBSITE_INDEXABLE_PATHS.filter((p) => p.startsWith("/connections/")).sort(),
    directoryPaths,
  );
  for (const [, path, status] of guides) {
    const page = await loadPublicWebsitePage(path);
    assert.equal(page?.path, path);
    assert.equal(page.availability, status, path);
    assert.ok(page.related.some((link) => link.to === "/apps"));
  }
});

test("public browser inventory covers every connector guide and the Health category", () => {
  const inventory = JSON.parse(
    readFileSync(
      new URL("../../docs/public-website/route-inventory.json", import.meta.url),
      "utf8",
    ),
  );
  const catalog = PUBLIC_WEBSITE_PAGES.map(({ path }) => path);
  assert.equal(inventory.target_count, inventory.targets.length);
  assert.equal(inventory.catalog_count, catalog.length);
  assert.equal(inventory.combined_count, inventory.paths.length);
  assert.deepEqual(inventory.paths, [...new Set([...inventory.targets, ...catalog])].sort());
  for (const paths of [inventory.targets, inventory.paths]) {
    assert.deepEqual(paths.filter((p) => p.startsWith("/connections/")).sort(), directoryPaths);
  }
});
