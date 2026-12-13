import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const detail = loadUiModule("src/lib/library-detail.ts", {});
const { libraryListMetadata } = loadUiModule("src/lib/library-list-metadata.ts", {
  "./library-detail": detail,
});
const { displayLibraryTitle } = loadUiModule("src/lib/library-title.ts", {});

test("a stored name that is only a random id is not shown as the file name", () => {
  const item = {
    title: "Drawing-1c49fd69.png",
    file_name: "ff652b0b-5de8-4b86-885f-15fa4f946564.png",
    created_at: "2026-11-13T00:00:00Z",
  };
  assert.equal(libraryListMetadata(item).filename, item.title);
  assert.equal(
    libraryListMetadata({ ...item, file_name: "holiday-photo.png" }).filename,
    "holiday-photo.png",
  );
});

test("older saved titles show without Markdown emphasis around them", () => {
  assert.equal(displayLibraryTitle("_Request failed (HTTP 502)_"), "Request failed (HTTP 502)");
  assert.equal(displayLibraryTitle("**Plan**"), "Plan");
  assert.equal(displayLibraryTitle("snake_case_name"), "snake_case_name");
  assert.equal(displayLibraryTitle("_draft"), "_draft");
  assert.equal(displayLibraryTitle("Normal title"), "Normal title");
});

test("Library rows use the display title in both views", () => {
  const source = readFileSync("src/routes/library.tsx", "utf8");
  assert.match(source, /spec400-library-row-title">\{displayLibraryTitle\(item\.title\)\}/);
  assert.match(source, /kova-file-title">\{displayLibraryTitle\(item\.title\)\}/);
});

test("Library rows name each saved type in plain words", () => {
  const source = readFileSync("src/routes/library.tsx", "utf8");
  assert.doesNotMatch(source, /item\.item_type\.replace\(\/_\/g, " "\)/);
  assert.match(source, /chat_artifact: "Saved reply"/);
  assert.match(source, /other: "Saved item"/);
  for (const lang of ["ar", "de", "es", "fr", "ja", "ko", "pt-BR"]) {
    const labels = JSON.parse(readFileSync(`src/lib/app-labels/${lang}.json`, "utf8"));
    for (const key of ["Saved reply", "Website draft", "Saved item"])
      assert.ok(labels[key], `${lang} ${key}`);
  }
});
