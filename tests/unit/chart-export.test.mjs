import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const compiled = ts.transpileModule(readFileSync("src/lib/chart-export.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function exporter(fetch) {
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    fetch,
    URL,
    AbortSignal,
    Blob,
    FileReader: class {
      readAsDataURL(blob) {
        this.result = `data:${blob.type};base64,fixture`;
        this.onload();
      }
    },
  });
  return module.exports.chartImageData;
}
const image = (url = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?WIDTH=640") => ({
  complete: true,
  naturalWidth: 640,
  currentSrc: url,
});

test("image export reads only loaded NASA imagery without forwarding credentials", async () => {
  const calls = [];
  const read = exporter(async (url, options) => {
    calls.push({ url, options });
    return new Response(new Blob(["png-fixture"], { type: "image/png" }));
  });
  assert.equal(await read(image()), "data:image/png;base64,fixture");
  assert.equal(calls[0].url.origin, "https://gibs.earthdata.nasa.gov");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.mode, "cors");
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  await assert.rejects(read({ ...image(), naturalWidth: 0 }), /Wait for the map imagery/);
  await assert.rejects(
    read(image("https://gibs.earthdata.nasa.gov.attacker.test/image.png")),
    /cannot be embedded safely/,
  );
  assert.equal(calls.length, 1);
});

test("provider failures, invalid payloads and oversized imagery never yield a partial export", async () => {
  for (const [fetch, expected] of [
    [
      async () => {
        throw new TypeError("CORS blocked");
      },
      /did not allow image export/,
    ],
    [async () => new Response("unavailable", { status: 404 }), /unavailable for export/],
    [
      async () =>
        new Response(new Blob(["<svg><script>unsafe</script></svg>"], { type: "image/svg+xml" })),
      /cannot be embedded/,
    ],
    [
      async () =>
        new Response("body never read", {
          headers: { "content-type": "image/png", "content-length": "12000001" },
        }),
      /cannot be embedded/,
    ],
  ])
    await assert.rejects(exporter(fetch)(image()), expected);
});

test("an understated image length is bounded while reading and cancellation stops subsequent work", async () => {
  let canceled = false;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(12_000_001));
      },
      cancel() {
        canceled = true;
      },
    }),
    { headers: { "content-type": "image/png", "content-length": "1" } },
  );
  await assert.rejects(exporter(async () => response)(image()), /cannot be embedded/);
  assert.equal(canceled, true);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    exporter(() => assert.fail("Canceled export fetched imagery"))(image(), controller.signal),
    /Export canceled/,
  );
});
