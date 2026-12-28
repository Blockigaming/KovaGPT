import { test, expect } from "@playwright/test";
import { build } from "esbuild";
// This fixture verifies mutation replay, independently of the host's timezone database.
test.use({ timezoneId: "UTC" });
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
  user: string;
};
type TaskBrowserWindow = Window & { fixture: TaskBrowserFixture };
let bundle = "";
const owner = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
test.beforeAll(async () => {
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
      contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{AutomationBuilder}from'./src/components/AutomationBuilder';import{ScheduledTaskEditor}from'./src/components/ScheduledTaskEditor';
 window.fixture={calls:[],pending:[],failCreate:true,user:'${owner}'};
 function Harness(){const[user,setUser]=useState('${owner}');window.fixture.switchUser=()=>{window.fixture.user='${other}';setUser('${other}')};if(document.documentElement.dataset.builder==='true')return <AutomationBuilder open tier="plus" onOpenChange={()=>{}} onCreate={async data=>{window.fixture.calls.push({name:'draft',data})}}/>;return <ScheduledTaskEditor task={document.documentElement.dataset.edit==='true'?{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',revision:3,status:'paused',timezone:'America/New_York',schedule_local:'2027-01-01T09:17:00',repeat:'minutes_30',title:'Morning',prompt:'Report'}:undefined} tier={document.documentElement.dataset.plan} userKey={user} draft={{title:user==='${owner}'?'Private old draft':'New account draft',prompt:'Saved prompt',localTime:'2027-01-01T09:00',repeat:'daily'}} executionAvailable={true} onClose={()=>{}} onSaved={()=>{}}/>};createRoot(document.getElementById('root')).render(<Harness/>);`,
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
          builder.onResolve({ filter: /scheduled-tasks\.functions$/ }, () => ({
            path: "functions",
            namespace: "fixture",
          }));
          builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
            loader: "js",
            contents:
              args.path === "supabase"
                ? "export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:window.fixture.user},access_token:'fixture-token'}}})}}"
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
async function mount(
  page: import("@playwright/test").Page,
  tier = "free",
  edit = false,
  builder = false,
) {
  await page.route("https://tasks-fixture.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.goto("https://tasks-fixture.invalid/");
  await page.evaluate(
    ({ tier, edit, builder }) => {
      document.documentElement.dataset.plan = tier;
      document.documentElement.dataset.edit = String(edit);
      document.documentElement.dataset.builder = String(builder);
    },
    { tier, edit, builder },
  );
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
  await expect(page.getByRole("combobox", { name: "Run when", exact: true })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Frequency", exact: true })).toBeDisabled();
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
test("removed context and connection controls stay absent across account changes", async ({
  page,
}) => {
  await mount(page);
  for (const text of [
    "Saved chat or uploaded context",
    "Connected sources and event filters",
    "Approve background reads",
    "Browse readable sources",
  ]) {
    await expect(page.getByText(text, { exact: false })).toHaveCount(0);
  }
  await expect(page.getByRole("combobox", { name: "Task background approval" })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as TaskBrowserWindow).fixture.switchUser());
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("New account draft");
  const reads = await page.evaluate(() =>
    (window as unknown as TaskBrowserWindow).fixture.calls.filter((call) =>
      /^(listScheduledTaskConnections|listScheduledTaskContextOptions|listScheduledTaskResourceOptions)$/.test(
        call.name,
      ),
    ),
  );
  expect(reads).toEqual([]);
});

test("new scheduled tasks never offer connected events or request event sources", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/tasks/event-sources?**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: { sources: [] } });
  });
  await mount(page);
  await page.getByRole("combobox", { name: "Run when", exact: true }).click();
  await expect(
    page.getByRole("option", { name: "A connected event matches", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => (window as unknown as TaskBrowserWindow).fixture.switchUser());
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("New account draft");
  await expect(page.getByRole("region", { name: "Gmail event delivery" })).toHaveCount(0);
  expect(requests).toEqual([]);
});

const intervalOptions = ["Every hour", "Every 30 minutes", "Every 15 minutes"];
for (const [tier, count, repeat] of [
  ["free", 1, "hourly"],
  ["plus", 2, "every_30_minutes"],
  ["pro", 3, "every_15_minutes"],
] as const) {
  test(`${tier} offers and saves only supported task intervals`, async ({ page }) => {
    await mount(page, tier);
    await page.getByRole("combobox", { name: "Frequency", exact: true }).click();
    await expect(page.getByRole("option")).toHaveText([
      "Once",
      ...intervalOptions.slice(0, count),
      "Daily",
      "Weekly",
      "Monthly",
      "Custom interval",
    ]);
    const fastest = intervalOptions[count - 1];
    await page.getByRole("option", { name: fastest, exact: true }).click();
    await expect(page.getByText(fastest + " starting at", { exact: false })).toBeVisible();
    await page.getByLabel("Run this prompt in the background", { exact: false }).check();
    await page.getByRole("button", { name: "Save schedule", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Response interrupted");
    await page.getByRole("button", { name: "Retry the same request" }).click();
    const calls = await page.evaluate(() =>
      (window as unknown as TaskBrowserWindow).fixture.calls.filter(
        (call) => call.name === "createScheduledTask",
      ),
    );
    expect(calls).toHaveLength(2);
    expect(calls[0].data.repeat).toBe(repeat);
    expect(calls[1].data).toEqual(calls[0].data);
  });
}

for (const [tier, minimum] of [
  ["free", 60],
  ["plus", 30],
  ["pro", 15],
] as const) {
  test(
    tier + " custom interval preserves the first minute and rejects a faster interval",
    async ({ page }) => {
      await mount(page, tier);
      await page.getByRole("combobox", { name: "Frequency", exact: true }).click();
      await page.getByRole("option", { name: "Custom interval" }).click();
      const minutes = page.getByLabel("Repeat every (minutes)", { exact: true });
      await expect(minutes).toHaveValue(String(minimum));
      await page.locator('input[type="time"]').fill("09:17");
      await page.getByLabel("Run this prompt in the background", { exact: false }).check();
      const save = page.getByRole("button", { name: "Save schedule", exact: true });
      await minutes.fill(String(minimum - 1));
      await expect(save).toBeDisabled();
      const requested = tier === "plus" ? 30 : minimum + 7;
      await minutes.fill(String(requested));
      await expect(
        page.getByText("Every " + requested + " minutes starting at 09:17", { exact: false }),
      ).toBeVisible();
      await save.click();
      await expect(page.getByRole("alert")).toContainText("Response interrupted");
      await page.getByRole("button", { name: "Retry the same request" }).click();
      const calls = await page.evaluate(() =>
        (window as unknown as TaskBrowserWindow).fixture.calls.filter(
          (call) => call.name === "createScheduledTask",
        ),
      );
      expect(calls).toHaveLength(2);
      expect(calls[0].data).toMatchObject({
        repeat: "minutes_" + requested,
        localTime: "2027-01-01T09:17",
        timezone: "UTC",
      });
      expect(calls[1].data).toEqual(calls[0].data);
    },
  );
}

test("Custom scheduled task edit preserves the selected zone and revision", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await mount(page, "plus", true);
    await page.evaluate((theme) => {
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.documentElement.style.colorScheme = theme;
    }, colorScheme);
    const minutes = page.getByLabel("Repeat every (minutes)", { exact: true });
    const clock = page.locator('input[type="time"]');
    await expect(minutes).toHaveValue("30");
    await expect(clock).toHaveValue("09:17");
    const frequency = page.getByRole("combobox", { name: "Frequency", exact: true });
    await frequency.click();
    await page.getByRole("option", { name: "Every hour", exact: true }).click();
    await expect(minutes).toHaveCount(0);
    await expect(clock).toHaveValue("09:17");
    await frequency.click();
    await page.getByRole("option", { name: "Custom interval", exact: true }).click();
    await expect(minutes).toHaveValue("30");
    await minutes.fill("37");
    await clock.fill("11:23");
    await page.getByLabel("Save these settings in a paused state", { exact: false }).check();
    await page.getByRole("button", { name: "Save paused", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as TaskBrowserWindow).fixture.calls
            .filter((call) => call.name === "updateScheduledTask")
            .map((call) => call.data),
        ),
      )
      .toEqual([
        expect.objectContaining({
          expectedRevision: 3,
          timezone: "America/New_York",
          localTime: "2027-01-01T11:23",
          repeat: "minutes_37",
        }),
      ]);
  }
});

test.describe("Automation draft in a DST gap", () => {
  test.use({ timezoneId: "America/New_York" });
  test("keeps the selected wall time until the schedule zone is confirmed", async ({ page }) => {
    await mount(page, "plus", false, true);
    await page.getByLabel("Automation name").fill("Morning");
    await page.getByLabel("Action", { exact: true }).fill("Report");
    const next = page.getByRole("button", { name: "Continue" });
    await next.click();
    await page.locator('input[type="datetime-local"]').fill("2027-03-14T02:17");
    await page.getByRole("combobox", { name: "Recurrence" }).click();
    await page.getByRole("option", { name: "Custom interval" }).click();
    await page.getByLabel("Repeat every (minutes)", { exact: true }).fill("37");
    await next.click();
    await page.getByRole("button", { name: "Create automation" }).click();
    expect(
      await page.evaluate(() => (window as unknown as TaskBrowserWindow).fixture.calls),
    ).toEqual([
      {
        name: "draft",
        data: {
          title: "Morning",
          prompt: "Report",
          localTime: "2027-03-14T02:17",
          repeat: "minutes_37",
        },
      },
    ]);
  });
});
