import { supabase } from "@/integrations/supabase/client";
import { originalLibraryHeaders } from "./library-original-client";
import { readLibraryItemAtGeneration } from "./library-items-client";
import {
  readSelectedLibraryDownload,
  selectedLibraryDownloadSnapshot,
} from "./library-selected-downloads";
import type { LibraryItem } from "./library.functions";
import type { PreviewSource } from "./file-preview.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
export type LibraryFilePreviewReference = { id: string; contentGeneration?: string };
export type LibraryFilePreviewResource = {
  item: LibraryItem;
  source: PreviewSource;
  dispose: () => void;
};

/** Legacy chat references have an ID only; resolve metadata under the checked owner's RLS. */
export async function resolveLibraryPreviewGeneration(
  owner: string,
  reference: LibraryFilePreviewReference,
  signal: AbortSignal,
) {
  if (!UUID.test(owner) || !UUID.test(reference.id))
    throw new Error("This Library file reference is invalid.");
  if (reference.contentGeneration !== undefined) {
    if (!UUID.test(reference.contentGeneration))
      throw new Error("This Library file version is invalid.");
    // An explicit generation is never silently replaced with a newer one.
    return reference.contentGeneration;
  }
  const current = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const headers = await originalLibraryHeaders(owner, current);
  current.throwIfAborted();
  const result = await supabase
    .from("user_library_items")
    .select("id,user_id,content_generation")
    .eq("user_id", owner)
    .eq("id", reference.id)
    .abortSignal(current)
    .maybeSingle()
    .setHeader("Authorization", headers.Authorization);
  current.throwIfAborted();
  await originalLibraryHeaders(owner, current);
  current.throwIfAborted();
  if (
    result.error ||
    !Number.isInteger(result.status) ||
    result.status < 200 ||
    result.status >= 300
  )
    throw new Error("This Library file could not be loaded. Try again.");
  if (!result.data) throw new Error("This Library file is no longer available to this account.");
  // The deployed generation column predates the generated browser Database type.
  // Keep the read narrow, then validate its unknown wire shape before using it.
  const data: unknown = result.data;
  if (typeof data !== "object" || data === null || Array.isArray(data))
    throw new Error("This Library file version could not be verified.");
  const row = data as Record<string, unknown>;
  if (
    row.id !== reference.id ||
    row.user_id !== owner ||
    typeof row.content_generation !== "string" ||
    !UUID.test(row.content_generation)
  )
    throw new Error("This Library file version could not be verified.");
  return row.content_generation;
}

/** Read only after the user opens a file. No shared or persistent private-content cache. */
export async function readLibraryFilePreview(
  owner: string,
  reference: LibraryFilePreviewReference,
  signal: AbortSignal,
  isCurrent: () => boolean = () => true,
): Promise<LibraryFilePreviewResource> {
  const current = AbortSignal.any([signal, AbortSignal.timeout(50_000)]);
  const check = () => {
    current.throwIfAborted();
    if (!isCurrent()) throw new DOMException("The file preview was canceled.", "AbortError");
  };
  check();
  const generation = await resolveLibraryPreviewGeneration(owner, reference, current);
  check();
  const item = await readLibraryItemAtGeneration(
    owner,
    { id: reference.id, content_generation: generation },
    current,
  );
  check();
  await originalLibraryHeaders(owner, current);
  check();
  const source: PreviewSource = {
    name: item.file_name || item.title || "Library file",
    mimeType: item.file_type,
    size: item.file_size,
    text: item.content_text,
    textKind: item.original_generation ? "extracted" : "original",
  };
  let imageUrl: string | null = null;
  if ((item.item_type === "image" || item.file_type?.startsWith("image/")) && item.file_url) {
    const blob = await readSelectedLibraryDownload(
      owner,
      { item, kind: "image", reason: null },
      current,
      isCurrent,
    );
    check();
    await originalLibraryHeaders(owner, current);
    check();
    if (!/^image\/(?:png|jpe?g|webp|gif)$/iu.test(blob.type))
      throw new Error("This image preview is unsupported.");
    imageUrl = URL.createObjectURL(blob);
    source.imageUrl = imageUrl;
    source.mimeType = blob.type;
  }
  let disposed = false;
  return {
    item,
    source,
    dispose: () => {
      if (!disposed && imageUrl) URL.revokeObjectURL(imageUrl);
      disposed = true;
    },
  };
}

/** Download the verified original when it exists; never give extracted text a binary extension. */
export async function downloadLibraryFilePreview(
  owner: string,
  item: LibraryItem,
  signal: AbortSignal,
  isCurrent: () => boolean,
) {
  const current = AbortSignal.any([signal, AbortSignal.timeout(50_000)]);
  const check = () => {
    current.throwIfAborted();
    if (!isCurrent()) throw new DOMException("The file download was canceled.", "AbortError");
  };
  check();
  const entry = selectedLibraryDownloadSnapshot([item.id], [item], owner).entries[0];
  let blob: Blob;
  let name = item.file_name || item.title || "Library file";
  if (entry?.kind) blob = await readSelectedLibraryDownload(owner, entry, current, isCurrent);
  else {
    const fresh = await readLibraryItemAtGeneration(owner, item, current);
    check();
    if (fresh.content_revision !== item.content_revision)
      throw new Error("This file changed. Reopen its preview before downloading.");
    if (typeof fresh.content_text !== "string")
      throw new Error("This item has no downloadable file.");
    blob = new Blob([fresh.content_text], { type: "text/plain;charset=utf-8" });
    if (/\.(?:pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|gif)$/iu.test(name) || item.original_generation)
      name += ".extracted.txt";
    else if (!/\.[a-z0-9]{1,8}$/iu.test(name)) name += ".txt";
  }
  check();
  await originalLibraryHeaders(owner, current);
  check();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = name.replace(/[\\/\p{Cc}]/gu, "_").slice(0, 240);
    link.hidden = true;
    document.body.appendChild(link);
    check();
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}
