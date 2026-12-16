import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// The build swaps lucide-react for the app's own icon set, so TypeScript can accept an icon
// that the production build cannot find. Every runtime icon import must exist in that set.
const iconSet = readFileSync("src/components/ui/product-icons.tsx", "utf8");
const shipped = new Set([
  ...[...iconSet.matchAll(/export \{ (\w+)/g)].map((match) => match[1]),
  ...[...iconSet.matchAll(/export (?:const|function) (\w+)/g)].map((match) => match[1]),
]);

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|mjs)$/.test(name) ? [path] : [];
  });
}

test("every icon imported from lucide-react exists in the shipped icon set", () => {
  const missing = [];
  for (const path of files("src")) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)) {
      for (const part of match[1].split(",")) {
        const name = part.trim().replace(/\s+as\s+\w+$/, "");
        if (!name || name.startsWith("type ")) continue;
        if (!shipped.has(name)) missing.push(`${path}: ${name}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
