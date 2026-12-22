import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/audit-log.tsx", import.meta.url), "utf8");

test("Activity summaries wrap to two lines so the result count stays visible on phones", () => {
  assert.match(
    source,
    /className="line-clamp-2 break-words text-sm text-muted-foreground">\s*\{tidyActivitySummary/,
  );
  assert.doesNotMatch(
    source,
    /className="truncate text-sm text-muted-foreground">\s*\{tidyActivitySummary/,
  );
});
