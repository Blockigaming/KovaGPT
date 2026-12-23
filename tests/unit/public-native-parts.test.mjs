import assert from "node:assert/strict";
import test from "node:test";
import { nativePages, verifyNative } from "../../scripts/public-qa/native-parts.mjs";

const sha = "a".repeat(40);
for (const target of ["Mac", "Android", "iPhone", "iPad"]) {
  test(target + " requires 50 unique pages in both themes on one commit", () => {
    const read = (part) =>
      nativePages(target, part).flatMap(([i, route]) =>
        ["light", "dark"].map((theme) => ({
          target,
          theme,
          sha,
          page: i + 1,
          route,
          state: { touch: 1 },
          touchState: { touch: 1 },
        })),
      );
    verifyNative(target, sha, read);
    assert.equal(nativePages(target, 0).length, 50);
    assert.throws(() => verifyNative(target, sha, (part) => read(part).slice(1)));
    assert.throws(() => verifyNative(target, sha, (part) => [...read(part), read(part)[0]]));
    assert.throws(() => verifyNative(target, "b".repeat(40), read));
    assert.throws(() => verifyNative(target, sha, () => [{ ...read(1)[0], failure: "error" }]));
    assert.throws(() => nativePages(target, 11));
  });
}
