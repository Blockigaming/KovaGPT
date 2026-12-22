import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

const directMainRoutes = [
  "src/routes/ai-safety.tsx",
  "src/routes/blog.ai-market-research-guide.tsx",
  "src/routes/blog.best-ai-assistants.tsx",
  "src/routes/blog.best-ai-market-research-tools.tsx",
  "src/routes/connect.tsx",
  "src/routes/getting-started.tsx",
  "src/routes/help.tsx",
  "src/components/public/ModelsPage.tsx",
  "src/routes/pricing.tsx",
  "src/routes/status.tsx",
  "src/routes/terms.tsx",
  "src/routes/privacy.tsx",
  "src/routes/contact-support.tsx",
  "src/routes/refund.tsx",
];

test("public navigation exposes mobile and current-page semantics", async () => {
  const [shell, footer, logo] = await Promise.all([
    read("src/components/public/PublicShell.tsx"),
    read("src/components/PublicFooter.tsx"),
    read("src/components/NovaLogo.tsx"),
  ]);

  assert.match(shell, /aria-controls="public-mobile-navigation"/);
  assert.match(shell, /aria-expanded=\{open\}/);
  assert.match(shell, /event\.key !== "Escape"/);
  assert.match(shell, /menuButtonRef\.current\?\.focus\(\)/);
  assert.match(shell, /aria-current=\{currentPage \? "page" : undefined\}/);
  assert.match(shell, /const currentPage = pathname === to/);
  assert.match(shell, /const currentSection = isCurrentPath\(pathname, to\)/);
  assert.match(shell, /sm:pl-\[max\(1\.5rem,env\(safe-area-inset-left\)\)\]/);
  assert.match(shell, /Open KovaGPT/);
  assert.match(shell, /safe-area-inset-top/);
  assert.match(shell, /min-h-11/);
  assert.match(footer, /aria-current=\{pathname === item\.to \? "page" : undefined\}/);
  assert.match(footer, /min-h-11/);
  assert.match(footer, /independently developed/i);
  assert.match(footer, /features can depend\s+on plan\s+eligibility and external providers/i);
  assert.match(logo, /decorative = false/);
  assert.match(logo, /alt = "KovaGPT"/);
  assert.match(logo, /aria-hidden=\{decorative \|\| undefined\}/);
  assert.match(logo, /aria-label=\{decorative \? undefined : alt\}/);
  assert.match(logo, /<img\s+src="\/kova-logo\.png"/);
  assert.match(logo, /alt=\{decorative \? "" : alt\}/);
  assert.match(logo, /data-logo-variant=\{mark \? "mark" : "standard"\}/);
});

test("public layouts provide a single skip-link destination", async () => {
  const [site, seoLanding, legalArticle, ...routes] = await Promise.all([
    read("src/components/public/PublicSite.tsx"),
    read("src/components/SeoLanding.tsx"),
    read("src/components/LegalArticle.tsx"),
    ...directMainRoutes.map(read),
  ]);

  for (const source of [site, seoLanding, legalArticle]) {
    const mainOpenings = [...source.matchAll(/<main\b[^>]*>/g)].map(([opening]) => opening);
    assert.ok(mainOpenings.length > 0, "each public template must define its main landmark");
    for (const opening of mainOpenings) {
      assert.match(opening, /\bid="main-content"/);
      assert.match(opening, /\btabIndex=\{-1\}/);
      assert.equal(opening.match(/\bid="main-content"/g)?.length, 1);
    }
  }

  for (const [index, source] of routes.entries()) {
    assert.match(
      source,
      /<PublicShell(?:\s|>)|data-billing-page/,
      `${directMainRoutes[index]} should expose public skip navigation`,
    );
    assert.match(
      source,
      /id="main-content"/,
      `${directMainRoutes[index]} should expose the skip-link target`,
    );
    assert.equal(
      source.match(/id="main-content"/g)?.length,
      1,
      `${directMainRoutes[index]} should define one skip-link target`,
    );
  }

  const changelog = await read("src/routes/changelog.tsx");
  const editorial = await read("src/components/public/EditorialArchive.tsx");
  assert.match(changelog, /<EditorialArchive\b/);
  assert.doesNotMatch(changelog, /<main\b|id="main-content"/);
  const reader = editorial.indexOf("export function EditorialArticle");
  assert.ok(reader > editorial.indexOf("export function EditorialArchive"));
  for (const surface of [editorial.slice(0, reader), editorial.slice(reader)]) {
    assert.match(surface, /<PublicShell>/);
    assert.equal(surface.match(/id="main-content"/g)?.length, 1);
    assert.match(surface, /<main[^>]*id="main-content"[^>]*tabIndex=\{-1\}/);
  }
  for (const path of ["src/routes/privacy.tsx", "src/routes/terms.tsx", "src/routes/refund.tsx"]) {
    const source = await read(path);
    assert.equal(source.match(/<LegalDoc\s/g)?.length, 1, `${path} needs one legal wrapper`);
  }
  assert.doesNotMatch(
    await read("src/components/public/LegalDoc.tsx"),
    /<main\b|id="main-content"/,
  );
});

test("route metadata remains authoritative after hydration", async () => {
  const [root, notifications] = await Promise.all([
    read("src/routes/__root.tsx"),
    read("src/routes/notifications.tsx"),
  ]);

  assert.doesNotMatch(root, /PageTitleManager/);
  assert.doesNotMatch(root, /PAGE_TITLES/);
  assert.doesNotMatch(root, /document\.title\s*=/);
  assert.match(root, /<HeadContent \/>/);
  assert.match(notifications, /head:\s*\(\) =>/);
  assert.match(notifications, /title: "KovaGPT Notifications"/);
});
