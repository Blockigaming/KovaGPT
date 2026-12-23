import { safeImageUrl } from "./safe-image-url";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const RASTER_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export type ChatImageAttachmentHandler = (file: File, isCurrent: () => boolean) => Promise<void>;
export type ChatImageAttachmentRequest = {
  accept: (handler: ChatImageAttachmentHandler) => void;
  /** Optional: the composer also hands back a guarded "append text" function. */
  acceptText?: (append: (text: string) => void) => void;
};

/** Capture the current composer's own guarded file handler before any image read. */
export function prepareChatImageAttachment(
  principal: string,
  chatId: string,
): ChatImageAttachmentHandler {
  const boxes = document.querySelectorAll<HTMLElement>("[data-chat-image-context]");
  const target = Array.from(boxes).find((box) => {
    if (!box.getClientRects().length) return false;
    try {
      const context = JSON.parse(box.getAttribute("data-chat-image-context") ?? "null");
      return Array.isArray(context) && context[0] === principal && context[1] === chatId;
    } catch {
      return false;
    }
  });
  if (!target) throw new Error("Open this chat's message box before adding the image.");
  let attach: ChatImageAttachmentHandler | undefined;
  target.dispatchEvent(
    new CustomEvent<ChatImageAttachmentRequest>("kova:prepare-chat-image-attachment", {
      bubbles: true,
      detail: {
        accept: (handler) => {
          attach ??= handler;
        },
      },
    }),
  );
  if (!attach) throw new Error("The message box is not ready. Try again.");
  return attach;
}

/** Capture this chat's composer image handler and text appender together. */
export function prepareChatComposer(principal: string, chatId: string) {
  let appendText: ((text: string) => void) | undefined;
  const boxes = document.querySelectorAll<HTMLElement>("[data-chat-image-context]");
  const target = Array.from(boxes).find((box) => {
    if (!box.getClientRects().length) return false;
    try {
      const context = JSON.parse(box.getAttribute("data-chat-image-context") ?? "null");
      return Array.isArray(context) && context[0] === principal && context[1] === chatId;
    } catch {
      return false;
    }
  });
  if (!target) throw new Error("Open this chat's message box first.");
  let attach: ChatImageAttachmentHandler | undefined;
  target.dispatchEvent(
    new CustomEvent<ChatImageAttachmentRequest>("kova:prepare-chat-image-attachment", {
      bubbles: true,
      detail: {
        accept: (handler) => {
          attach ??= handler;
        },
        acceptText: (append) => {
          appendText ??= append;
        },
      },
    }),
  );
  if (!attach || !appendText) throw new Error("The message box is not ready. Try again.");
  return { attach, appendText };
}

export function chatImageUrl(src: string): string {
  const safe = safeImageUrl(src);
  if (!safe) throw new Error("This image is unavailable.");
  const parsed = new URL(safe, window.location.origin);
  if (parsed.username || parsed.password) throw new Error("This image is unavailable.");
  return safe;
}

/** A bounded marker, never an image payload or a signed URL in browser preferences. */
export function chatImageFingerprint(src: string): string {
  let first = 2166136261;
  let second = 5381;
  for (let i = 0; i < src.length; i++) {
    first = Math.imul(first ^ src.charCodeAt(i), 16777619);
    second = Math.imul(second, 33) ^ src.charCodeAt(i);
  }
  return `${(first >>> 0).toString(16)}-${(second >>> 0).toString(16)}-${src.length}`;
}

function current(allowed: () => boolean) {
  if (!allowed()) throw new DOMException("The image action was cancelled.", "AbortError");
}

function inlineImageBlob(src: string): Blob {
  const [header, encoded] = src.split(",", 2);
  const declared = header.slice(5).split(";", 1)[0].toLowerCase();
  const type = declared === "image/jpg" ? "image/jpeg" : declared;
  if (!RASTER_TYPES.has(type)) throw new Error("This image format is not supported.");
  const bytes = Uint8Array.from(atob(encoded), (value) => value.charCodeAt(0));
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES)
    throw new Error("This image is empty or larger than 8 MB.");
  return new Blob([bytes], { type });
}

export async function readChatImage(src: string, allowed: () => boolean): Promise<Blob> {
  current(allowed);
  const safe = chatImageUrl(src);
  // Inline images are already local. Decoding them does not require connect-src data:.
  if (safe.startsWith("data:")) return inlineImageBlob(safe);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(safe, {
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Could not read this image. Try opening it in a new tab.");
    const declared = (response.headers.get("content-type") ?? "").split(";", 1)[0].toLowerCase();
    const type = declared === "image/jpg" ? "image/jpeg" : declared;
    if (!RASTER_TYPES.has(type)) throw new Error("This image format is not supported.");
    if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES)
      throw new Error("This image is larger than 8 MB.");
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Could not read this image.");
    try {
      for (;;) {
        const next = await reader.read();
        current(allowed);
        if (next.done) break;
        size += next.value.byteLength;
        if (size > MAX_IMAGE_BYTES) throw new Error("This image is larger than 8 MB.");
        parts.push(new Uint8Array(next.value));
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
    if (!size) throw new Error("This image is empty.");
    current(allowed);
    return new Blob(parts, { type });
  } finally {
    clearTimeout(timer);
  }
}

async function imageCanvas(blob: Blob, maximumEdge: number, ratio = 1): Promise<HTMLCanvasElement> {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 16_777_216
    )
      throw new Error("This image is too large to copy or attach.");
    const scale = Math.min(ratio, maximumEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the image.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const pngBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare the image."))),
      "image/png",
    ),
  );

export function copyChatImage(src: string, allowed: () => boolean): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write)
    return Promise.reject(
      new Error("Image copying is unavailable in this browser. Download a copy instead."),
    );
  // Start the clipboard write in the user's gesture, including on Safari.
  const image = readChatImage(src, allowed).then(async (blob) => {
    const png = blob.type === "image/png" ? blob : await pngBlob(await imageCanvas(blob, 4096));
    current(allowed);
    return png;
  });
  // A denied clipboard write can reject before the image promise settles.
  void image.catch(() => {});
  return navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
}

export async function chatImageFile(src: string, allowed: () => boolean): Promise<File> {
  return chatImageBlobFile(
    await readChatImage(src, allowed),
    allowed,
    `kova-image-${chatImageFingerprint(src)}`,
  );
}

/** Prepare already authorized Library bytes with the same bounded image attachment policy. */
export async function chatImageBlobFile(
  source: Blob,
  allowed: () => boolean,
  name = "kova-image",
): Promise<File> {
  current(allowed);
  if (!RASTER_TYPES.has(source.type) || !source.size || source.size > MAX_IMAGE_BYTES)
    throw new Error("This image format or size is not supported.");
  let blob = source;
  if (blob.size > MAX_ATTACHMENT_BYTES) {
    const canvas = await imageCanvas(blob, 2048);
    blob = await pngBlob(canvas);
    while (blob.size > MAX_ATTACHMENT_BYTES && Math.max(canvas.width, canvas.height) > 768) {
      const smaller = document.createElement("canvas");
      smaller.width = Math.max(1, Math.floor(canvas.width * 0.7));
      smaller.height = Math.max(1, Math.floor(canvas.height * 0.7));
      const context = smaller.getContext("2d");
      if (!context) throw new Error("Could not prepare the image.");
      context.drawImage(canvas, 0, 0, smaller.width, smaller.height);
      canvas.width = smaller.width;
      canvas.height = smaller.height;
      canvas.getContext("2d")!.drawImage(smaller, 0, 0);
      blob = await pngBlob(canvas);
    }
  }
  current(allowed);
  if (blob.size > MAX_ATTACHMENT_BYTES)
    throw new Error("Could not fit this image into a chat attachment.");
  const extension = blob.type === "image/jpeg" ? "jpg" : blob.type.slice(6);
  const basename = name
    .replace(/\.[a-z0-9]+$/iu, "")
    .replace(/[\\/\p{Cc}]/gu, "_")
    .slice(0, 200);
  return new File([blob], `${basename || "kova-image"}.${extension}`, {
    type: blob.type,
  });
}

function clickImageLink(href: string, download?: string) {
  const link = document.createElement("a");
  link.href = href;
  link.rel = "noopener noreferrer";
  if (download) link.download = download;
  else link.target = "_blank";
  document.body.append(link);
  link.click();
  link.remove();
}

export async function downloadChatImage(src: string, allowed: () => boolean, ratio = 1) {
  const original = await readChatImage(src, allowed);
  const blob = ratio === 1 ? original : await pngBlob(await imageCanvas(original, 4096, ratio));
  current(allowed);
  const url = URL.createObjectURL(blob);
  const extension = blob.type === "image/jpeg" ? "jpg" : blob.type.slice(6);
  clickImageLink(url, `kova-image.${extension}`);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function openChatImage(src: string) {
  const safe = chatImageUrl(src);
  if (!safe.startsWith("data:")) {
    clickImageLink(safe);
    return;
  }
  // Browsers reject top-level data: navigation. A local raster blob opens normally.
  const url = URL.createObjectURL(inlineImageBlob(safe));
  clickImageLink(url);
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

export async function shareChatImage(src: string, allowed: () => boolean) {
  const file = await chatImageFile(src, allowed);
  if (!allowed()) return;
  if (!navigator.canShare?.({ files: [file] })) {
    await copyChatImage(src, allowed);
    return "copied";
  }
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
  }
}

import type { ImageEditStroke } from "./image-edit-pixels";
export type { ImageEditPoint, ImageEditStroke } from "./image-edit-pixels";

export async function cutOutChatImage(src: string, tolerance: number, allowed: () => boolean) {
  const { removeEdgeBackground } = await import("./image-background");
  const canvas = await imageCanvas(await readChatImage(src, allowed), 4096);
  current(allowed);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Could not prepare the image.");
  const { removePhotographicBackground } = await import("./image-segmentation");
  const segmented = await removePhotographicBackground(canvas, context, allowed);
  current(allowed);
  if (!segmented) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    if (!removeEdgeBackground(pixels, tolerance)) {
      throw new Error(
        "Could not separate the subject from the background. Try the eraser or adjust the tolerance.",
      );
    }
    context.putImageData(pixels, 0, 0);
  }
  const result = await pngBlob(canvas);
  current(allowed);
  return result;
}

export async function downloadEditedChatImage(
  src: string | Blob,
  strokes: ImageEditStroke[],
  allowed: () => boolean,
  aspectRatio?: number,
) {
  const canvas = await imageCanvas(
    typeof src === "string" ? await readChatImage(src, allowed) : src,
    4096,
  );
  current(allowed);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the image.");
  const { applyImageEditStrokes } = await import("./image-edit-pixels");
  current(allowed);
  applyImageEditStrokes(context, strokes);
  let output = canvas;
  if (aspectRatio) {
    output = document.createElement("canvas");
    const width = Math.max(canvas.width, canvas.height * aspectRatio);
    const height = Math.max(canvas.height, canvas.width / aspectRatio);
    const scale = Math.min(1, 4096 / Math.max(width, height));
    output.width = Math.round(width * scale);
    output.height = Math.round(height * scale);
    const resized = output.getContext("2d");
    if (!resized) throw new Error("Could not resize the image.");
    const drawWidth = canvas.width * scale;
    const drawHeight = canvas.height * scale;
    resized.drawImage(
      canvas,
      (output.width - drawWidth) / 2,
      (output.height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
  }
  const blob = await pngBlob(output);
  current(allowed);
  const url = URL.createObjectURL(blob);
  clickImageLink(url, "kova-image-edited.png");
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
