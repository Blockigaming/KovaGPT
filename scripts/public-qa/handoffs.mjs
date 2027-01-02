import assert from "node:assert/strict";
import { manualPath } from "./matrix.mjs";

const origin = "http://127.0.0.1:4189";

// Only verify the browser's intent. Never invoke a protocol handler, navigate
// to a third party, or turn an intercepted click into a completed handoff.
export function verifyHandoff(intent, destination, method) {
  assert.equal(intent.href, destination);
  const url = new URL(destination);
  assert.equal(intent.trusted, true);
  assert.equal(intent.onTarget, true);
  assert.equal(intent.blocked, true);
  assert.equal(intent.input, method);
  assert.equal(typeof intent.download, "boolean");
  assert.ok(["mouse", "touch", "keyboard"].includes(method));
  assert.equal(url.username + url.password, "");
  if (intent.download) {
    assert.equal(url.origin, origin);
    if (intent.filename === "kova-watercolor.jpg") {
      assert.equal(intent.selected, "Watercolor");
      assert.match(url.pathname, /^\/assets\/watercolor-[\w-]+\.jpg$/);
    } else if (intent.filename === "kova-interior-design.jpg") {
      assert.equal(intent.selected, "Interior design");
      assert.match(url.pathname, /^\/assets\/interior-design-[\w-]+\.jpg$/);
    } else {
      if (intent.filename !== undefined) {
        assert.equal(intent.filename, "kova-origami.jpg");
        assert.equal(intent.selected, "Origami");
      }
      assert.match(url.pathname, /^\/assets\/origami-[\w-]+\.jpg$/);
    }
    assert.equal(url.search + url.hash, "");
  } else if (url.origin === origin) {
    assert.ok(manualPath(url.pathname));
  } else {
    assert.ok(
      [
        "mailto:support@kovagpt.com",
        "kovagpt://open",
        "https://kovagpt.com/developers/docs",
        "https://kovagpt.com/privacy",
      ].includes(destination),
      "Unreviewed external destination " + destination,
    );
    if (url.protocol === "https:") {
      assert.ok(Array.isArray(intent.rel));
      assert.equal(intent.target, "_blank");
      for (const token of ["noopener", "noreferrer"]) assert.ok(intent.rel.includes(token));
    }
  }
}

export async function captureHandoff(el, destination, method, activate) {
  const page = el.page();
  const before = page.url();
  const pages = page.context().pages().length;
  await el.evaluate((anchor) => {
    delete anchor.dataset.auditClick;
    delete anchor.dataset.auditIntent;
    let input;
    const note = (event) => {
      if (event.isTrusted && event.composedPath().includes(anchor)) {
        if (event.type === "pointerdown") input = event.pointerType;
        if (event.type === "keydown" && event.key === "Enter") input = "keyboard";
      }
    };
    anchor.addEventListener("pointerdown", note, { capture: true });
    anchor.addEventListener("keydown", note, { capture: true });
    anchor.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        anchor.removeEventListener("pointerdown", note, true);
        anchor.removeEventListener("keydown", note, true);
        anchor.dataset.auditIntent = JSON.stringify({
          href: anchor.href,
          target: anchor.target,
          rel: Array.from(anchor.relList),
          download: anchor.hasAttribute("download"),
          filename: anchor.getAttribute("download") ?? undefined,
          selected: anchor.parentElement
            .querySelector('.overview-image-options button[aria-pressed="true"]')
            ?.textContent.trim(),
          trusted: event.isTrusted,
          onTarget: event.composedPath().includes(anchor),
          input,
          blocked: event.defaultPrevented,
        });
        anchor.dataset.auditClick = "yes";
      },
      { once: true, capture: true },
    );
  });
  await activate();
  const raw = await el.getAttribute("data-audit-intent");
  assert.ok(raw, "Missing handoff click for " + destination);
  const intent = JSON.parse(raw);
  verifyHandoff(intent, destination, method);
  assert.equal(page.url(), before);
  assert.equal(page.context().pages().length, pages);
  return intent;
}

export const overviewTargets = [
  ["research", "https://kovagpt.com/developers/docs"],
  ["research", "https://kovagpt.com/privacy"],
  ["create", "kova-origami.jpg"],
  ["connections", "https://kovagpt.com/developers/docs"],
  ["connections", "https://kovagpt.com/privacy"],
];

// The same two external links occur in separate, initially collapsed
// examples. Require both paths independently, even if discovery changes.
export async function overviewHandoffs(page, method, choose, record) {
  for (const [product, target] of overviewTargets) {
    const download = product === "create";
    const anchor = page.locator(
      '[data-product="' +
        product +
        '"] a[' +
        (download ? "download" : "href") +
        '="' +
        target +
        '"]',
    );
    assert.equal(await anchor.count(), 1);
    const opened = [];
    for (const panel of await anchor.locator("xpath=ancestor::details").all()) {
      if (await panel.evaluate((el) => el.open)) continue;
      const summary = panel.locator(":scope > summary");
      await choose(summary, method);
      assert.ok(await panel.evaluate((el) => el.open));
      opened.push(summary);
    }
    const destination = download ? await anchor.evaluate((a) => a.href) : target;
    const handoff = await captureHandoff(anchor, destination, method, () => choose(anchor, method));
    assert.equal(handoff.download, download);
    const details = { handoff, destination, manual: true };
    if (download) {
      // Only read the isolated preview asset after the trusted, intercepted
      // click proved its origin and filename. Do not follow a redirect.
      const response = await fetch(destination, {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /^image\/jpeg\b/i);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.ok(bytes.length > 4);
      assert.equal(bytes.readUInt16BE(), 0xffd8);
      assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9);
      details.sampleBytes = bytes.length;
    }
    for (const summary of opened.reverse()) {
      await choose(summary, method);
      assert.equal(await summary.evaluate((el) => el.parentElement.open), false);
    }
    record("example-handoff", JSON.stringify([product, target]), details);
  }
}
