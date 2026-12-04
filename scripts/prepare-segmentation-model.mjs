import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/segmentation/", import.meta.url));
const runtime = resolve(root, "ort-1.31.1");
const expectedSize = 4_574_861;
const expectedHash = "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8";
const model = resolve(root, "u2netp-309c8469.onnx");
const source = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx";

function authentic(bytes) {
  return (
    bytes.byteLength === expectedSize &&
    createHash("sha256").update(bytes).digest("hex") === expectedHash
  );
}

await mkdir(runtime, { recursive: true });
const require = createRequire(import.meta.url);
const runtimeDist = dirname(require.resolve("onnxruntime-web/ort-wasm-simd-threaded.mjs"));
for (const asset of [
  "ort.wasm.min.mjs",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]) {
  await copyFile(resolve(runtimeDist, asset), resolve(runtime, asset));
}

const existing = await readFile(model).catch(() => Buffer.alloc(0));
if (!authentic(existing)) {
  const response = await fetch(source, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body) throw new Error("Could not download the U²-Net model.");
  const reader = response.body.getReader();
  const bytes = Buffer.alloc(expectedSize);
  let offset = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > bytes.byteLength)
        throw new Error("Unexpected U²-Net model size.");
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== expectedSize || !authentic(bytes))
    throw new Error("U²-Net model checksum failed.");
  const temporary = `${model}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    await rename(temporary, model);
  } finally {
    await rm(temporary, { force: true });
  }
}
