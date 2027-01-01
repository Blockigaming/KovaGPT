import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanLinkTitle,
  COMPOSER_LINK_MARKER,
  firstLinkPreviewToken,
  canonicalComposerOffset,
  composerLinkDisplay,
  composerTextChange,
  linkPreviewTokens,
  fallbackLinkTitle,
  firstLinkPreviewUrl,
  isOnlyLink,
  normalizeLinkPreviewUrl,
  productPageUrl,
  productImageUrl,
  readPageLinkMetadata,
  siteNameForLink,
} from "../../src/lib/link-preview.mjs";
import { resolveLinkPreview } from "../../src/lib/link-preview.server.mjs";

test("composer extracts a specific YouTube video and preserves its canonical URL", () => {
  const url = "https://www.youtube.com/watch?v=Qwerty12345";
  assert.equal(firstLinkPreviewUrl("Please summarize " + url + "."), url);
  assert.equal(siteNameForLink(url), "YouTube");
  assert.equal(isOnlyLink(url, url), true);
  assert.equal(isOnlyLink("Summarize " + url, url), false);
});

test("GitHub repository links keep their owner and repository even before metadata loads", () => {
  const url = "https://github.com/Blockigaming/KovaGPT";
  assert.equal(firstLinkPreviewUrl("Look at " + url), url);
  assert.equal(fallbackLinkTitle(url), "Blockigaming/KovaGPT");
});

test("rejects credentials, local hosts, address literals, http, and non-default ports", () => {
  for (const value of [
    "http://example.org/page",
    "https://user:pass@example.org",
    "https://localhost/private",
    "https://service.internal/secret",
    "https://127.0.0.1/private",
    "https://[::1]/",
    "https://example.org:8443/page",
    "javascript:alert(1)",
  ]) {
    assert.equal(normalizeLinkPreviewUrl(value), null, value);
  }
});

test("metadata uses actual document title, decoded entities, site name, and same-host favicon", () => {
  const html = [
    "<html><head>",
    '<meta content="My &amp; Your Article" property="og:title">',
    '<meta property="og:site_name" content="Publishing Site">',
    '<link rel="shortcut icon" href="/assets/icon.ico">',
    "<title>Ignored default title</title>",
    "</head></html>",
  ].join("");
  assert.deepEqual(readPageLinkMetadata(html, "https://news.example.org/story"), {
    title: "My & Your Article",
    siteName: "Publishing Site",
    iconUrl: "https://news.example.org/assets/icon.ico",
  });
  assert.equal(
    cleanLinkTitle("<script>alert(1)</script>Hello &mdash; there"),
    "alert(1)Hello — there",
  );
});

test("favicon URLs on unrelated hosts are not selected", () => {
  const result = readPageLinkMetadata(
    '<head><link rel="icon" href="https://tracker.invalid/icon.png"><title>Story</title></head>',
    "https://news.example.org/story",
  );
  assert.equal(result.iconUrl, null);
  assert.equal(result.title, "Story");
});

test("YouTube oEmbed resolves the specific video title, not the YouTube homepage", async () => {
  const calls = [];
  const read = async (input) => {
    calls.push(input);
    return {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" },
      bodyBase64: Buffer.from(JSON.stringify({ title: "Build a Handwriting Plotter" })).toString(
        "base64",
      ),
    };
  };
  const result = await resolveLinkPreview("https://youtu.be/zkMitXDo5es", undefined, read);
  assert.equal(result?.title, "Build a Handwriting Plotter");
  assert.equal(result?.siteName, "YouTube");
  assert.equal(result?.iconUrl, "https://www.youtube.com/favicon.ico");
  assert.ok(calls[0].url.startsWith("https://www.youtube.com/oembed?"));
  assert.equal(calls[0].headers.authorization, undefined);
});

test("general public pages return the actual Open Graph page title", async () => {
  const html =
    '<html><head><meta property="og:title" content="A repository issue page"></head></html>';
  const read = async () => ({
    status: 200,
    headers: { "content-type": "text/html" },
    bodyBase64: Buffer.from(html).toString("base64"),
  });
  const result = await resolveLinkPreview(
    "https://github.com/example/repo/issues/12",
    undefined,
    read,
  );
  assert.equal(result?.title, "A repository issue page");
  assert.equal(result?.siteName, "GitHub");
});

test("unsafe redirect does not fetch a local network destination", async () => {
  let count = 0;
  const read = async () => {
    count += 1;
    return {
      status: 302,
      headers: { location: "http://127.0.0.1/latest/meta-data" },
      bodyBase64: "",
    };
  };
  const result = await resolveLinkPreview("https://example.org/start", undefined, read);
  assert.equal(count, 1);
  assert.equal(result?.title, "example.org");
});

test("pasted page links render as one invisible editor position, retaining canonical URL", () => {
  const url = "https://www.youtube.com/watch?v=zkMitXDo5es";
  const canonical = "Explain this " + url + " please";
  const token = firstLinkPreviewToken(canonical);
  assert.equal(token?.raw, url);
  assert.equal(token?.start, "Explain this ".length);
  assert.equal(token?.end, "Explain this ".length + url.length);
  const display = composerLinkDisplay(canonical, [token]);
  assert.equal(display.text, "Explain this " + COMPOSER_LINK_MARKER + " please");
  assert.equal(canonicalComposerOffset(display, display.text.length), canonical.length);
  const compact = display.text.replace(COMPOSER_LINK_MARKER, "");
  const edit = composerTextChange(display.text, compact, token.start);
  const start = canonicalComposerOffset(display, edit.start);
  const end = canonicalComposerOffset(display, edit.end);
  assert.equal(
    canonical.slice(0, start) + edit.text + canonical.slice(end),
    "Explain this  please",
  );
});

test("unmodified nonlink drafts never get an atomic marker", () => {
  assert.equal(firstLinkPreviewToken("ordinary text"), null);
  assert.equal(composerLinkDisplay("ordinary text", []).text, "ordinary text");
});

test("a typed bare domain becomes a preview as soon as whitespace follows it", () => {
  const options = { requireBareDelimiter: true };
  assert.equal(firstLinkPreviewToken("youtube.com", options), null);
  assert.deepEqual(firstLinkPreviewToken("youtube.com ", options), {
    raw: "youtube.com",
    url: "https://youtube.com/",
    start: 0,
    end: "youtube.com".length,
  });
  assert.equal(
    firstLinkPreviewUrl("youtube.com/watch?v=zkMitXDo5es"),
    "https://youtube.com/watch?v=zkMitXDo5es",
  );
  assert.equal(isOnlyLink("youtube.com ", "https://youtube.com/"), true);
  assert.equal(fallbackLinkTitle("https://youtube.com/"), "YouTube");
});

test("bare-domain detection skips emails, unsupported schemes, and invalid destinations", () => {
  for (const text of [
    "contact@youtube.com ",
    "http://youtube.com ",
    "ftp://youtube.com ",
    "youtube.com:8443 ",
    "service.internal ",
  ]) {
    assert.equal(firstLinkPreviewToken(text), null, text);
  }
});

test("YouTube homepage previews read page metadata directly", async () => {
  const url = "https://youtube.com/";
  const read = async (request) => {
    assert.equal(request.url, url);
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      bodyBase64: Buffer.from("<title>YouTube</title>").toString("base64"),
    };
  };
  assert.equal((await resolveLinkPreview(url, undefined, read))?.title, "YouTube");
});

test("the composer marker replaces the link and leaves email addresses intact", () => {
  const text = "contact@youtube.com and youtube.com ";
  assert.equal(
    composerLinkDisplay(text, linkPreviewTokens(text)).text,
    "contact@youtube.com and " + COMPOSER_LINK_MARKER + " ",
  );
});

test("editing a draft with several collapsed links changes only the selected URL", () => {
  const draft = "Look at youtube.com github.com youtube.com ";
  const links = linkPreviewTokens(draft);
  assert.deepEqual(
    links.map((link) => link.url),
    ["https://youtube.com/", "https://github.com/", "https://youtube.com/"],
  );
  const display = composerLinkDisplay(draft, links);
  const offset = display.positions[1].offset;
  const changed = display.text.slice(0, offset) + display.text.slice(offset + 1);
  const edit = composerTextChange(display.text, changed, offset);
  assert.equal(canonicalComposerOffset(display, edit.start), links[1].start);
  assert.equal(canonicalComposerOffset(display, edit.end), links[1].end);
  assert.equal(edit.text, "");
});

test("automatic product previews forward only canonical catalog identifiers", () => {
  const url = "https://www.amazon.com/Headphones/dp/B012345678/ref=foo?tag=private#details";
  assert.equal(productPageUrl(url), "https://www.amazon.com/dp/B012345678");
  assert.equal(
    productPageUrl("https://amazon.co.uk/gp/product/B012345678/"),
    "https://www.amazon.co.uk/dp/B012345678",
  );
  assert.equal(
    productPageUrl("https://www.apple.com/airpods-max/"),
    "https://www.apple.com/airpods-max/",
  );
  assert.equal(
    productPageUrl("https://www.walmart.com/ip/item/157117123"),
    "https://www.walmart.com/ip/157117123",
  );
  assert.equal(
    productPageUrl("https://target.com/p/test/-/A-12345678"),
    "https://www.target.com/p/-/A-12345678",
  );
  for (const invalid of [
    "http://amazon.com/dp/B012345678",
    "https://amazon.com.bad.org/dp/B012345678",
    "https://amazon.com/cart",
    "https://user@amazon.com/dp/B012345678",
    "https://www.apple.com/private",
    "https://example.org/dp/B012345678",
    "https://www.amazon.com/dp/B0123456789",
  ])
    assert.equal(productPageUrl(invalid), null);
  for (const image of [
    "http://m.media-amazon.com/item.jpg",
    "https://m.media-amazon.com.bad.org/1.jpg",
    "https://127.0.0.1/p",
    "https://bad@m.media-amazon.com/item.jpg",
    "data:image/svg+xml,test",
  ])
    assert.equal(productImageUrl('<meta content="' + image + '" property="og:image">', url), null);
});

test("product previews use vetted raster bytes and keep a link when a thumbnail is unavailable", async () => {
  const product = "https://www.amazon.com/dp/B012345678";
  const image = "https://m.media-amazon.com/images/I/photo.jpg";
  const page = {
    status: 200,
    headers: { "content-type": "text/html" },
    bodyBase64: Buffer.from(
      '<meta property="og:image" content="' + image + '"><title>Headphones</title>',
    ).toString("base64"),
  };
  const good = {
    status: 200,
    headers: { "content-type": "image/jpeg" },
    bodyBase64: Buffer.from([255, 216, 255, 224, 0, 1]).toString("base64"),
  };
  for (const response of [
    good,
    { ...good, status: 302, headers: { location: "https://example.org/redirect" } },
    { ...good, headers: { "content-type": "image/svg+xml" } },
    { ...good, bodyBase64: Buffer.from("<svg/>").toString("base64") },
    { ...good, bodyBase64: "A".repeat(524289) },
    null,
  ]) {
    const calls = [];
    const result = await resolveLinkPreview(product, undefined, async (input) => {
      calls.push(input.url);
      if (input.url === product) return page;
      if (!response) throw new Error("offline");
      return response;
    });
    assert.deepEqual(calls, [product, image]);
    assert.equal(result.title, "Headphones");
    assert.equal(
      result.thumbnail,
      response === good ? "data:image/jpeg;base64," + good.bodyBase64 : undefined,
    );
  }
});
