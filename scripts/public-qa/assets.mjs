import assert from "node:assert/strict";
import { join, relative } from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const origin = "http://127.0.0.1:4189";
const get = (url) =>
  fetch(url, {
    headers: { "accept-encoding": "identity" },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

export async function compareAsset(path, response, expected) {
  assert.equal(response.status, 200, path + " status " + response.status);
  const length = response.headers.get("content-length");
  if (length !== null && Number(length) !== expected.length) {
    await response.body?.cancel();
    throw Error(
      path + " advertised " + length + " bytes but the build contains " + expected.length,
    );
  }
  const body = Buffer.from(await response.arrayBuffer());
  assert.ok(body.equals(expected), path + " response differs from built file");
}

if (import.meta.main) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await get(origin + "/terms");
      await response.body?.cancel();
      assert.equal(response.status, 200);
      break;
    } catch (error) {
      if (attempt >= 60) throw error;
      await sleep(500);
    }
  }
  const root = "dist/client/";
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter(
    (entry) =>
      entry.isFile() &&
      (relative(root, join(entry.parentPath, entry.name)).startsWith("assets/") ||
        /\.(?:png|jpe?g|webp|avif|svg)$/i.test(entry.name)),
  );
  assert.ok(
    files.some((f) => f.name.endsWith(".css")) && files.some((f) => f.name.endsWith(".js")),
  );
  for (let index = 0; index < files.length; index += 6) {
    await Promise.all(
      files.slice(index, index + 6).map(async (f) => {
        const path = join(f.parentPath, f.name);
        const href =
          "/" + relative("dist/client", path).split("/").map(encodeURIComponent).join("/");
        const expected = readFileSync(path);
        const response = await get(origin + href);
        await compareAsset(href, response, expected);
      }),
    );
  }
  console.log("Verified " + files.length + " compiled browser assets over HTTP.");
}
