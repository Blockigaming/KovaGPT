import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const output = ts.transpileModule(readFileSync("src/lib/library-document-preview.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadHelper(timer = setTimeout) {
  const exports = {};
  new Function("exports", "require", "setTimeout", output)(
    exports,
    (name) => assert.fail(`Unexpected module ${name}`),
    timer,
  );
  return exports;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const pdf = new Blob(["%PDF-1.7 synthetic fixture"], { type: "application/pdf" });

function fixture() {
  const calls = { starts: 0, parses: [], destroyed: 0, tasksDestroyed: 0 };
  const renderer = {
    getDocument(options) {
      calls.parses.push(options);
      return {
        promise: Promise.resolve({ numPages: 1 }),
        destroy: async () => {
          calls.tasksDestroyed++;
        },
      };
    },
    destroy() {
      calls.destroyed++;
    },
  };
  const loadRenderer = async () => {
    calls.starts++;
    return renderer;
  };
  return { calls, renderer, loadRenderer, scope: new AbortController() };
}

test("generated preview starts the renderer before PDF generation finishes", async () => {
  const { loadPdfPreview } = loadHelper();
  const f = fixture();
  const bytes = deferred();
  const pending = loadPdfPreview(() => bytes.promise, f.scope.signal, f.loadRenderer);
  const startsBeforeBytes = f.calls.starts;
  const parsesBeforeBytes = f.calls.parses.length;
  bytes.resolve(pdf);
  const preview = await pending;
  preview.destroy();
  assert.equal(startsBeforeBytes, 1);
  assert.equal(parsesBeforeBytes, 0);
  assert.equal(preview.pageCount, 1);
  assert.equal(f.calls.parses.length, 1);
  const options = f.calls.parses[0];
  assert.ok(options.data instanceof Uint8Array);
  assert.equal(options.useWorkerFetch, false);
  assert.equal(options.useWasm, false);
  assert.equal(options.enableXfa, false);
  assert.equal(options.url, undefined);
  assert.equal(f.calls.destroyed, 1);
  assert.equal(f.calls.tasksDestroyed, 1);
});

test("generated preview destroys its early worker when export fails", async () => {
  const { loadPdfPreview } = loadHelper();
  const f = fixture();
  const bytes = deferred();
  let readSignal;
  const pending = loadPdfPreview(
    (signal) => {
      readSignal = signal;
      return bytes.promise;
    },
    f.scope.signal,
    f.loadRenderer,
  );
  await tick();
  bytes.reject(new Error("Synthetic export failure"));
  await assert.rejects(pending, /Synthetic export failure/);
  assert.equal(readSignal.aborted, true);
  assert.equal(f.calls.destroyed, 1);
  assert.equal(f.calls.parses.length, 0);
});

test("invalid generated PDF bytes cannot enter the renderer", async () => {
  const { loadPdfPreview } = loadHelper();
  const f = fixture();
  await assert.rejects(
    loadPdfPreview(
      async () => new Blob(["Not a PDF document"], { type: "application/pdf" }),
      f.scope.signal,
      f.loadRenderer,
    ),
    /not a supported PDF/,
  );
  assert.equal(f.calls.parses.length, 0);
  assert.equal(f.calls.destroyed, 1);
});

test("aborting generated preview disposes a late renderer without parsing", async () => {
  const { loadPdfPreview } = loadHelper();
  const f = fixture();
  const bytes = deferred(),
    renderer = deferred();
  const pending = loadPdfPreview(
    () => bytes.promise,
    f.scope.signal,
    () => renderer.promise,
  );
  f.scope.abort();
  await assert.rejects(pending, { name: "AbortError" });
  renderer.resolve(f.renderer);
  bytes.resolve(pdf);
  await tick();
  assert.equal(f.calls.destroyed, 1);
  assert.equal(f.calls.parses.length, 0);
});

test("generated preview retains the deadline and aborts both preparation paths", async () => {
  let deadline;
  const { loadPdfPreview } = loadHelper((callback, milliseconds) => {
    deadline = { callback, milliseconds };
    return undefined;
  });
  const f = fixture();
  const bytes = deferred(),
    renderer = deferred();
  let readSignal;
  const pending = loadPdfPreview(
    (signal) => {
      readSignal = signal;
      return bytes.promise;
    },
    f.scope.signal,
    () => renderer.promise,
  );
  assert.equal(deadline.milliseconds, 25_000);
  deadline.callback();
  await assert.rejects(pending, /took too long/);
  assert.equal(readSignal.aborted, true);
  bytes.resolve(pdf);
  renderer.resolve(f.renderer);
  await tick();
  assert.equal(f.calls.destroyed, 1);
  assert.equal(f.calls.parses.length, 0);
});

test("Library validates owner-scoped original bytes before starting a renderer", async () => {
  const { loadLibraryPdfPreview } = loadHelper();
  const f = fixture();
  const bytes = deferred();
  const reads = [];
  const pending = loadLibraryPdfPreview(
    { ownerId: "owner-a", id: "item-a", generation: "generation-a", signal: f.scope.signal },
    {
      readOriginal: async (...args) => {
        reads.push(args);
        return bytes.promise;
      },
      loadRenderer: f.loadRenderer,
    },
  );
  assert.equal(f.calls.starts, 0);
  assert.deepEqual(reads[0].slice(0, 3), ["owner-a", "item-a", "generation-a"]);
  bytes.resolve(pdf);
  const preview = await pending;
  preview.destroy();
  assert.equal(f.calls.starts, 1);
  assert.equal(f.calls.destroyed, 1);
});
