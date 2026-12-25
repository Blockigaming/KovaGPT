import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

// Build natively on the Intel and Apple Silicon runners before packaging.
// The app and the offline fixture use the same executable.
if (process.platform === "darwin") {
  mkdirSync("native-build", { recursive: true });
  execFileSync(
    "/usr/bin/xcrun",
    [
      "clang",
      "-fobjc-arc",
      "-O2",
      "-framework",
      "Foundation",
      "-framework",
      "ApplicationServices",
      "-framework",
      "CoreGraphics",
      "macos-controls.m",
      "-o",
      "native-build/kova-ax",
    ],
    { stdio: "inherit" },
  );
}
