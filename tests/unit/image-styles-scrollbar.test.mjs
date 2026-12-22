import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("the image style row hides its scrollbar with real CSS", () => {
  const css = readFileSync("src/styles/images-collection.css", "utf8");
  assert.match(css, /\.kova-image-presets-scroll \{\s*scrollbar-width: none;/);
  assert.match(css, /\.kova-image-presets-scroll::-webkit-scrollbar \{\s*display: none;/);
  const page = readFileSync("src/components/ImageWorkspace.tsx", "utf8");
  assert.doesNotMatch(page, /scrollbar-none/, "Tailwind has no scrollbar-none utility here");
});
