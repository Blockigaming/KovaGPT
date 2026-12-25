import { defineConfig } from "@playwright/test";
import runtime from "./playwright.browser.config";
import inline from "./playwright.inline-content.config";
const channel = process.env.ENGINE;
if (channel !== "chrome" && channel !== "msedge")
  throw Error("Expected installed Chrome or Edge");
const components = process.env.COMPONENTS === "true";
const config = components ? runtime : inline;
const base = components ? [{ name: channel, use: {} }] : inline.projects!;
export default defineConfig({
  ...config,
  projects: base.map((project) => ({
    ...project,
    use: { ...project.use, browserName: "chromium", channel },
  })),
  outputDir: components
    ? "test-results/component-captures"
    : "test-results/page-captures",
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: components
          ? "test-results/component-results.json"
          : "test-results/page-results.json",
      },
    ],
  ],
  use: {
    ...config.use,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
