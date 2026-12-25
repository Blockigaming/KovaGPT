import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/routes/developers.console.tsx", import.meta.url),
  "utf8",
);

test("the stored spending limits table pads its cells so headers do not run together", () => {
  assert.match(
    source,
    /<table className="w-full min-w-\[520px\] text-left text-sm \[&_td\]:p-2 \[&_th\]:whitespace-nowrap \[&_th\]:p-2">\s*<thead>\s*<tr>\s*<th>Account<\/th>/,
  );
});
