import assert from "node:assert/strict";
import test from "node:test";
import { removeEdgeBackground } from "../../src/lib/image-background.ts";

test("backdrop removal preserves enclosed foreground pixels of the same color", () => {
  const width = 7,
    height = 7;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const offset = (x, y) => (y * width + x) * 4;
  for (let y = 2; y <= 4; y++) {
    for (let x = 2; x <= 4; x++) {
      if (x === 3 && y === 3) continue;
      data.set([30, 64, 175, 255], offset(x, y));
    }
  }
  data.set([225, 225, 225, 255], offset(1, 3));
  assert.equal(removeEdgeBackground({ width, height, data }, 42), true);
  assert.equal(data[offset(0, 0) + 3], 0);
  assert.equal(data[offset(3, 3) + 3], 255);
  assert.deepEqual([...data.slice(offset(2, 2), offset(2, 2) + 4)], [30, 64, 175, 255]);
  assert.ok(data[offset(1, 3) + 3] > 0 && data[offset(1, 3) + 3] < 255);
});

test("a uniform image yields no subject and is rejected", () => {
  const data = new Uint8ClampedArray(5 * 5 * 4).fill(255);
  assert.equal(removeEdgeBackground({ width: 5, height: 5, data }, 42), false);
});
