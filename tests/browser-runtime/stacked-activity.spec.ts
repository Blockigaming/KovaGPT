import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import path from "node:path";

const root = process.cwd();
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import {createRoot} from 'react-dom/client';
import {ActivityGroup} from './src/components/ActivityGroup';
import {ResponseMarkdown} from './src/components/ResponseMarkdown';
import {messageActivitiesFromDelta} from './src/lib/message-activity-list.mjs';
import './src/components/prompt-activity.css';
const root=createRoot(document.getElementById('root'));
const source={id:"source-1",url:"https://journal.example/studies/42?view=table",title:"Original article",domain:"journal.example"};
const md="### Weekly counts\\n\\n|Group|Count|Percentage|\\n|---|---:|---:|\\n|A|3 of 10|30%|\\n|B|2 of 10|20%|\\n\\nCalculated from Table 1. [Journal]("+source.url+")";
let rows=[];
function draw(delta){
 rows=messageActivitiesFromDelta(rows,delta);
 root.render(<div className="prose-chat"><ActivityGroup activities={rows} defaultOpen/><ResponseMarkdown sources={[source]} onSourceClick={()=>{document.title="Details"}}>{md}</ResponseMarkdown></div>);
}
draw({activity_id:"a",tool:"gmail_search",label:"Searched Gmail",status:"done",results:[{title:"Project launch",url:"https://mail.google.com/mail/u/0/#all/123"}]});
window.advance=()=>{draw({activity_id:"b",tool:"github_read",label:"Checking GitHub",status:"running"})};
window.complete=()=>{
draw({activity_id:"b",tool:"github_read",label:"Checked GitHub",status:"done",results:[{title:"Release",url:"https://github.com/org/repo/pull/2"}]});
draw({activity_id:"c",tool:"search_web",label:"Searched websites",status:"done",results:[source]});
draw({activity_id:"d",tool:"memory_read",label:"Used saved memory",status:"done"});
draw({activity_id:"e",tool:"image_generation",label:"Creating image",status:"running"});
};
`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  outfile: "test.js",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: {
    ".svg": "dataurl",
    ".png": "dataurl",
    ".ttf": "dataurl",
    ".woff2": "dataurl",
    ".woff": "dataurl",
  },
  logLevel: "silent",
});
const compiler = await compile(await readFile("src/styles.css", "utf8"), {
  base: path.join(root, "src"),
  from: path.join(root, "src/styles.css"),
  onDependency() {},
  shouldRewriteUrls: false,
});
const css =
  compiler.build(new Scanner({ sources: compiler.sources }).scan()) +
  bundle.outputFiles.find((f) => f.path.endsWith(".css"))!.text;
const js = bundle.outputFiles.find((f) => f.path.endsWith(".js"))!.text;

for (const theme of ["light", "dark"] as const) {
  test(`tool rows accumulate and citations open the precise article · ${theme}`, async ({
    page,
  }) => {
    test.setTimeout(90000);

    await page
      .context()
      .route("https://journal.example/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "Article" }),
      );
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce", contrast: "more" });
    await page.setContent(`<!doctype html><html class="${theme}"><div id="root"></div></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    const rows = page.locator(".kova-activity-row");
    await expect(rows.first()).toContainText("Project launch");
    await page.evaluate("window.advance()");
    await expect(rows).toHaveCount(2);
    await expect(page.locator("summary")).toContainText("connected GitHub repository");
    await expect(rows.first()).toBeVisible();
    await expect(rows.last()).toContainText("Checking GitHub");
    await page.evaluate("window.complete()");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(1)).toContainText("Release");
    await expect(rows.nth(2).locator("a")).toHaveAttribute(
      "href",
      "https://journal.example/studies/42?view=table",
    );
    await expect(rows.nth(3)).toContainText("Used saved memory");
    await expect(rows.last()).toHaveAttribute("data-status", "running");
    const chip = page.getByRole("link", { name: /Open article: Original article/ });
    await expect(page.locator("tbody tr")).toHaveCount(2);
    await expect(page.locator("tbody td").last()).toHaveCSS("text-align", "right");
    for (const width of [390, 768, 1440, 320]) {
      await page.setViewportSize({ width, height: 850 });
      await page.evaluate(
        (zoom) => (document.documentElement.style.zoom = zoom),
        width === 320 ? "1.25" : "1",
      );
      await expect(chip).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
    }
    const popup = page.waitForEvent("popup");
    await chip.click();
    const tab = await popup;
    await expect(tab).toHaveURL("https://journal.example/studies/42?view=table");
    await tab.close();
    await page.getByRole("button", { name: "View source: Original article" }).click();
    await expect(page).toHaveTitle("Details");
  });
}
