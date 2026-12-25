import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
const read = (path) => readFileSync(path, "utf8");
const inventory = JSON.parse(read("docs/page-parity/source-inventory.json"));
const routes = JSON.parse(read("docs/release-reconciliation/canonical-route-manifest.json"));

test("provided snapshot imports all 132 exact unique URLs without claiming a live crawl", () => {
  const snapshot = JSON.parse(read("docs/page-parity/provided-source-snapshot.json"));
  assert.equal(snapshot.openaiSitemapSections.length, 35);
  assert.equal(new Set(snapshot.openaiSitemapSections).size, 35);
  assert.equal(snapshot.chatgptPrimaryUrls.length, 97);
  assert.equal(new Set(snapshot.chatgptPrimaryUrls).size, 97);
  assert.equal(inventory.entries.length, 132);
  assert.equal(new Set(inventory.entries.map((entry) => entry.sourceUrl)).size, 132);
  assert.deepEqual(
    new Set(inventory.entries.map((entry) => entry.sourceUrl)),
    new Set([...snapshot.openaiSitemapSections, ...snapshot.chatgptPrimaryUrls]),
  );
  const required = [
    "id",
    "sourceUrl",
    "sourceDomain",
    "snapshotDate",
    "evidenceQuality",
    "needsLiveRevalidation",
    "sourceSitemapFamily",
    "sourcePageType",
    "sourceLocale",
    "isUserGenerated",
    "isDynamic",
    "authenticationClassification",
    "kovaDisposition",
    "kovaCanonicalRoute",
    "kovaTemplateFamily",
    "kovaRouteFile",
    "contentRegistryKey",
    "indexingState",
    "legalReviewState",
    "administratorContentState",
    "runtimeResult",
    "metadataResult",
    "testReference",
    "reason",
  ];
  for (const [index, entry] of inventory.entries.entries()) {
    for (const key of required)
      assert.ok(Object.hasOwn(entry, key), `entry ${index} missing ${key}`);
    assert.match(entry.sourceUrl, /^https:\/\/(?:openai\.com|chatgpt\.com)(?:\/|$)/);
    assert.equal(entry.snapshotDate, "2026-08-11");
    assert.equal(entry.evidenceQuality, "provided_inventory_snapshot");
    assert.equal(entry.needsLiveRevalidation, true);
    assert.notEqual(entry.runtimeResult, "verified_live_source");
  }
});

test("all inventory dispositions are allowed and mapped routes are canonical", () => {
  const allowed = new Set([
    "implemented_existing",
    "implemented_new",
    "dynamic_template",
    "localized_variant",
    "redirected",
    "intentionally_excluded",
    "blocked_external_dependency",
    "requires_admin_content",
    "requires_legal_review",
  ]);
  for (const entry of inventory.entries) {
    assert.ok(allowed.has(entry.kovaDisposition), entry.kovaDisposition);
    if (entry.kovaCanonicalRoute !== null) assert.match(entry.kovaCanonicalRoute, /^\/(?!\/)/);
  }
});

test("route manifest includes reusable public, publishing, developer, assistant and locale templates", () => {
  for (const pattern of [
    "/$slug",
    "/$section/$articleSlug",
    "/$section/$category/$articleSlug",
    "/$section/$category/$subcategory/$articleSlug",
    "/developers/$docSlug",
    "/assistants/$assistantSlug",
    "/$locale/home",
  ])
    assert.ok(
      routes.records.some(({ canonicalPath }) => canonicalPath === pattern),
      pattern,
    );
  assert.equal(routes.reviewedPublicRouteCount, 656);
});

test("Maps is noindex and renders the dedicated provider-backed experience", () => {
  const maps = read("src/routes/maps.tsx");
  const experience = read("src/components/KovaMaps.tsx");
  assert.match(maps, /name: "robots", content: "noindex"/);
  assert.match(maps, /<KovaMaps \/>/);
  assert.match(experience, /id="main-content"/);
  assert.match(experience, /placeholder="Ask Kova about Maps"/);
  assert.match(experience, /tiles\.openfreemap\.org/);
  assert.match(experience, /kova-3d-buildings/);
  assert.match(experience, /setTerrain/);
  assert.match(experience, /getCurrentPosition/);
});

test("public page system contains original truthfulness and review gates", () => {
  const content = read("src/lib/public-content.ts");
  const shell = read("src/components/public/PublicSite.tsx");
  const root = read("src/routes/__root.tsx");
  assert.match(content, /KovaGPT is not OpenAI/);
  assert.match(content, /review\?: "legal" \| "admin"/);
  assert.match(shell, /legal review required/i);
  assert.match(root, /Skip to content/);
  assert.doesNotMatch(root, /document\.documentElement\.(?:lang|dir)/u);
  assert.match(shell, /min-h-11/);
});

test("localized content scopes its language and direction without relabeling the English shell", () => {
  for (const path of ["src/routes/$slug.tsx", "src/routes/$locale.home.tsx"]) {
    const source = read(path);
    assert.match(
      source,
      /<main\s+[\s\S]*?lang=\{(?:routeLocale|locale)\}[\s\S]*?dir=\{direction\}/u,
    );
    assert.match(source, /<span lang="en" className="sr-only"[^>]*>\s*Language/u);
    assert.doesNotMatch(source, /document\.documentElement\.(?:lang|dir)/u);
  }
});

test("public CTA audit prefers marked actions and retains legacy non-navigation coverage", () => {
  const audit = read("scripts/audit-public-content.mjs");
  assert.match(audit, /const markedCtaTag/u);
  assert.match(audit, /main\.replace\(\/<nav/u);
  assert.match(audit, /const ctaTag = markedCtaTag \?\? legacyCtaTag/u);
  assert.match(audit, /const duplicateDescriptions/u);
  assert.match(audit, /duplicateDescriptions\.length/u);
});

test("public catch-all rejects every reserved application and security namespace", async () => {
  const { isReservedPublicPath } = await import("../../src/lib/public-route-policy.mjs");
  const reserved = [
    "/chat",
    "/new",
    "/search",
    "/images",
    "/library",
    "/projects",
    "/settings",
    "/pricing",
    "/api/chat",
    "/oauth/callback",
    "/auth/login",
    "/login",
    "/signup",
    "/billing/portal",
    "/admin/users",
    "/share/private",
    "/canvas/doc",
    "/maps",
    "/apps",
    "/assistants",
    "/developers",
    "/checkout/return",
  ];
  for (const path of reserved) assert.equal(isReservedPublicPath(path), true, path);
  for (const path of ["/features", "/about", "/trust", "/news"])
    assert.equal(isReservedPublicPath(path), false, path);
  const catchAll = read("src/routes/$slug.tsx");
  assert.match(catchAll, /isReservedPublicPath\(`\/\$\{params\.slug\}`\)/);
  assert.match(catchAll, /await import\("@\/lib\/public-content-expanded"\)/u);
});

test("historical route reviews remain intact and new developer previews stay out of the sitemap", async () => {
  const review = JSON.parse(read("docs/page-parity/indexable-content-review.json"));
  const developer = JSON.parse(read("docs/release-reconciliation/developer-contract-report.json"));
  assert.equal(review.reviewedRouteCount, 608);
  assert.equal(new Set(review.records.map((entry) => entry.route)).size, 608);
  for (const entry of review.records) {
    assert.ok(entry.h1, entry.route);
    assert.equal(entry.runtimeStatus, 200, entry.route);
    assert.equal(entry.mobileResult, "not_verified", entry.route);
    assert.equal(entry.darkModeResult, "not_verified", entry.route);
    assert.equal(entry.keyboardResult, "skip_link_present", entry.route);
    assert.ok(entry.uniqueTitle, entry.route);
    assert.ok(entry.uniqueDescription, entry.route);
    assert.match(entry.canonical, /^https:\/\/kovagpt\.com\//u, entry.route);
  }
  assert.equal(developer.topicCount, 19);
  assert.equal(developer.verifiedTopics, 0);
  assert.equal(developer.noindexTopics, 19);
  assert.ok(
    developer.records.every((entry) => entry.indexingState === "noindex_until_public_contract"),
  );
  const { PUBLIC_REVIEW_PATHS, PUBLIC_SITEMAP_ENTRIES, robotsDirectiveForRoute } =
    await import("../../src/lib/seo-policy.mjs");
  const { DEVELOPER_REFERENCE } = await import("../../src/lib/developer-reference.mjs");
  // The archived review predates the retirement of the standalone Images page.
  const reviewed = new Set(
    review.records.map(({ route }) => route).filter((route) => route !== "/images"),
  );
  const previewPaths = [
    "/developers/docs",
    ...DEVELOPER_REFERENCE.map(({ slug }) => "/developers/" + slug),
  ].filter((path) => !reviewed.has(path));
  assert.deepEqual(
    [...PUBLIC_REVIEW_PATHS].sort(),
    [...new Set([...reviewed, ...previewPaths])].sort(),
  );
  assert.equal(PUBLIC_SITEMAP_ENTRIES.length, 164);
  const indexed = new Set(PUBLIC_SITEMAP_ENTRIES.map(({ path }) => path));
  for (const path of previewPaths) {
    assert.equal(robotsDirectiveForRoute(path), "noindex, follow", path);
    assert.equal(indexed.has(path), false, path);
  }
  assert.equal(indexed.has("/images"), false);
  for (const { route } of developer.records) assert.equal(indexed.has(route), false, route);
  for (const unavailableProgram of [
    "/economic-research-exchange",
    "/interview-guide",
    "/open-model-feedback",
    "/residency",
    "/student-collective",
  ]) {
    assert.ok(PUBLIC_REVIEW_PATHS.includes(unavailableProgram), unavailableProgram);
    assert.equal(indexed.has(unavailableProgram), false, unavailableProgram);
  }
});

test("release route manifest is generated from all route files and one sitemap source", async () => {
  const manifest = JSON.parse(read("docs/release-reconciliation/canonical-route-manifest.json"));
  const routeFiles = readdirSync("src/routes", { recursive: true })
    .filter((file) => /\.tsx?$/u.test(file))
    .map((file) => "src/routes/" + file);
  assert.deepEqual(
    new Set(manifest.records.map(({ routeFile }) => routeFile)),
    new Set(routeFiles),
  );
  assert.equal(manifest.routeFileCount, routeFiles.length);
  assert.equal(manifest.records.length, routeFiles.length);
  assert.equal(manifest.sitemapCount, 164);
  assert.equal(manifest.reviewedPublicRouteCount, 656);
  assert.equal(new Set(manifest.records.map(({ routeFile }) => routeFile)).size, routeFiles.length);
  const { PUBLIC_SITEMAP_ENTRIES } = await import("../../src/lib/seo-policy.mjs");
  const associatedSitemapPaths = new Set(
    manifest.records.flatMap((record) => [
      ...(record.sitemapIncluded && !record.template ? [record.canonicalPath] : []),
      ...(record.resolvedPathEvidence ?? []).map(({ canonicalPath }) => canonicalPath),
    ]),
  );
  assert.deepEqual(associatedSitemapPaths, new Set(PUBLIC_SITEMAP_ENTRIES.map(({ path }) => path)));
  const dynamicPublicRecords = manifest.records.filter(
    ({ classification }) => classification === "dynamic_public",
  );
  assert.ok(dynamicPublicRecords.length > 0);
  for (const record of dynamicPublicRecords) {
    assert.equal(record.sitemapIncluded, false, record.canonicalPath);
    assert.equal(record.canonicalUrl, null, record.canonicalPath);
    assert.equal(record.runtimeResult, "see_resolved_path_evidence", record.canonicalPath);
    assert.equal(record.metadataResult, "see_resolved_path_evidence", record.canonicalPath);
    assert.equal(
      record.resolvedPathEvidence.length,
      record.resolvedCanonicalPaths.length,
      record.canonicalPath,
    );
    assert.deepEqual(
      record.resolvedPathEvidence.map(({ canonicalPath }) => canonicalPath),
      record.resolvedCanonicalPaths,
      record.canonicalPath,
    );
    for (const evidence of record.resolvedPathEvidence) {
      assert.match(evidence.canonicalUrl, /^https:\/\/kovagpt\.com\//u, evidence.canonicalPath);
      assert.match(evidence.runtimeResult, /^http_2\d\d$/u, evidence.canonicalPath);
      assert.equal(evidence.metadataResult, "reviewed", evidence.canonicalPath);
      assert.equal(evidence.finalDecision, "retain_in_sitemap", evidence.canonicalPath);
    }
  }
  assert.ok(
    manifest.records
      .filter(({ classification }) => classification.startsWith("reserved_"))
      .every(({ sitemapIncluded }) => sitemapIncluded === false),
  );
  assert.match(read("src/routes/$slug.tsx"), /name: "robots", content: "noindex, follow"/u);
  assert.match(read("src/routes/developers.$docSlug.tsx"), /throw notFound\(\)/u);
  const robots = read("public/robots.txt");
  for (const path of [
    "github",
    "gmail",
    "google-calendar",
    "google-drive",
    "canva",
    "powerpoint",
    "spotify",
  ]) {
    assert.match(robots, new RegExp(`^Allow: \/apps\/${path}$`, "mu"));
  }
});

test("the Images bookmark only redirects and help sends users to chat", () => {
  const source = read("src/routes/images.tsx");
  assert.match(source, /throw redirect\(\{ to: "\/", replace: true \}\)/);
  assert.doesNotMatch(source, /component:|ImageWorkspace|https:\/\/kovagpt\.com\/images/);
  const answer = read("src/lib/help-center-data.ts").match(
    /"Choose Create Image in chat,[^"]+"/,
  )?.[0];
  assert.ok(answer);
  const translations = read("src/lib/localization-help-labels.ts");
  assert.equal(translations.split(answer).length - 1, 7);
  assert.doesNotMatch(translations, /Open Images, describe/);
});
