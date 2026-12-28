import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import "../native/edge/prepare.mjs";
const run = (args) => execFileSync("cmake", args, { stdio: "inherit" });
const dir = "../native/edge/build";
run([
  "-S",
  "../native/edge",
  "-B",
  dir,
  "-DCMAKE_BUILD_TYPE=Release",
  ...(process.platform === "darwin"
    ? ["-DCMAKE_OSX_ARCHITECTURES=" + (process.arch === "arm64" ? "arm64" : "x86_64")]
    : []),
]);
run(["--build", dir, "--config", "Release", "--target", "kova_edge", "--parallel", "2"]);
const win = process.platform === "win32";
const file = win ? "kova_edge.exe" : "kova_edge";
copyFileSync(dir + (win ? "/Release/" : "/") + file, "../native/edge/bundle/" + file);
