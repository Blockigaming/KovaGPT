import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, copyFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const root = fileURLToPath(new URL("./", import.meta.url));
const expected = "0f16e5ebc31514dbdb0e0c736ed6d28c2b086de689afb0f1ab1f7a2ad2eff43e";
const source =
  "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q3_K_S.gguf";
const dir = join(root, "bundle");
await mkdir(dir, { recursive: true });
const destination = join(dir, "qwen.gguf");
async function valid(file) {
  const hash = createHash("sha256");
  try {
    for await (const bytes of createReadStream(file)) hash.update(bytes);
    return hash.digest("hex") === expected;
  } catch {
    return false;
  }
}
if (!(await valid(destination))) {
  const temp = destination + "." + process.pid;
  try {
    const response = await fetch(source, { signal: AbortSignal.timeout(900000) });
    if (!response.ok || !response.body) throw Error("Model download failed: " + response.status);
    await pipeline(response.body, createWriteStream(temp, { flags: "wx" }));
    if (!(await valid(temp))) throw Error("Model checksum mismatch");
    await rename(temp, destination);
  } finally {
    await rm(temp, { force: true });
  }
}
for (const name of ["Qwen-LICENSE.txt", "llama-LICENSE.txt", "NOTICE.txt"])
  await copyFile(join(root, name), join(dir, name));
