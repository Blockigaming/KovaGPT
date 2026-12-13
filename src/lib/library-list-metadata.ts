import type { LibraryItem } from "./library.functions";
import { libraryModifiedAt } from "./library-detail";

/** A stored name that is only a random id, such as `1c49…-….png`, tells people nothing. */
const STORAGE_ID_FILENAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.[a-z0-9]{1,10})?$/i;

/** The name people see for a file: its stored name, unless that is only a random id. */
export function libraryFileDisplayName(item: Pick<LibraryItem, "file_name" | "title">) {
  const storedName = item.file_name?.trim();
  return storedName && !STORAGE_ID_FILENAME.test(storedName) ? storedName : item.title;
}

/** List metadata never substitutes the saved time for a missing modified time. */
export function libraryListMetadata(item: LibraryItem) {
  return {
    filename: libraryFileDisplayName(item),
    savedAt: item.created_at,
    modifiedAt: libraryModifiedAt(item.updated_at),
  };
}
