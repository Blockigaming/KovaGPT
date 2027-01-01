import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
type TaskBrowserFixture = {
  calls: Array<{ name: string; data: Record<string, unknown> }>;
  pending: Array<{
    grantId: string;
    resolve: (value: {
      items: Array<{ id: string; label: string }>;
      nextCursor: string | null;
    }) => void;
  }>;
  switchUser: () => void;
  setTier: (tier: "free" | "plus" | "pro") => void;
  user: string;
};
type TaskBrowserWindow = Window & { fixture: TaskBrowserFixture };
test.use({
  timezoneId: "UTC",
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } }
    : {}),
});
let bundle = "";
let styles = "";
const owner = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
test.beforeAll(async () => {
  styles = await readFile("src/styles/spec400-management.css", "utf8");
  const names = [
    "createScheduledTask",
    "updateScheduledTask",
    "offerScheduledTaskCopy",
    "listScheduledTaskRuns",
    "listScheduledTaskConnections",
    "grantScheduledTaskConnection",
    "revokeScheduledTaskConnection",
    "listScheduledTaskContextOptions",
    "listScheduledTaskResourceOptions",
  ];
  const result = await build({
    stdin: {
      contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{ScheduledTaskEditor}from'./src/components/ScheduledTaskEditor';
 window.fixture={calls:[],pending:[],failCreate:true,user:'${owner}'};
 function Harness(){const[tier,setTier]=useState('free');window.fixture.setTier=setTier;const[user,setUser]=useState('${owner}');window.fixture.switchUser=()=>{window.fixture.user='${other}';setUser('${other}')};return <ScheduledTaskEditor tier={tier} userKey={user} draft={{title:user==='${owner}'?'Private old draft':'New account draft',prompt:'Saved prompt',localTime:'2027-01-01T09:00',repeat:'daily'}} executionAvailable={true} onClose={()=>{}} onSaved={()=>{}}/>};createRoot(document.getElementById('root')).render(<Harness/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    loader: { ".css": "empty" },
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins: [
      {
        name: "task-fixture",
        setup(builder) {
          builder.onResolve({ filter: /^@tanstack\/react-start$/ }, () => ({
            path: "start",
            namespace: "fixture",
          }));
          builder.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({
            path: "supabase",
            namespace: "fixture",
          }));
          builder.onResolve({ filter: /^@\/components\/auth\/ClerkSafe$/ }, () => ({
            path: "clerk-safe",
            namespace: "fixture",
          }));
          builder.onResolve({ filter: /scheduled-tasks\.functions$/ }, () => ({
            path: "functions",
            namespace: "fixture",
          }));
          builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
            loader: "js",
            contents:
              args.path === "supabase"
                ? "export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:window.fixture.user},access_token:'fixture-token'}}})}}"
                : args.path === "clerk-safe"
                  ? "export const useClerkSafe=()=>({openSignIn(){throw new Error('Unexpected sign-in in the task fixture')}})"
                  : args.path === "start"
                    ? "export const useServerFn=fn=>fn"
                    : names
                        .map(
                          (name) =>
                            `export const ${name}=async({data})=>{const f=window.fixture;f.calls.push({name:'${name}',data});if('${name}'==='listScheduledTaskConnections')return data.expectedUserId==='${owner}'?{connections:[],grants:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',provider:'github',connection_ref:'old',expires_at:'2027-01-01'},{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',provider:'github',connection_ref:'new',expires_at:'2027-01-01'},{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',provider:'gmail',connection_ref:'mail',expires_at:'2027-01-01'}]}:{connections:[],grants:[]};if('${name}'==='listScheduledTaskResourceOptions')return new Promise(resolve=>f.pending.push({grantId:data.grantId,resolve}));if('${name}'==='createScheduledTask'&&f.failCreate){f.failCreate=false;throw new Error('Response interrupted')};return {items:[],nextCursor:null};};`,
                        )
                        .join("\n"),
          }));
        },
      },
    ],
  });
  bundle = result.outputFiles[0].text;
});
async function mount(page: import("@playwright/test").Page) {
  await page.route("https://tasks-fixture.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.goto("https://tasks-fixture.invalid/");
  await page.addStyleTag({
    content:
      `*{box-sizing:border-box}body{margin:0;font-family:sans-serif;background:#121212;color:#eee}button,input,textarea,select{font:inherit}button{cursor:pointer}label{display:block;margin-block:12px}input:not([type=checkbox]),textarea,select{display:block;width:100%;padding:12px}textarea{min-height:120px}[data-kova-dialog-surface]{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);max-height:88dvh;overflow:auto;background:#171717}button[aria-label="Close"]{position:absolute;right:8px;top:8px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}details{margin-block:16px}fieldset{min-width:0;border:0} ` +
      styles,
  });
  await page.addScriptTag({ content: bundle });
}
test("Tasks retries the exact captured mutation and pins the rendered account", async ({
  page,
}) => {
  await mount(page);
  await page.getByLabel("Run this prompt in the background", { exact: false }).check();
  await page.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Response interrupted");
  await expect(page.getByLabel("Title", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Retry the same request" }).click();
  const calls = await page.evaluate(() =>
    (window as unknown as TaskBrowserWindow).fixture.calls.filter(
      (call) => call.name === "createScheduledTask",
    ),
  );
  expect(calls).toHaveLength(2);
  expect(calls[0].data).toEqual(calls[1].data);
  expect(calls[0].data.expectedUserId).toBe(owner);
  expect(calls[0].data.mutationId).toBeTruthy();
});
test("Tasks resets private drafts on account change without loading retired context or connections", async ({
  page,
}) => {
  await mount(page);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Private old draft");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Private edited prompt");
  await expect(page.getByText("Connected sources and event filters", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText("Saved chat or uploaded context", { exact: false })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as TaskBrowserWindow).fixture.switchUser());
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("New account draft");
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue(
    "Saved prompt",
  );
  await expect(page.locator("body")).not.toContainText("Private old draft");
  const privateCalls = await page.evaluate(() =>
    (window as unknown as TaskBrowserWindow).fixture.calls.filter((call) =>
      [
        "listScheduledTaskConnections",
        "listScheduledTaskContextOptions",
        "listScheduledTaskResourceOptions",
        "grantScheduledTaskConnection",
        "revokeScheduledTaskConnection",
      ].includes(call.name),
    ),
  );
  expect(privateCalls).toEqual([]);
});

test("retired Gmail event controls do not request event sources before or after account switch", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/tasks/event-sources?**", async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      json: { configured: { gmail: false }, watchConfigured: false, sources: [] },
    });
  });
  await mount(page);
  await page.getByRole("combobox", { name: "Run when", exact: true }).click();
  await expect(
    page.getByRole("option", { name: "A scheduled time arrives", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: "A connected event matches", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("option", { name: "A scheduled time arrives", exact: true }).press("Escape");
  await expect(page.getByRole("region", { name: "Gmail event delivery" })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as TaskBrowserWindow).fixture.switchUser());
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("New account draft");
  await expect(page.getByRole("region", { name: "Gmail event delivery" })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("spec400 uses labeled schedule fields and does not fabricate a run preview", async ({
  page,
}) => {
  await mount(page);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Frequency", exact: true })).toHaveText("Daily");
  await expect(page.getByLabel("Time", { exact: true })).toHaveValue("09:00");
  await expect(page.getByRole("combobox", { name: "Timezone", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Upcoming runs", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Next confirmed run", exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("combobox", { name: "Frequency", exact: true }).click();
  await page.getByRole("option", { name: "Weekly", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Weekday", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Weekday", exact: true }).click();
  await page.getByRole("option", { name: "Monday", exact: true }).click();
  await expect(page.getByLabel("Start date", { exact: true })).toHaveValue("2027-01-04");
  await page.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Select the confirmation checkbox before saving.",
  );
  expect(
    await page.evaluate(() =>
      (window as unknown as TaskBrowserWindow).fixture.calls.some(
        (call) => call.name === "createScheduledTask",
      ),
    ),
  ).toBe(false);
});

test("spec400 schedule dialog preserves edited prompt when discard is canceled", async ({
  page,
}) => {
  await mount(page);
  await page
    .getByRole("textbox", { name: "Prompt", exact: true })
    .fill("Preserve this edited prompt");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const discard = page.getByRole("alertdialog", { name: "Discard unsaved schedule changes?" });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(discard).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue(
    "Preserve this edited prompt",
  );
});

test("schedule editor keeps desktop width and rounded phone viewport gutters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page);
  const desktop = await page.getByRole("dialog").boundingBox();
  expect(Math.round(desktop!.width)).toBe(600);
  await page.setViewportSize({ width: 320, height: 700 });
  const mobile = await page.getByRole("dialog").boundingBox();
  expect(mobile).not.toBeNull();
  expect(mobile!.x).toBeGreaterThanOrEqual(11);
  expect(mobile!.x + mobile!.width).toBeLessThanOrEqual(309);
  expect(mobile!.y).toBeGreaterThanOrEqual(11);
  expect(mobile!.y + mobile!.height).toBeLessThanOrEqual(689);
  expect(Math.abs(mobile!.x + mobile!.width / 2 - 160)).toBeLessThan(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const colorScheme of ["dark", "light"] as const) {
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
  ]) {
    test(`interval choices follow plan changes while editing · ${width} · ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, contrast: "more", reducedMotion: "reduce" });
      await mount(page);
      await page.addStyleTag({
        content: `html{color-scheme:${colorScheme}} body,[data-kova-dialog-surface]{background:Canvas;color:CanvasText}`,
      });
      const frequency = page.getByRole("combobox", { name: "Frequency", exact: true });
      const save = page.getByRole("button", { name: "Save schedule", exact: true });
      const setTier = async (tier: "free" | "plus" | "pro") =>
        page.evaluate(
          (value) => (window as unknown as TaskBrowserWindow).fixture.setTier(value),
          tier,
        );
      for (const [tier, label] of [
        ["pro", "Every 15 minutes"],
        ["plus", "Every 30 minutes"],
        ["free", "Every hour"],
      ] as const) {
        await setTier(tier);
        if (tier !== "pro") {
          await expect(page.getByRole("alert")).toContainText("Choose a slower frequency");
          await expect(save).toBeDisabled();
        }
        await frequency.click();
        await page.getByRole("option", { name: label, exact: true }).click();
        await expect(frequency).toHaveText(label);
        await expect(
          page.getByText("Missed intervals are skipped.", { exact: false }),
        ).toBeVisible();
        await expect(save).toBeEnabled();
        await expect(page.getByRole("alert")).toHaveCount(0);
      }
      await frequency.click();
      await expect(page.getByRole("option")).toHaveText([
        "Once",
        "Every hour",
        "Daily",
        "Weekly",
        "Monthly",
      ]);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeVisible();
    });
  }
}
