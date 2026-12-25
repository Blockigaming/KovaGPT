import { createContext } from "react";

type LibraryImageSave = {
  expectedOwnerId: string;
  imageUrl: string;
  title: string;
  source: "upload";
  idempotencyKey: string;
};

type AttachmentViewerServiceBindings = {
  owner: string | null;
  resolveLibraryPreviewGeneration: typeof import("@/lib/library-file-preview-client").resolveLibraryPreviewGeneration;
  libraryItemsRequest: typeof import("@/lib/library-items-client").libraryItemsRequest;
  saveImage: (options: { data: LibraryImageSave }) => Promise<{ id: string }>;
  requestImage: (
    ownerId: string,
    path: string,
    signal: AbortSignal,
    body?: unknown,
  ) => Promise<{ response: Response; body: Record<string, unknown> }>;
};

const unavailable = async (): Promise<never> => {
  throw new Error("Attachment action is unavailable.");
};

export const AttachmentViewerServices = createContext<AttachmentViewerServiceBindings>({
  owner: null,
  resolveLibraryPreviewGeneration: unavailable,
  libraryItemsRequest: unavailable,
  saveImage: unavailable,
  requestImage: unavailable,
});
