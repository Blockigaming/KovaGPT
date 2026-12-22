import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const files = readFileSync(new URL("../../src/routes/files.tsx", import.meta.url), "utf8");
const metadata = readFileSync(
  new URL("../../src/lib/library-list-metadata.ts", import.meta.url),
  "utf8",
);

test("Files rows show the item title when the stored name is only a storage id", () => {
  assert.match(metadata, /export function libraryFileDisplayName/);
  assert.match(files, /\{libraryFileDisplayName\(item\)\}<\/div>/);
  assert.match(files, /aria-label=\{`Select \$\{libraryFileDisplayName\(item\)\}`\}/);
  assert.doesNotMatch(files, />\{item\.file_name \?\? item\.title\}</);
});

test("The Files search box matches the Duplicates button's height", () => {
  assert.match(files, /<label className="relative flex flex-1">/);
  assert.match(files, /className="h-auto min-h-9 w-full self-stretch pl-9"/);
});
