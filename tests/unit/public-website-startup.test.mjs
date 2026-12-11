import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PUBLIC_WEBSITE_PAGES } from "../../src/lib/public-website-catalog.mjs";
import {
  PUBLIC_WEBSITE_INDEXABLE_PATHS,
  PUBLIC_WEBSITE_NOINDEX_PATHS,
  loadPublicWebsitePage,
} from "../../src/lib/public-website-paths.mjs";

const read = (path) => readFileSync(path, "utf8");

test("the lightweight path index exactly matches every published and noindex article", async () => {
  assert.deepEqual(
    PUBLIC_WEBSITE_INDEXABLE_PATHS,
    PUBLIC_WEBSITE_PAGES.filter((page) => page.indexable).map((page) => page.path),
  );
  assert.deepEqual(
    PUBLIC_WEBSITE_NOINDEX_PATHS,
    PUBLIC_WEBSITE_PAGES.filter((page) => !page.indexable).map((page) => page.path),
  );
  for (const page of PUBLIC_WEBSITE_PAGES) {
    assert.equal(await loadPublicWebsitePage(page.path), page);
  }
  for (const path of ["/", "/academy", "/features/unknown", "/api/chat", "__proto__"]) {
    assert.equal(await loadPublicWebsitePage(path), undefined, path);
  }
});

test("startup metadata and generic route loaders do not eagerly import article bodies", () => {
  assert.doesNotMatch(read("src/lib/seo-policy.mjs"), /public-website-catalog/);
  assert.doesNotMatch(read("src/components/PublicFooter.tsx"), /public-website-catalog/);
  assert.doesNotMatch(read("src/routes/changelog.tsx"), /editorial-drafts/);
  assert.doesNotMatch(read("src/lib/editorial-search.ts"), /editorial-drafts/);
  assert.doesNotMatch(read("src/lib/public-website-head.ts"), /from "@\/components\//);
  for (const path of [
    "src/routes/$slug.tsx",
    "src/routes/$section.$articleSlug.tsx",
    "src/routes/developers.$docSlug.tsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /import .*public-website-catalog/);
    assert.match(source, /await loadPublicWebsitePage\(/);
    assert.match(source, /from "@\/lib\/public-website-head"/);
  }
});
