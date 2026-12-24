import { defineConfig, devices, type PlaywrightTestProject } from "@playwright/test";
import audit from "./playwright.interface-fit.config";

// Branded desktop browsers use real executables. iOS and iPadOS profiles
// exercise WebKit with touch, scale, orientation and mobile viewport behavior.
const target = process.env.KOVA_VOICE_TARGET;
if (process.env.KOVA_INTERFACE_AUDIT_SCOPE !== "voice" || process.env.KOVA_INTERFACE_ENGINE)
  throw new Error("Run the full Voice scope without an interface engine filter");
if (target !== "chrome" && target !== "msedge" && target !== "ios-webkit")
  throw new Error("Choose chrome, msedge or ios-webkit for Voice verification");

const projects: PlaywrightTestProject[] =
  target === "ios-webkit"
    ? [
        "iPhone SE",
        "iPhone 15",
        "iPhone 15 landscape",
        "iPhone 15 Pro Max",
        "iPad Pro 11",
        "iPad Pro 11 landscape",
      ].map((name) => {
        if (!devices[name]) throw new Error(`Missing device profile: ${name}`);
        return { name: `webkit-${name}`, use: { ...devices[name], browserName: "webkit" } };
      })
    : (audit.projects ?? [])
        .filter((project) => project.name?.startsWith("chromium-"))
        .map((project) => ({
          ...project,
          name: project.name!.replace("chromium-", target + "-"),
          use: { ...project.use, channel: target },
        }));
if (projects.length < (target === "ios-webkit" ? 6 : 9))
  throw new Error("Incomplete Voice browser coverage");
export default defineConfig({
  ...audit,
  projects,
  reporter: [
    ["list"],
    ["json", { outputFile: `test-results/voice-devices/${target}/results.json` }],
  ],
});
