import type { LibraryItem } from "./library.functions";
import { libraryModifiedAt } from "./library-detail";

/** A stored name that is only a random id, such as `1c49…-….png`, tells people nothing. */
const STORAGE_ID_FILENAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.[a-z0-9]{1,10})?$/i;

/** List metadata never substitutes the saved time for a missing modified time. */
export function libraryListMetadata(item: LibraryItem) {
  const storedName = item.file_name?.trim();
  return {
    filename: storedName && !STORAGE_ID_FILENAME.test(storedName) ? storedName : item.title,
    savedAt: item.created_at,
    modifiedAt: libraryModifiedAt(item.updated_at),
  };
}
