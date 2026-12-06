import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const named = (language: string, name: string, content: string) =>
  [`~~~${language} filename="${name}"`, content, "~~~"].join("\n");

test("generated files render source, format data and download real Office files", async ({
  page,
}, info) => {
  test.skip(!["desktop-1440x900", "phone-390x844"].includes(info.project.name));
  const files = [
    { extension: "docx", path: "word/document.xml", body: "Site report" },
    { extension: "xlsx", path: "xl/worksheets/sheet1.xml", body: "Revenue" },
    { extension: "pptx", path: "ppt/slides/slide1.xml", body: "Next steps" },
  ];
  await fixture(page, "dark", true, true, "plus", {
    preserveStorageOnReload: true,
    savedMessages: [
      { id: "request", role: "user", content: "Create files for the site report" },
      {
        id: "reply",
        role: "assistant",
        content: [
          named(
            "text",
            "CMakeLists.txt",
            "cmake_minimum_required(VERSION 3.20)\nproject(SiteReport)",
          ),
          named("tsv", "results.tsv", "Name\tNotes\nSite report\tReady, reviewed, confirmed"),
          ...files.map(({ extension, body }) =>
            named(extension, `site-report.${extension}`, `# ${body}`),
          ),
        ].join("\n\n"),
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const pane = page.locator("#result-pane");
  const openFile = (name: string) =>
    page.getByRole("button", {
      name: new RegExp(`^Open ${name.replaceAll(".", "\\.")} in preview`),
    });

  await openFile("CMakeLists.txt").click();
  const code = pane.getByLabel("CMake source of CMakeLists.txt");
  await expect(code).toContainText("project(SiteReport)");
  await expect(code).toHaveAttribute("data-file-numbers", "true");
  await pane.getByRole("button", { name: "Line numbers", exact: true }).click();
  await expect(code).not.toHaveAttribute("data-file-numbers", "true");
  await pane.getByRole("button", { name: "Wrap lines", exact: true }).click();
  await expect(code).toHaveAttribute("data-file-wrap", "true");
  const sourceDownload = page.waitForEvent("download");
  await pane.getByRole("button", { name: "Download", exact: true }).click();
  const source = await sourceDownload;
  expect(source.suggestedFilename()).toBe("CMakeLists.txt");
  expect(await readFile((await source.path())!, "utf8")).toBe(
    "cmake_minimum_required(VERSION 3.20)\nproject(SiteReport)",
  );
  await pane.getByRole("button", { name: "Close preview" }).click();

  await openFile("results.tsv").click();
  await expect(pane.getByRole("columnheader", { name: "Notes" })).toBeVisible();
  await expect(pane.getByRole("cell", { name: "Ready, reviewed, confirmed" })).toBeVisible();
  await pane.getByRole("button", { name: "Close preview" }).click();

  for (const { extension, path, body } of files) {
    const filename = `site-report.${extension}`;
    await openFile(filename).click();
    await expect(pane.getByRole("heading", { name: body })).toBeVisible();
    await pane.getByRole("button", { name: "More file actions" }).click();
    const pending = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: `Download ${filename}` }).click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe(filename);
    const bytes = await readFile((await download.path())!);
    const members = unzipSync(bytes);
    expect(strFromU8(members[path])).toContain(body);
    await pane.getByRole("button", { name: "Close preview" }).click();
  }
});
