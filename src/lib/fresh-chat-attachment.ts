import type { PendingAttachment } from "@/components/ChatInput";
import type { FreshChatContext } from "./fresh-chat-handoff.mjs";
import { loadGuestLibrary } from "./guest-library";
import { readLibraryItemAtGeneration } from "./library-items-client";
import { safeImageUrl } from "./safe-image-url";
import { readSelectedLibraryDownload } from "./library-selected-downloads";
import { chatImageBlobFile, readChatImage } from "./chat-image-actions";

// Match the text-file ingress limit without importing server code into the browser.
const TEXT_MAX_BYTES = 256 * 1024;
const TEXT_MIME = /^(?:text\/[a-z0-9!#$&^_.+-]+|application\/(?:json|vnd\.excalidraw\+json))$/iu;
const MIME = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/iu;

function attachmentName(...values: unknown[]) {
  const original = values.find((value) => typeof value === "string" && value.trim());
  const value =
    typeof original === "string" ? original.trim().replace(/[\\/\p{Cc}]/gu, "_") : "Saved file";
  if (value.length <= 255) return value;
  const extension = value.match(/\.[a-z0-9]{1,16}$/iu)?.[0] ?? "";
  return `${value.slice(0, 255 - extension.length)}${extension}`;
}

function storedMime(value: unknown) {
  if (typeof value !== "string") return undefined;
  const normalized = value.split(";", 1)[0].trim().toLowerCase();
  return normalized.length <= 100 && MIME.test(normalized) ? normalized : undefined;
}

function textAttachment(name: string, content: unknown, mimeType: unknown): PendingAttachment {
  if (typeof content !== "string" || !content.length)
    throw new Error("This saved file has no readable content.");
  if (content.length > TEXT_MAX_BYTES)
    throw new Error("This text file is too large to attach. Choose a smaller file.");
  const size = new TextEncoder().encode(content).byteLength;
  if (size > TEXT_MAX_BYTES)
    throw new Error("This text file is too large to attach. Choose a smaller file.");
  const mime = storedMime(mimeType);
  return {
    kind: "text_file",
    source: "library",
    name,
    textContent: content,
    dataUrl: "",
    fileType: mime && TEXT_MIME.test(mime) ? mime : "text/plain",
    size,
    status: "complete",
  };
}

function imageItem(item: { item_type?: unknown; file_type?: unknown }) {
  return (
    item.item_type === "image" ||
    (typeof item.file_type === "string" && /^image\//iu.test(item.file_type))
  );
}

const imageDataUrl = (file: File, signal: AbortSignal) =>
  new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      reader.onload = reader.onerror = reader.onabort = null;
    };
    const fail = (error: Error) => {
      cleanup();
      reject(error);
    };
    const canceled = () => new DOMException("The attachment was canceled.", "AbortError");
    const abort = () => {
      reader.abort();
      fail(canceled());
    };
    signal.addEventListener("abort", abort, { once: true });
    reader.onload = () => {
      if (signal.aborted) return fail(canceled());
      const value = safeImageUrl(reader.result);
      if (!value?.startsWith("data:image/"))
        return fail(new Error("This image could not be attached."));
      cleanup();
      resolve(value);
    };
    reader.onerror = () => fail(new Error("This image could not be read."));
    reader.onabort = () => fail(canceled());
    try {
      reader.readAsDataURL(file);
    } catch {
      fail(new Error("This image could not be read."));
    }
  });

async function imageAttachment(
  bytes: Blob,
  name: string,
  signal: AbortSignal,
): Promise<PendingAttachment> {
  signal.throwIfAborted();
  const file = await chatImageBlobFile(bytes, () => !signal.aborted, name);
  signal.throwIfAborted();
  const dataUrl = await imageDataUrl(file, signal);
  signal.throwIfAborted();
  return {
    kind: "image",
    source: "library",
    name: file.name,
    fileType: file.type,
    size: file.size,
    dataUrl,
    status: "complete",
  };
}

/** Re-read the chosen item under its current owner instead of trusting staged file contents. */
export async function loadFreshChatAttachment(
  context: Exclude<FreshChatContext, { kind: "project" }>,
  owner: string | null,
  signal: AbortSignal,
): Promise<PendingAttachment> {
  signal.throwIfAborted();
  if (context.kind === "text")
    return textAttachment(
      attachmentName(context.item.name),
      context.item.text,
      context.item.mimeType,
    );
  if (context.kind === "guest_library") {
    if (owner !== null) throw new Error("This item belongs to the signed-out workspace.");
    const items = loadGuestLibrary();
    const item = Array.isArray(items) ? items.find((entry) => entry?.id === context.item.id) : null;
    if (!item) throw new Error("This saved item is no longer available.");
    const name = attachmentName(item.file_name, item.title);
    if (imageItem(item)) {
      const image = safeImageUrl(item.file_url);
      if (!image?.startsWith("data:image/"))
        throw new Error("This saved image is unavailable. Open Library to choose it again.");
      // Guest bytes stay local and use the same bounded raster conversion as durable images.
      const bytes = await readChatImage(image, () => !signal.aborted);
      return imageAttachment(bytes, attachmentName(item.title, name), signal);
    }
    return textAttachment(name, item.content_text, item.file_type);
  }
  if (context.kind !== "library") throw new Error("This saved item cannot be attached.");
  if (!owner) throw new Error("Sign in to attach this Library item.");
  const item = await readLibraryItemAtGeneration(owner, context.item, signal);
  signal.throwIfAborted();
  const name = attachmentName(item.file_name, item.title);
  if (imageItem(item)) {
    const bytes = await readSelectedLibraryDownload(
      owner,
      { item, kind: "image", reason: null },
      signal,
      () => !signal.aborted,
    );
    return imageAttachment(bytes, attachmentName(item.title, name), signal);
  }
  signal.throwIfAborted();
  const size =
    typeof item.file_size === "number" &&
    Number.isFinite(item.file_size) &&
    item.file_size >= 0 &&
    item.file_size <= 512 * 1024 * 1024
      ? item.file_size
      : undefined;
  return {
    kind: "library_file",
    source: "library",
    libraryItemId: item.id,
    libraryContentGeneration: item.content_generation,
    name,
    dataUrl: "",
    textContent: typeof item.content_text === "string" ? item.content_text : undefined,
    fileType: storedMime(item.file_type),
    size,
    createdAt: typeof item.created_at === "string" ? item.created_at : undefined,
    status: "complete",
  };
}
