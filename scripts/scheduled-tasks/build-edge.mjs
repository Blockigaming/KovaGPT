// Build a separate, inert Supabase CLI workdir. No deploy, network, or secret reads.
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export async function buildTaskEdge(workdir) {
  const root = join(workdir, "supabase");
  const dir = join(root, "functions", "scheduled-execution");
  const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
  const { outputFiles, metafile } = await build({
    entryPoints: ["scripts/scheduled-tasks/edge-worker.mjs"],
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    packages: "external",
    banner: { js: 'import process from "node:process"; import { Buffer } from "node:buffer";' },
    define: { "import.meta.env": "{}" },
  });
  const imports = {};
  for (const { path } of Object.values(metafile.outputs)[0].imports) {
    if (path.startsWith("node:")) continue;
    const version = lock.packages["node_modules/" + path]?.version;
    if (!version) throw new Error("Unpinned edge dependency: " + path);
    imports[path] = "npm:" + path + "@" + version;
  }
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "index.js"), outputFiles[0].contents);
  await writeFile(join(dir, "deno.json"), JSON.stringify({ imports }, null, 2) + "\n");
  const project = await readFile("supabase/config.toml", "utf8");
  await writeFile(
    join(root, "config.toml"),
    project.trim() +
      `
[functions.scheduled-execution]
verify_jwt = true
entrypoint = "./functions/scheduled-execution/index.js"
`,
  );
  return dir;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildTaskEdge("artifacts/task-edge");
}
