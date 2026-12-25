import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const root = createRequire(import.meta.url);
const consumers = [
  ["React Email components", createRequire(root.resolve("@react-email/components"))],
  ["React Email renderer", root],
];

for (const [name, resolveFrom] of consumers) {
  const render = createRequire(resolveFrom.resolve("@react-email/render"));
  const convert = createRequire(render.resolve("html-to-text"));
  const parserRequire = createRequire(convert.resolve("htmlparser2"));

  test(`${name} converts HTML and resolves the patched DOM utilities`, () => {
    const { DomUtils, parseDocument } = convert("htmlparser2");
    assert.equal(parserRequire.resolve("domutils"), root.resolve("domutils"));
    const { convert: toText } = render("html-to-text");
    assert.equal(
      toText(
        '<h2>Welcome &amp; hello</h2><p>Read <a href="https://example.test/help">help</a>.</p>',
      ),
      "WELCOME & HELLO\n\nRead help [https://example.test/help].",
    );
    const doc = parseDocument("<main><p>Hello &amp; <strong>world</strong></p><p>Again</p></main>");
    const [main] = DomUtils.getElementsByTagName("main", doc.children);
    const paragraphs = DomUtils.getElementsByTagName("p", main.children);
    assert.equal(DomUtils.textContent(main), "Hello & worldAgain");
    assert.deepEqual(DomUtils.removeSubsets([paragraphs[0], main, paragraphs[1], main]), [main]);
  });

  test(`${name} does not duplicate media from nested feed items`, () => {
    const { parseFeed } = convert("htmlparser2");
    const feed = parseFeed(
      '<rss><channel><title>Example</title><item><title>Outer</title><item><media:content url="https://example.test/a"/></item></item></channel></rss>',
    );
    assert.equal(feed.items.length, 1);
    assert.equal(feed.items[0].media.length, 1);
  });
}
