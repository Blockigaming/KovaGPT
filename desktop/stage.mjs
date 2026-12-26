// Run only in a disposable packaging checkout. Never accept a host from an IPC
// message, environment variable or deep link.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
const host = "ca-kovagpt-staging.happyocean-f22e668f.eastus.azurecontainerapps.io";
const local =
  process.env.KOVA_LOCAL_COPY === process.cwd() &&
  basename(process.cwd()).startsWith("kova-local-") &&
  dirname(fileURLToPath(import.meta.url)) === process.cwd();
if (
  (!local && process.env.GITHUB_ACTIONS !== "true") ||
  process.env.KOVA_BUILD_TARGET !== "staging"
)
  throw Error("Staging build only");
for (const file of [
  "policy.mjs",
  "computer-policy.mjs",
  "computer/preload.cjs",
  "computer.mjs",
  "main.mjs",
  "package.json",
]) {
  let source = readFileSync(file, "utf8");
  if (file === "package.json") {
    const pkg = JSON.parse(source);
    pkg.name = "kovagpt-desktop-staging";
    pkg.homepage = "https://" + host;
    pkg.build.artifactName = "KovaGPT-Staging-${version}-${os}-${arch}.${ext}";
    pkg.build.appId = "com.kovagpt.desktop.staging";
    pkg.build.productName = "KovaGPT Staging";
    delete pkg.build.protocols;
    source = JSON.stringify(pkg, null, 2);
  } else {
    source = source
      .replaceAll("kovagpt.com", host)
      .replaceAll("persist:kovagpt", "persist:kovagpt-staging")
      .replaceAll('"com.kovagpt.desktop"', '"com.kovagpt.desktop.staging"')
      .replace(
        'app.setName("KovaGPT");',
        'app.setName("KovaGPT Staging"); app.setPath("userData",join(app.getPath("appData"),"KovaGPT Staging"));',
      )
      .replace('if (app.isPackaged) app.setAsDefaultProtocolClient("kovagpt");', "")
      .replace('title: "KovaGPT",', 'title: "KovaGPT Staging",');
  }
  if (source.includes("https://kovagpt.com") || source.includes("setAsDefaultProtocolClient"))
    throw Error("Production binding remains in " + file);
  writeFileSync(file, source);
}
const { KOVA_URL, isKovaUrl, WEB_PREFERENCES } = await import("./policy.mjs");
if (
  KOVA_URL !== "https://" + host + "/" ||
  !isKovaUrl(KOVA_URL) ||
  isKovaUrl("https://kovagpt.com") ||
  WEB_PREFERENCES.partition !== "persist:kovagpt-staging"
)
  throw Error("Unsafe staging target");
