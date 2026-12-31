import { test, expect, type Page } from "@playwright/test";
import { build } from "esbuild";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { png } from "../helpers/image-fixture.mjs";

const root = process.cwd();
const csv =
  "Name,Amount,Notes\n" +
  Array.from(
    { length: 120 },
    (_, index) =>
      `Person ${index + 1},${(index + 1) * 25},${index === 0 ? '"quoted, value"' : "Saved value"}`,
  ).join("\n");
const log =
  "<script>window.__previewExecuted = true</script>\n" +
  Array.from(
    { length: 220 },
    (_, index) =>
      `2026-12-18 INFO event-${index + 1}: A line of diagnostic text that stays inside the preview, including <img src=x onerror=alert(1)> as inert text.`,
  ).join("\n");
const drawing = JSON.stringify({
  type: "excalidraw",
  version: 2,
  elements: [
    {
      type: "rectangle",
      x: 10,
      y: 10,
      width: 200,
      height: 100,
      strokeColor: "#1d4ed8",
      backgroundColor: "#dbeafe",
      strokeWidth: 2,
    },
    {
      type: "text",
      x: 35,
      y: 45,
      width: 140,
      height: 30,
      text: "Draft",
      fontSize: 24,
      strokeColor: "#172554",
    },
    {
      type: "arrow",
      x: 220,
      y: 60,
      width: 90,
      height: 0,
      points: [
        [0, 0],
        [90, 0],
      ],
      strokeColor: "#475569",
      strokeWidth: 2,
    },
    {
      type: "ellipse",
      x: 330,
      y: 10,
      width: 140,
      height: 100,
      strokeColor: "#047857",
      backgroundColor: "#d1fae5",
    },
    {
      type: "text",
      x: 345,
      y: 45,
      width: 110,
      height: 30,
      text: "Review",
      fontSize: 24,
      strokeColor: "#064e3b",
    },
    { type: "embeddable", x: 0, y: 0, link: "https://external-content.invalid/never-load" },
  ],
});
const imageUrl = `data:image/png;base64,${png(400, 200, false).toString("base64")}`;
const bundled = await build({
  stdin: {
    contents: `
    import React, {useEffect,useState} from "react";
    import {createRoot} from "react-dom/client";
    import {ChatTextAttachment} from "./src/components/ChatTextAttachment";
    import {TypedFilePreview,FileAttachmentThumbnail} from "./src/components/TypedFilePreview";
    import {prepareExcalidrawAttachment} from "./src/lib/excalidraw-scene.mjs";
    import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "./src/components/ui/dialog";
    const sources={image:{name:"wide-image.png",mimeType:"image/png",imageUrl:${JSON.stringify(imageUrl)}},drawing:{name:"workflow.excalidraw",text:prepareExcalidrawAttachment(${JSON.stringify(drawing)}).text},owner:{name:"account.log",text:"Owner A private preview"},unsupported:{name:"archive.zip"}};
    function App(){
      const [selected,setSelected]=useState(null),[full,setFull]=useState(false),[owner,setOwner]=useState("A");
      useEffect(()=>{window.__switchPreviewOwner=()=>setOwner("B")},[]);
      const source=selected==="owner"?{...sources.owner,text:"Owner "+owner+" private preview"}:sources[selected];
      return <main className="spec400-chat-workspace fixture-workspace"><section id="conversation-pane" className="spec400-conversation-pane fixture-chat"><h1>Files in this chat</h1><div className="fixture-attachments">
        <ChatTextAttachment attachment={{kind:"text_file",name:"revenue.csv",fileType:"text/csv",content:${JSON.stringify(csv)}}} onAsk={()=>true}/>
        <ChatTextAttachment attachment={{kind:"text_file",name:"server.log",fileType:"text/plain",content:${JSON.stringify(log)}}} onAsk={()=>true}/>
        {Object.entries(sources).map(([key,entry])=><button type="button" className="fixture-card" key={key} onClick={()=>{setFull(false);setSelected(key)}}><FileAttachmentThumbnail source={entry}/><span>{entry.name}</span></button>)}
      </div><p>Choose a file to preview its contents.</p></section><div className="kova-attachment-preview-divider"/><div id="chat-attachment-preview-dock" className="kova-attachment-preview-dock"/>
      <Dialog attachmentPreview={full?"fullscreen":true} open={!!selected} onOpenChange={value=>{if(!value)setSelected(null)}}><DialogContent attachmentPreview={full?"fullscreen":true} className="spec400-attachment-preview kova-typed-attachment-preview"><DialogHeader className="sr-only"><DialogTitle>{source?.name||"File preview"}</DialogTitle><DialogDescription>File contents</DialogDescription></DialogHeader>{source&&<TypedFilePreview source={source} scope={owner+":"+selected} onClose={()=>setSelected(null)} fullscreen={full} onToggleFullscreen={()=>setFull(value=>!value)}/>}</DialogContent></Dialog>
      </main>;
    }
    function LibraryFixture(){
      const [open,setOpen]=useState(false);
      return <div className="kova-app-shell kova-phone-workspace relative flex h-[100dvh] w-full overflow-hidden bg-[var(--surface-workspace)] text-foreground" data-ui="modern"><nav className="fixture-library-rail" aria-label="Library navigation">K</nav><div className="kova-app-content flex-1 min-w-0 flex flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)]"><main className="kova-page kova-secondary-page kova-core-page kova-directory kova-file-directory kova-library-page spec400-management spec400-library"><h1>Library</h1><button type="button" onClick={()=>setOpen(true)}>Preview Library log</button><div id="library-attachment-preview-dock"/>
        <Dialog attachmentPreview="library" open={open} onOpenChange={setOpen}><DialogContent attachmentPreview="library" className="kova-library-text-viewer" closeLabel="Close preview"><DialogTitle className="sr-only">Library log</DialogTitle><DialogDescription className="sr-only">Preview the selected Library file.</DialogDescription><TypedFilePreview source={{name:"library.log",mimeType:"text/plain",text:${JSON.stringify(log)}}} scope="library:test" onClose={()=>setOpen(false)}/></DialogContent></Dialog>
      </main></div></div>;
    }
    createRoot(document.getElementById("root")).render(new URL(location.href).searchParams.get("view")==="library"?<LibraryFixture/>:<App/>);
  `,
    resolveDir: root,
    loader: "tsx",
  },
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  outfile: "file-preview.js",
  alias: { "lucide-react": path.resolve(root, "src/components/ui/product-icons.tsx") },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "silent",
});
const script = bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
const componentCss = bundled.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";
const compiler = await compile(await readFile(path.join(root, "src/styles.css"), "utf8"), {
  base: path.join(root, "src"),
  from: path.join(root, "src/styles.css"),
  onDependency() {},
  shouldRewriteUrls: false,
});
// Match the production Tailwind optimizer, which can combine individual translate
// declarations with transform and otherwise leave dialog utility offsets active.
const css =
  optimize(compiler.build(new Scanner({ sources: compiler.sources }).scan()), {
    file: "styles.css",
    minify: true,
  }).code + componentCss;

async function boot(page: Page, theme: "light" | "dark", view: "chat" | "library" = "chat") {
  const errors: string[] = [],
    external: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://file-preview.test") {
      external.push(url.href);
      return route.abort();
    }
    if (/^\/fonts\/[a-zA-Z0-9_.-]+\.woff2$/.test(url.pathname)) {
      try {
        return route.fulfill({
          contentType: "font/woff2",
          body: await readFile(path.join(root, "public", url.pathname)),
        });
      } catch {
        return route.abort();
      }
    }
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en" class="${theme === "dark" ? "dark" : ""}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>`,
    });
  });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.goto(`https://file-preview.test/?view=${view}`, { waitUntil: "domcontentloaded" });
  await page.addStyleTag({
    content:
      css +
      ".fixture-workspace{height:100dvh;overflow:hidden}.fixture-chat{padding:24px;gap:20px;overflow:auto}.fixture-chat h1{font-size:22px;font-weight:600}.fixture-attachments{display:flex;flex-wrap:wrap;align-items:flex-start;gap:12px}.fixture-card{display:flex;flex-direction:column;gap:8px;padding:8px;background:var(--muted);border-radius:12px;font-size:12px}.fixture-card>span{max-width:120px;overflow:hidden;text-overflow:ellipsis}.fixture-chat>p{font-size:14px;color:var(--muted-foreground)}.fixture-library-rail{width:60px;flex:none}",
  });
  await page.addScriptTag({ content: script });
  await expect(
    page.getByRole("button", {
      name: view === "library" ? "Preview Library log" : "revenue.csv",
      exact: true,
    }),
  ).toBeVisible();
  return { errors, external };
}

for (const theme of ["light", "dark"] as const)
  for (const viewport of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "phone", width: 390, height: 844 },
  ]) {
    test(`${theme} ${viewport.name}: typed file previews retain real data, controls and dock geometry`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      const { errors, external } = await boot(page, theme);
      const screenshots = path.resolve(root, "test-results/file-preview", testInfo.project.name);
      await mkdir(screenshots, { recursive: true });
      const wide = viewport.width >= 1024;
      const screenshot = (name: string) =>
        page.screenshot({
          path: path.join(screenshots, `${theme}-${viewport.name}-${name}.png`),
          fullPage: true,
        });
      await expect(page.locator('[data-thumbnail-kind="table"]').first()).toBeVisible();
      await page.getByRole("button", { name: "revenue.csv", exact: true }).click();
      const table = page.getByRole("dialog", { name: "revenue.csv", exact: true });
      await expect(table).toHaveAttribute("data-attachment-preview", wide ? "docked" : "full");
      const box = (await table.boundingBox())!;
      if (wide) {
        const chat = (await page.locator("#conversation-pane").boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(chat.x + chat.width);
        expect(box.width).toBeGreaterThan(500);
      } else
        expect([
          Math.round(box.x),
          Math.round(box.y),
          Math.round(box.width),
          Math.round(box.height),
        ]).toEqual([0, 0, viewport.width, viewport.height]);
      await expect(table.getByRole("columnheader")).toHaveText(["Row", "Name", "Amount", "Notes"]);
      await expect(table.getByRole("columnheader", { name: "Row", exact: true })).toHaveCSS(
        "white-space",
        "nowrap",
      );
      expect(
        (await table.getByRole("columnheader", { name: "Row", exact: true }).boundingBox())!.width,
      ).toBeGreaterThanOrEqual(56);
      await expect(table.getByRole("cell", { name: "quoted, value", exact: true })).toBeVisible();
      await expect(table.locator("tbody tr")).toHaveCount(50);
      await screenshot("csv");
      await table.getByRole("button", { name: "Next rows", exact: true }).click();
      await expect(table.getByRole("cell", { name: "Person 51", exact: true })).toBeVisible();
      const fileOptions = table.getByLabel("File options", { exact: true });
      await fileOptions.click();
      await table.getByRole("button", { name: "Zoom in", exact: true }).click();
      await expect(table.getByRole("button", { name: "Reset zoom" })).toHaveText("125%");
      await fileOptions.click();
      const download = page.waitForEvent("download");
      await table.getByRole("button", { name: "Download file", exact: true }).click();
      const downloaded = await download;
      expect(downloaded.suggestedFilename()).toBe("revenue.csv");
      expect(await readFile((await downloaded.path())!, "utf8")).toBe(csv);
      if (wide) {
        await table.getByRole("button", { name: "Expand preview", exact: true }).click();
        const expanded = page.getByRole("dialog", { name: "revenue.csv", exact: true });
        await expect(expanded).toHaveAttribute("data-expanded-preview", "");
        await expect(expanded).toHaveAttribute("data-attachment-preview", "docked");
        await expect
          .poll(async () => (await expanded.boundingBox())!.width)
          .toBeGreaterThan(box.width);
        await expanded.getByRole("button", { name: "Exit full view", exact: true }).click();
        await expect(expanded).not.toHaveAttribute("data-expanded-preview", "");
        await expect(expanded).toHaveAttribute("data-attachment-preview", "docked");
      }
      await page
        .getByRole("dialog", { name: "revenue.csv", exact: true })
        .getByRole("button", { name: "Close preview", exact: true })
        .click();
      await page.getByRole("button", { name: "server.log", exact: true }).click();
      const text = page.getByRole("dialog", { name: "server.log", exact: true });
      const continuous = text.locator(".kova-reference-continuous-text");
      await expect(continuous).toBeVisible();
      expect((await continuous.textContent())?.split("\n")).toEqual(log.split("\n"));
      await expect(text.locator(".typed-file-stage script, .typed-file-stage img")).toHaveCount(0);
      const textOptions = text.getByLabel("File options", { exact: true });
      await textOptions.click();
      const wrap = text.getByRole("checkbox", { name: "Wrap lines" });
      await wrap.uncheck();
      await expect(continuous).not.toHaveAttribute("data-wrap", "true");
      await wrap.check();
      await expect(continuous).toHaveAttribute("data-wrap", "true");
      await textOptions.click();
      await screenshot("log");
      const scroll = text.locator(".typed-file-stage");
      await scroll.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      expect(
        await scroll.evaluate(
          (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2,
        ),
      ).toBe(true);
      await text.getByRole("button", { name: "Close preview", exact: true }).click();
      await page.getByRole("button", { name: "wide-image.png", exact: true }).click();
      const image = page.getByRole("dialog", { name: "wide-image.png", exact: true });
      await expect(image.getByRole("img", { name: "wide-image.png", exact: true })).toBeVisible();
      const raster = image.locator(".typed-file-image");
      const ratio = await raster.evaluate((element: HTMLImageElement) => ({
        natural: element.naturalWidth / element.naturalHeight,
        fit: getComputedStyle(element).objectFit,
      }));
      expect(ratio.natural).toBe(2);
      expect(ratio.fit).toBe("contain");
      // Measure the actual painted black PNG, not its potentially letterboxed CSS box.
      const rasterScreenshot = await raster.screenshot();
      const painted = await page.evaluate(async (base64) => {
        const screenshot = new Image();
        screenshot.src = "data:image/png;base64," + base64;
        await screenshot.decode();
        const canvas = document.createElement("canvas");
        canvas.width = screenshot.naturalWidth;
        canvas.height = screenshot.naturalHeight;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(screenshot, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let left = canvas.width,
          top = canvas.height,
          right = -1,
          bottom = -1;
        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            if (pixels[i] <= 4 && pixels[i + 1] <= 4 && pixels[i + 2] <= 4) {
              left = Math.min(left, x);
              right = Math.max(right, x);
              top = Math.min(top, y);
              bottom = Math.max(bottom, y);
            }
          }
        }
        return { width: right - left + 1, height: bottom - top + 1 };
      }, rasterScreenshot.toString("base64"));
      expect(painted.width).toBeGreaterThan(50);
      expect(painted.height).toBeGreaterThan(25);
      expect(Math.abs(painted.width - painted.height * 2)).toBeLessThanOrEqual(3);
      await screenshot("image");
      await image.getByRole("button", { name: "Close preview", exact: true }).click();
      await page.getByRole("button", { name: "workflow.excalidraw", exact: true }).click();
      const scene = page.getByRole("dialog", { name: "workflow.excalidraw", exact: true });
      await expect(scene.getByRole("img", { name: "workflow.excalidraw" })).toBeVisible();
      await expect(scene.getByText("Sanitized drawing", { exact: true })).toBeVisible();
      await expect(
        scene.getByText(
          "1 embedded or unsupported drawing element is not included in this preview.",
          { exact: true },
        ),
      ).toBeVisible();
      await screenshot("drawing");
      await scene.getByRole("button", { name: "Close preview", exact: true }).click();
      await page.getByRole("button", { name: "account.log", exact: true }).click();
      await expect(
        page.getByRole("dialog").getByText("Owner A private preview", { exact: true }),
      ).toBeVisible();
      await page.evaluate(() =>
        (window as unknown as { __switchPreviewOwner: () => void }).__switchPreviewOwner(),
      );
      await expect(
        page.getByRole("dialog").getByText("Owner B private preview", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("dialog").getByText("Owner A private preview", { exact: true }),
      ).toHaveCount(0);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Close preview", exact: true })
        .click();
      await page.getByRole("button", { name: "archive.zip", exact: true }).click();
      await expect(
        page
          .getByRole("dialog")
          .getByText("A preview is not available for this file.", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("dialog").getByRole("button", { name: "Zoom in", exact: true }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => (window as unknown as { __previewExecuted?: boolean }).__previewExecuted,
        ),
      ).toBeUndefined();
      expect(errors).toEqual([]);
      expect(external).toEqual([]);
    });

    test(`${theme} ${viewport.name}: optimized Library preview keeps controls inside the viewport`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      const { errors, external } = await boot(page, theme, "library");
      await page.getByRole("button", { name: "Preview Library log", exact: true }).click();
      const preview = page.getByRole("dialog", { name: "Library log", exact: true });
      await expect(preview).toHaveAttribute(
        "data-attachment-preview",
        viewport.width >= 1024 ? "library" : "full",
      );
      const bounds = (await preview.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
      const wrap = preview.getByRole("checkbox", { name: "Wrap lines", exact: true });
      await expect(wrap).toBeInViewport();
      await wrap.check();
      await expect(preview.locator(".typed-file-lines")).toHaveAttribute("data-wrap", "true");
      const close = preview.getByRole("button", { name: "Close preview", exact: true });
      await expect(close).toHaveCount(1);
      await expect(close).toBeInViewport();
      const screenshots = path.resolve(root, "test-results/file-preview", testInfo.project.name);
      await mkdir(screenshots, { recursive: true });
      await page.screenshot({
        path: path.join(screenshots, `${theme}-${viewport.name}-library.png`),
      });
      await close.click();
      await expect(preview).toHaveCount(0);
      expect(errors).toEqual([]);
      expect(external).toEqual([]);
    });
  }
