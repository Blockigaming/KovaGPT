import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "@playwright/test";
import {
  withInlineAppNonce,
  parseInlineAppView,
  inlineAppSource,
} from "../../src/lib/inline-custom-app.ts";

for (const nonce of [undefined, "MDEyMzQ1Njc4OWFiY2RlZg=="]) {
  test(`the inline worker is bounded under the ${nonce ? "nonce-based" : "ordinary"} application CSP`, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      // Isolate the runtime from the site's routing and exercise the production CSP shape.
      await page.route("https://app.example.test/", (route) =>
        route.fulfill({
          body: "<!doctype html><main></main>",
          headers: {
            "Content-Type": "text/html",
            "Content-Security-Policy": `default-src 'self'; script-src ${nonce ? `'nonce-${nonce}' 'strict-dynamic'` : "'self' 'unsafe-inline'"}; worker-src 'self' blob:; connect-src 'self'; frame-src https://checkout.stripe.com;`,
          },
        }),
      );
      await page.goto("https://app.example.test/");
      const output = await page.evaluate(async (srcDoc) => {
        const iframe = document.createElement("iframe");
        iframe.setAttribute("sandbox", "allow-scripts");
        const channel = new MessageChannel();
        const receive = () =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("No app response")), 3000);
            channel.port1.onmessage = (event) => {
              clearTimeout(timer);
              resolve(event.data);
            };
          });
        const handshake = receive();
        iframe.onload = () =>
          iframe.contentWindow.postMessage("kova-app-bind", "*", [channel.port2]);
        iframe.srcdoc = srcDoc;
        document.body.append(iframe);
        const ready = await handshake;
        const invoke = async (source, state, action) => {
          const pending = receive();
          channel.port1.postMessage({ source, state, action });
          return pending;
        };
        const code = `globalThis.kovaApp = (state, event) => ({
        state: (state ?? 0) + Number(event.type === "button"),
        text: [typeof document, typeof Worker, typeof fetch, typeof indexedDB].join(","),
        controls: [{id:"inc",label:"Add",type:"button"}],
      });`;
        return {
          ready,
          initial: await invoke(code, null, { type: "start" }),
          next: await invoke(code, 4, { type: "button", id: "inc" }),
          runaway: await invoke("while (true) {}", null, { type: "start" }),
        };
      }, withInlineAppNonce(nonce));
      assert.deepEqual(output.ready, { ready: true });
      assert.equal(parseInlineAppView(output.initial.text)?.state, 0);
      assert.deepEqual(parseInlineAppView(output.next.text), {
        state: 5,
        text: "undefined,undefined,undefined,undefined",
        controls: [{ id: "inc", label: "Add", type: "button" }],
      });
      assert.deepEqual(output.runaway, { error: true });
    } finally {
      await browser.close();
    }
  });
}

test("inline app results are bounded text and supported controls only", () => {
  const parse = (state, text, controls) =>
    parseInlineAppView(JSON.stringify({ state, text, controls }));
  assert.equal(inlineAppSource("x".repeat(16_001)), null);
  assert.equal(parse(0, "", [{ type: "html", id: "el", label: "Link", value: "<a>" }]), null);
  assert.equal(parse(0, "", Array(2).fill({ type: "button", id: "same", label: "Add" })), null);
  let nested = { value: 0 };
  for (let i = 0; i < 15; i++) nested = { value: nested };
  assert.equal(parse(nested, "", []), null);
});
