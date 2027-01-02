import assert from "node:assert/strict";
import { pointers, routes, themes, tiers } from "./matrix.mjs";

// Playwright partitions fully parallel tests into contiguous ranges, giving
// any remainder to the first shards. Keep one case for every route in each
// range. The primary pointer also exercises the keyboard, so alternate it
// on adjacent routes and exchange the theme pairing every two routes.
export function controlShards(pages, fixtures) {
  const count = pointers.length * themes.length;
  assert.equal(count, 4);
  assert.equal(pages.length, routes.length * count);
  // Independent destination register, support, then direct and resumed accounts.
  const methods = pointers.length + 1;
  assert.equal(fixtures.length, 1 + themes.length * methods * (1 + 2 * tiers.length));
  const shards = Array.from({ length: count }, () => Array(routes.length).fill(null));
  for (const page of pages) {
    const { index, theme, input } = page;
    assert.ok(Number.isInteger(index) && index >= 0 && index < routes.length);
    assert.ok(pointers.includes(input) && themes.includes(theme));
    const pointerGroup = (pointers.indexOf(input) + index) % 2;
    const themeGroup = (themes.indexOf(theme) + index + Math.floor(index / 2)) % 2;
    const shard = shards[2 * themeGroup + pointerGroup];
    assert.equal(shard[index], null, "Duplicate page, theme and pointer");
    shard[index] = page;
  }
  for (const shard of shards) assert.ok(shard.every(Boolean));
  // Start the long destination sweep alongside page work instead of leaving
  // it until the other workers have drained their queues.
  fixtures.forEach((fixture, index) => {
    const shard = shards[index % count];
    if (index === 0) shard.unshift(fixture);
    else shard.push(fixture);
  });
  return shards;
}
