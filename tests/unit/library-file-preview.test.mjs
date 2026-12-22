import assert from "node:assert/strict";
import test from "node:test";
import { createHookHarness, deferred, loadUiModule, settle } from "../helpers/ui-state-harness.mjs";
import {
  browserStoragePrincipal,
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
} from "../../src/lib/principal-browser-storage.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const otherOwner = "22222222-2222-4222-8222-222222222222";
const id = "33333333-3333-4333-8333-333333333333";
const generation = "44444444-4444-4444-8444-444444444444";
const nextGeneration = "55555555-5555-4555-8555-555555555555";
const item = {
  id,
  content_generation: generation,
  content_revision: 2,
  title: "Revenue",
  file_name: "revenue.csv",
  file_type: "text/csv",
  file_size: 20,
  content_text: "Name,Total\nAda,20",
  item_type: "upload",
  file_url: null,
};

function clientFixture({ metadata, read, download, headers } = {}) {
  const calls = [],
    urls = [],
    revoked = [],
    clicks = [];
  const api = loadUiModule(
    "src/lib/library-file-preview-client.ts",
    {
      "@/integrations/supabase/client": {
        supabase: {
          from(table) {
            const query = { table, filters: [] };
            const builder = {
              select(value) {
                query.select = value;
                return this;
              },
              eq(key, value) {
                query.filters.push([key, value]);
                return this;
              },
              abortSignal(value) {
                query.signal = value;
                return this;
              },
              maybeSingle() {
                return this;
              },
              setHeader(key, value) {
                query.header = [key, value];
                calls.push(query);
                return Promise.resolve(
                  metadata ?? {
                    error: null,
                    status: 200,
                    data: { id, user_id: owner, content_generation: generation },
                  },
                );
              },
            };
            return builder;
          },
        },
      },
      "./library-original-client": {
        originalLibraryHeaders: async (...args) => {
          calls.push({ auth: args[0] });
          if (headers) return headers(...args);
          return { Authorization: "Bearer fixture-session", "X-Kova-Owner": args[0] };
        },
      },
      "./library-items-client": {
        readLibraryItemAtGeneration: async (...args) => {
          calls.push({ read: args.slice(0, 2), signal: args[2] });
          return read ? read(...args) : item;
        },
      },
      "./library-selected-downloads": {
        readSelectedLibraryDownload: async (...args) => {
          calls.push({ download: args.slice(0, 2) });
          return download ? download(...args) : new Blob(["png"], { type: "image/png" });
        },
        selectedLibraryDownloadSnapshot: (_ids, items) => ({
          entries: [
            {
              item: items[0],
              kind: items[0].original_generation
                ? "original"
                : items[0].item_type === "image"
                  ? "image"
                  : null,
            },
          ],
        }),
      },
    },
    {
      AbortController,
      AbortSignal,
      Blob,
      DOMException,
      URL: {
        createObjectURL(blob) {
          const url = `blob:preview-${urls.length}`;
          urls.push({ url, blob });
          return url;
        },
        revokeObjectURL(url) {
          revoked.push(url);
        },
      },
      document: {
        createElement() {
          return {
            click() {
              clicks.push({ name: this.download, url: this.href });
            },
            remove() {},
          };
        },
        body: { appendChild() {} },
      },
      window: {
        setTimeout(callback) {
          callback();
          return 1;
        },
      },
    },
  );
  return { ...api, calls, urls, revoked, clicks };
}

test("legacy preview resolves only owner-bound identity metadata before reading the canonical generation", async () => {
  const f = clientFixture();
  const result = await f.readLibraryFilePreview(owner, { id }, new AbortController().signal);
  const query = f.calls.find((value) => value.table);
  assert.equal(query.table, "user_library_items");
  assert.equal(query.select, "id,user_id,content_generation");
  assert.deepEqual(query.filters, [
    ["user_id", owner],
    ["id", id],
  ]);
  assert.deepEqual(query.header, ["Authorization", "Bearer fixture-session"]);
  const read = f.calls.find((value) => value.read).read;
  assert.equal(read[0], owner);
  assert.equal(read[1].id, id);
  assert.equal(read[1].content_generation, generation);
  assert.equal(result.source.text, item.content_text);
  assert.equal(result.source.name, "revenue.csv");
  assert.equal(f.calls.filter((value) => value.auth).length, 3);
  assert.equal(f.urls.length, 0);
});

test("explicit file generations never fall back to current metadata after version failure", async () => {
  const f = clientFixture({
    read: async (_owner, reference) => {
      assert.equal(reference.content_generation, generation);
      throw new Error("generation changed");
    },
  });
  await assert.rejects(
    f.readLibraryFilePreview(
      owner,
      { id, contentGeneration: generation },
      new AbortController().signal,
    ),
    /generation changed/,
  );
  assert.equal(f.calls.filter((value) => value.table).length, 0);
  assert.equal(f.calls.filter((value) => value.read).length, 1);
  await assert.rejects(
    f.resolveLibraryPreviewGeneration(
      owner,
      { id, contentGeneration: "" },
      new AbortController().signal,
    ),
    /version is invalid/,
  );
  assert.equal(f.calls.filter((value) => value.table).length, 0);
});

test("legacy metadata rejects wrong owner, missing item and malformed version before any content read", async () => {
  for (const data of [
    null,
    { id, user_id: otherOwner, content_generation: generation },
    { id, user_id: owner, content_generation: "invalid" },
  ]) {
    const f = clientFixture({ metadata: { error: null, status: 200, data } });
    await assert.rejects(f.readLibraryFilePreview(owner, { id }, new AbortController().signal));
    assert.equal(f.calls.filter((value) => value.read).length, 0);
  }
});

test("late private image bytes cannot become an object URL after owner/source cancellation", async () => {
  const waiting = deferred();
  let current = true;
  const f = clientFixture({
    read: async () => ({
      ...item,
      item_type: "image",
      file_type: "image/png",
      file_url: "private/path.png",
    }),
    download: () => waiting.promise,
  });
  const reading = f.readLibraryFilePreview(
    owner,
    { id, contentGeneration: generation },
    new AbortController().signal,
    () => current,
  );
  await settle();
  current = false;
  waiting.resolve(new Blob(["png"], { type: "image/png" }));
  await assert.rejects(reading, { name: "AbortError" });
  assert.equal(f.urls.length, 0);
  const success = clientFixture({
    read: async () => ({
      ...item,
      item_type: "image",
      file_type: "image/png",
      file_url: "private/path.png",
    }),
  });
  const resource = await success.readLibraryFilePreview(
    owner,
    { id, contentGeneration: generation },
    new AbortController().signal,
  );
  assert.equal(resource.source.imageUrl, "blob:preview-0");
  resource.dispose();
  resource.dispose();
  assert.deepEqual(success.revoked, ["blob:preview-0"]);
});

test("original download uses real bytes and checks owner again before handoff; canceled bytes never download", async () => {
  const original = { ...item, file_name: "revenue.xlsx", original_generation: nextGeneration };
  const f = clientFixture({
    download: async () =>
      new Blob(["original workbook bytes"], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
  });
  await f.downloadLibraryFilePreview(owner, original, new AbortController().signal, () => true);
  assert.equal(f.clicks[0].name, "revenue.xlsx");
  assert.equal(await f.urls[0].blob.text(), "original workbook bytes");
  assert.equal(f.calls.at(-1).auth, owner);
  const waiting = deferred();
  let current = true;
  const canceled = clientFixture({ download: () => waiting.promise });
  const pending = canceled.downloadLibraryFilePreview(
    owner,
    original,
    new AbortController().signal,
    () => current,
  );
  current = false;
  waiting.resolve(new Blob(["old account data"]));
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(canceled.clicks.length, 0);
  assert.equal(canceled.urls.length, 0);
});

test("text download verifies displayed revision and does not disguise extracted binary text", async () => {
  const f = clientFixture({ read: async () => ({ ...item, file_name: "legacy.xlsx" }) });
  await f.downloadLibraryFilePreview(
    owner,
    { ...item, file_name: "legacy.xlsx" },
    new AbortController().signal,
    () => true,
  );
  assert.equal(f.clicks[0].name, "legacy.xlsx.extracted.txt");
  assert.equal(await f.urls[0].blob.text(), item.content_text);
  const changed = clientFixture({ read: async () => ({ ...item, content_revision: 3 }) });
  await assert.rejects(
    changed.downloadLibraryFilePreview(owner, item, new AbortController().signal, () => true),
    /changed/,
  );
  assert.equal(changed.clicks.length, 0);
});

test("preview hook hides an old owner synchronously, disposes late results and clears encoded principal events", async () => {
  const hooks = createHookHarness(),
    requests = [],
    listeners = new Map(),
    disposed = [];
  const { useLibraryFilePreview } = loadUiModule(
    "src/hooks/use-library-file-preview.ts",
    {
      react: hooks.react,
      "@/lib/library-file-preview-client": {
        readLibraryFilePreview: (...args) => {
          const value = deferred();
          requests.push({ args, ...value });
          return value.promise;
        },
        downloadLibraryFilePreview: async () => {},
      },
      "@/lib/principal-browser-storage.mjs": {
        isPrincipalBrowserStorageClearedEvent,
        PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
      },
    },
    {
      AbortController,
      window: {
        addEventListener(name, callback) {
          listeners.set(name, callback);
        },
        removeEventListener(name) {
          listeners.delete(name);
        },
      },
    },
  );
  const first = { ownerId: owner, itemId: id, contentGeneration: generation, enabled: true };
  hooks.render(useLibraryFilePreview, first);
  requests[0].resolve({
    item,
    source: { name: "owner A.csv", text: "secret A" },
    dispose: () => disposed.push("A"),
  });
  await settle();
  assert.equal(hooks.render(useLibraryFilePreview, first).source.text, "secret A");
  const second = { ...first, ownerId: otherOwner };
  const changed = hooks.render(useLibraryFilePreview, second);
  assert.equal(changed.source, null);
  assert.equal(changed.status, "loading");
  assert.ok(requests[0].args[2].aborted);
  assert.deepEqual(disposed, ["A"]);
  requests[1].resolve({
    item,
    source: { name: "owner B.csv", text: "secret B" },
    dispose: () => disposed.push("B"),
  });
  await settle();
  assert.equal(hooks.render(useLibraryFilePreview, second).source.text, "secret B");
  listeners.get(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT)({
    detail: { principal: browserStoragePrincipal(owner) },
  });
  assert.equal(hooks.render(useLibraryFilePreview, second).source.text, "secret B");
  listeners.get(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT)({
    detail: { principal: browserStoragePrincipal(otherOwner) },
  });
  const cleared = hooks.render(useLibraryFilePreview, second);
  assert.equal(cleared.source, null);
  assert.equal(cleared.status, "error");
  assert.equal(cleared.download, undefined);
  hooks.unmount();
});

test("preview hook disposes a late source after close and never makes a new request while closed", async () => {
  const hooks = createHookHarness(),
    waiting = deferred();
  let reads = 0,
    disposed = 0;
  const { useLibraryFilePreview } = loadUiModule(
    "src/hooks/use-library-file-preview.ts",
    {
      react: hooks.react,
      "@/lib/library-file-preview-client": {
        readLibraryFilePreview: () => {
          reads++;
          return waiting.promise;
        },
        downloadLibraryFilePreview: async () => {},
      },
      "@/lib/principal-browser-storage.mjs": {
        isPrincipalBrowserStorageClearedEvent,
        PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
      },
    },
    { AbortController, window: { addEventListener() {}, removeEventListener() {} } },
  );
  const props = { ownerId: owner, itemId: id, enabled: true };
  hooks.render(useLibraryFilePreview, props);
  assert.equal(hooks.render(useLibraryFilePreview, { ...props, enabled: false }).source, null);
  waiting.resolve({
    item,
    source: { name: "late.csv", text: "hidden" },
    dispose: () => disposed++,
  });
  await settle();
  const closed = hooks.render(useLibraryFilePreview, { ...props, enabled: false });
  assert.equal(closed.source, null);
  assert.equal(closed.status, "idle");
  assert.equal(reads, 1);
  assert.equal(disposed, 1);
  hooks.unmount();
});
