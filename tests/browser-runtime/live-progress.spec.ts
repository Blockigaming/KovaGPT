import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

declare global {
  interface Window {
    advanceProgress: () => void;
  }
}

test.use(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } }
    : {},
);

let bundle = "";
let css = "";
test.beforeAll(async () => {
  css = await readFile("src/components/prompt-activity.css", "utf8");
  const result = await build({
    stdin: {
      contents: `
        import React, { useState } from "react";
        import { createRoot } from "react-dom/client";
        import { MessageActivityList } from "./src/components/MessageActivityList";
        const started = [
          { activityId: "intro", tool: "progress", presentation: "commentary", label: "I’m working through the next step.", status: "done" },
          { activityId: "search", tool: "search_web", label: "Searching the web", status: "running" },
          { activityId: "site-0", parentId: "search", tool: "read_source", hostname: "github.com", label: "Opening github.com", status: "running" },
        ];
        function Harness() {
          const [rows, setRows] = useState(started);
          window.advanceProgress = () => setRows((old) => [
            old[0],
            old[1],
            { ...old[2], label: "Opened github.com", status: "done" },
            { activityId: "site-1", parentId: "search", tool: "read_source", hostname: "example.com", label: "Found a source on example.com", status: "done" },
          ]);
          return <section aria-label="Progress preview"><MessageActivityList activities={rows} /></section>;
        }
        createRoot(document.getElementById("root")).render(<Harness />);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    define: { "import.meta.env": "{}" },
    loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl", ".webp": "dataurl" },
  });
  bundle = result.outputFiles[0].text;
});

test("progress sentences and website rows keep their order while a search is running", async ({
  page,
}) => {
  await page.route("https://preview.invalid/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.goto("https://preview.invalid/");
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: bundle });
  const progress = page.getByRole("region", { name: "Progress preview" });
  await expect(progress.getByText("Opening github.com")).toBeVisible();
  await expect(progress.locator('img[data-brand="github"]')).toHaveCount(1);
  await page.evaluate(() => window.advanceProgress());
  await expect(progress.locator("li")).toHaveText([
    "I’m working through the next step.",
    /In progress: Searching the web/,
    /Completed: Opened github\.com/,
    /Completed: Found a source on example\.com/,
  ]);
  await expect(progress.locator('[data-nested="true"]')).toHaveCount(2);
  await expect(progress.locator('[data-status="running"]')).toHaveCount(1);
});
