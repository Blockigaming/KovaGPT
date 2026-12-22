import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../../src/routes/notifications.tsx", import.meta.url), "utf8");

test("Notifications search icon is centered and the search row controls match in height", () => {
  assert.match(
    page,
    /<Search className="pointer-events-none absolute left-3 top-1\/2 h-4 w-4 -translate-y-1\/2/,
  );
  assert.match(page, /placeholder="Search notifications"\n\s+className="h-10 w-full/);
  assert.match(page, /aria-label="Filter notifications"\s+className="min-h-10 /);
});
