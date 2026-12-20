import assert from "node:assert/strict";
import test from "node:test";
import { File } from "node:buffer";
import { loadUiModule, deferred, settle } from "../helpers/ui-state-harness.mjs";
import { safeImageUrl } from "../../src/lib/safe-image-url.ts";
import { normalizeChatPayload } from "../../src/lib/chat-ingress.server.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const generation = "33333333-3333-4333-8333-333333333333";
const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const context = { kind: "library", item: { id, content_generation: generation } };
const row = {
  ...context.item,
  item_type: "upload",
  title: "Notes",
  file_name: "Notes.txt",
  file_type: "text/plain",
  file_size: 12,
  content_text: "Private text",
  file_url: null,
  created_at: "2026-12-18T00:00:00Z",
};
function fixture({ item = row, guest = [], manualReader = false, read } = {}) {
  const calls = [],
    readers = [];
  class Reader {
    result = image;
    aborted = false;
    constructor() {
      readers.push(this);
    }
    readAsDataURL(file) {
      this.file = file;
      if (!manualReader) queueMicrotask(() => this.onload?.());
    }
    abort() {
      this.aborted = true;
      this.onabort?.();
    }
  }
  const { loadFreshChatAttachment } = loadUiModule(
    "src/lib/fresh-chat-attachment.ts",
    {
      "./guest-library": { loadGuestLibrary: () => guest },
      "./library-items-client": {
        readLibraryItemAtGeneration: async (...args) => {
          calls.push(["read", ...args]);
          return read ? read(...args) : item;
        },
      },
      "./safe-image-url": { safeImageUrl },
      "./library-selected-downloads": {
        readSelectedLibraryDownload: async (...args) => {
          calls.push(["download", ...args]);
          return new Blob(["png bytes"], { type: "image/png" });
        },
      },
      "./chat-image-actions": {
        readChatImage: async (...args) => {
          calls.push(["local-image", ...args]);
          return new Blob(["png bytes"], { type: "image/png" });
        },
        chatImageBlobFile: async (blob, current, name) => {
          calls.push(["convert", blob, current, name]);
          if (!current()) throw new DOMException("Canceled", "AbortError");
          return new File([blob], "preview.png", { type: "image/png" });
        },
      },
    },
    { AbortController, DOMException, Blob, File, FileReader: Reader, TextEncoder, Error },
  );
  return { load: loadFreshChatAttachment, calls, readers };
}
function ingress(attachment) {
  const wire =
    attachment.kind === "text_file"
      ? {
          kind: "text_file",
          name: attachment.name,
          content: attachment.textContent,
          fileType: attachment.fileType,
          size: attachment.size,
        }
      : attachment.kind === "library_file"
        ? {
            kind: "library_file",
            name: attachment.name,
            libraryItemId: attachment.libraryItemId,
            libraryContentGeneration: attachment.libraryContentGeneration,
            fileType: attachment.fileType,
            size: attachment.size,
          }
        : { kind: "image", dataUrl: attachment.dataUrl };
  return normalizeChatPayload({
    messages: [{ role: "user", content: "Use the attached file.", attachments: [wire] }],
  });
}

for (const mime of [
  "application/x-kova-chat",
  "application/x-kova-work",
  "application/pdf",
  "image/svg+xml",
  "unknown",
  "text/plain; charset=utf-8",
  "text/csv",
  "application/json",
  "application/vnd.excalidraw+json",
]) {
  test(`local textual ${mime} handoff preserves exact content and produces an ingress-valid attachment`, async () => {
    const f = fixture();
    const original = 'name,value\r\n"New York",3\r\n';
    const attachment = await f.load(
      { kind: "text", item: { name: "report.csv", text: original, mimeType: mime } },
      owner,
      new AbortController().signal,
    );
    assert.equal(attachment.textContent, original);
    assert.equal(attachment.kind, "text_file");
    assert.equal(attachment.status, "complete");
    assert.equal(attachment.size, Buffer.byteLength(original));
    assert.doesNotThrow(() => ingress(attachment));
    assert.equal(f.calls.length, 0);
  });
}

test("long or control-bearing local filenames are safe and retain their extension", async () => {
  const f = fixture();
  const name = `../${"q".repeat(300)}\u0000\n.csv`;
  const attachment = await f.load(
    { kind: "text", item: { name, text: "a,b\n1,2" } },
    owner,
    new AbortController().signal,
  );
  assert.equal(attachment.name.length, 255);
  assert.match(attachment.name, /\.csv$/);
  assert.doesNotMatch(attachment.name, /[\\/\p{Cc}]/u);
  assert.doesNotThrow(() => ingress(attachment));
});

for (const content of [
  "",
  undefined,
  null,
  { content: "wrong type" },
  "x".repeat(262145),
  "é".repeat(131073),
])
  test(`invalid or over-limit guest text is rejected before a completed attachment (${typeof content})`, async () => {
    const f = fixture({
      guest: [
        {
          id: `guest-${id}`,
          item_type: "document",
          file_name: "legacy.pdf",
          file_type: "application/pdf",
          content_text: content,
        },
      ],
    });
    await assert.rejects(
      f.load(
        { kind: "guest_library", item: { id: `guest-${id}` } },
        null,
        new AbortController().signal,
      ),
      /no readable content|too large/,
    );
    assert.equal(f.calls.length, 0);
  });

test("guest PDF extraction normalizes its textual transport without altering characters", async () => {
  const content = "Résumé\n\nExample text";
  const f = fixture({
    guest: [
      {
        id: `guest-${id}`,
        item_type: "upload",
        file_name: "source.pdf",
        file_type: "application/pdf",
        content_text: content,
      },
    ],
  });
  const attachment = await f.load(
    { kind: "guest_library", item: { id: `guest-${id}` } },
    null,
    new AbortController().signal,
  );
  assert.equal(attachment.fileType, "text/plain");
  assert.equal(attachment.textContent, content);
  assert.doesNotThrow(() => ingress(attachment));
});

test("a durable file is read through the requested owner and exact generation", async () => {
  const f = fixture();
  const signal = new AbortController().signal;
  const attachment = await f.load(context, owner, signal);
  assert.equal(f.calls[0][0], "read");
  assert.equal(f.calls[0][1], owner);
  assert.equal(f.calls[0][2], context.item);
  assert.equal(f.calls[0][3], signal);
  assert.equal(attachment.libraryItemId, id);
  assert.equal(attachment.libraryContentGeneration, generation);
  assert.equal(attachment.textContent, row.content_text);
  assert.equal(attachment.kind, "library_file");
  assert.doesNotThrow(() => ingress(attachment));
});

for (const item_type of ["image", "upload", "other"])
  test(`durable ${item_type} records with an image MIME become actual image attachments`, async () => {
    const f = fixture({
      item: {
        ...row,
        item_type,
        file_type: "image/png",
        file_url: "private-storage-reference",
        content_text: null,
      },
    });
    const attachment = await f.load(context, owner, new AbortController().signal);
    assert.deepEqual(
      f.calls.map(([kind]) => kind),
      ["read", "download", "convert"],
    );
    assert.equal(attachment.kind, "image");
    assert.equal(attachment.dataUrl, image);
    assert.equal(f.calls[1][1], owner);
    assert.equal(f.calls[1][2].kind, "image");
    assert.equal(f.readers[0].onload, null);
    assert.equal(f.readers[0].onabort, null);
    assert.doesNotThrow(() => ingress(attachment));
  });

for (const item_type of ["image", "upload"])
  test(`guest ${item_type} image uses the bounded local image conversion and never a remote read`, async () => {
    const f = fixture({
      guest: [
        { id: `guest-${id}`, item_type, file_type: "image/png", file_url: image, title: "Drawing" },
      ],
    });
    const attachment = await f.load(
      { kind: "guest_library", item: { id: `guest-${id}` } },
      null,
      new AbortController().signal,
    );
    assert.equal(attachment.kind, "image");
    assert.deepEqual(
      f.calls.map(([kind]) => kind),
      ["local-image", "convert"],
    );
    assert.doesNotThrow(() => ingress(attachment));
  });

for (const file_url of [
  "https://private.invalid/image.png",
  "data:image/svg+xml;base64,PHN2Zy8+",
  "javascript:alert(1)",
])
  test("guest images never fetch an external or executable saved URL", async () => {
    const f = fixture({ guest: [{ id: `guest-${id}`, item_type: "image", file_url }] });
    await assert.rejects(
      f.load(
        { kind: "guest_library", item: { id: `guest-${id}` } },
        null,
        new AbortController().signal,
      ),
      /saved image is unavailable/,
    );
    assert.equal(f.calls.length, 0);
  });

test("a guest reference cannot be read under an account and a durable reference cannot be read signed out", async () => {
  const f = fixture();
  const signal = new AbortController().signal;
  await assert.rejects(
    f.load({ kind: "guest_library", item: { id: `guest-${id}` } }, owner, signal),
    /signed-out workspace/,
  );
  await assert.rejects(f.load(context, null, signal), /Sign in/);
  assert.equal(f.calls.length, 0);
});

test("abort during the authorized metadata read prevents any late attachment or image read", async () => {
  const pending = deferred(),
    controller = new AbortController();
  const f = fixture({ read: () => pending.promise });
  const loading = f.load(context, owner, controller.signal);
  controller.abort();
  pending.resolve({ ...row, item_type: "image" });
  await assert.rejects(loading, { name: "AbortError" });
  assert.deepEqual(
    f.calls.map(([kind]) => kind),
    ["read"],
  );
});

test("abort during image serialization aborts FileReader and clears its handlers", async () => {
  const f = fixture({ item: { ...row, item_type: "image" }, manualReader: true });
  const controller = new AbortController();
  const loading = f.load(context, owner, controller.signal);
  await settle();
  assert.equal(f.readers.length, 1);
  controller.abort();
  await assert.rejects(loading, { name: "AbortError" });
  assert.equal(f.readers[0].aborted, true);
  assert.equal(f.readers[0].onload, null);
  assert.equal(f.readers[0].onerror, null);
  assert.equal(f.readers[0].onabort, null);
});

test("a FileReader failure rejects with a bounded public message and releases handlers", async () => {
  const f = fixture({ item: { ...row, item_type: "image" }, manualReader: true });
  const loading = f.load(context, owner, new AbortController().signal);
  await settle();
  f.readers[0].onerror();
  await assert.rejects(loading, /could not be read/);
  assert.equal(f.readers[0].onload, null);
  assert.equal(f.readers[0].onabort, null);
});

test("a drawing keeps its visible Library title instead of a storage UUID", async () => {
  const f = fixture({
    item: {
      ...row,
      item_type: "image",
      file_type: "image/png",
      title: "Drawing-example.png",
      file_name: id + ".png",
    },
  });
  await f.load(context, owner, new AbortController().signal);
  assert.equal(f.calls[2][3], "Drawing-example.png");
});
