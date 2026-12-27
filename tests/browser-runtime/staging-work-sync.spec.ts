import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";

const staging = "https://ca-kovagpt-staging.happyocean-f22e668f.eastus.azurecontainerapps.io";
const owner = "11111111-1111-4111-8111-111111111111";
let bundle: string;

// Firefox's offline mode also blocks fulfilled fixtures. Use a closed loopback
// proxy and reject every request outside the page's in-memory routes instead.
test.use({ serviceWorkers: "block", proxy: { server: "http://127.0.0.1:1" } });

test.beforeAll(async () => {
  // Bundle the real coordinator, Web Locks, storage and HTTP transport. Only the
  // identity provider is substituted. All browser requests terminate in the fixture.
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { startWorkSync, getWorkSyncStatus } from "./src/lib/work-sync-client";
        import { saveWorkTasks, createWorkTask } from "./src/lib/work-store";
        import { createWorkSyncState, writeWorkSyncState } from "./src/lib/work-sync-state";
        const owner = "${owner}";
        writeWorkSyncState(localStorage, createWorkSyncState(owner, {}));
        window.sync = {
          stop: startWorkSync(owner),
          status: getWorkSyncStatus,
          edit: () => saveWorkTasks(owner, [createWorkTask("Keep this edit", "", "", [])]),
        };
      `,
    },
    bundle: true,
    write: false,
    plugins: [
      {
        name: "fixture-session",
        setup(builder) {
          builder.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({
            path: "session",
            namespace: "fixture",
          }));
          builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            contents: `
            export const getSupabaseClientConfigStatus = () => ({configured:true});
            const session = {user:{id:"${owner}"}, access_token:"fixture"};
            export const supabase = {auth:{getSession:async () => ({data:{session}})}};
          `,
          }));
        },
      },
    ],
  });
  bundle = result.outputFiles[0].text;
});

declare global {
  interface Window {
    sync: { stop(): void; edit(): void; status(): { phase: string; pending: number } };
  }
}

async function visibility(page: Page, state: "hidden" | "visible") {
  await page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

async function open(page: Page, origin = staging) {
  const requests: string[] = [];
  const responses = { failNext: false };
  await page.context().route("**/*", (route) => route.abort());
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.url() === origin + "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Work sync</title>",
      });
    if (!request.url().startsWith(origin + "/api/work/sync")) return route.abort();
    requests.push(request.method());
    if (responses.failNext) {
      responses.failNext = false;
      return route.fulfill({
        status: 429,
        headers: { "Retry-After": "12" },
        json: { error: "rate_limited" },
      });
    }
    if (request.method() === "POST")
      return route.fulfill({
        json: {
          result: {
            id: request.postDataJSON().id,
            kind: "task",
            revision: 1,
            syncVersion: 1,
            deletedAt: null,
          },
        },
      });
    return route.fulfill({
      json: { savedRecords: [], recentItems: [], nextCursor: 0, currentVersion: 0, hasMore: false },
    });
  });
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  await page.goto(origin);
  await visibility(page, "hidden");
  await page.addScriptTag({ content: bundle });
  const phase = () => page.evaluate(() => window.sync.status().phase);
  await expect.poll(phase).toBe("saved");
  expect(requests).toEqual(["GET"]);
  return { requests, responses, phase };
}

test("idle hidden staging defers repeated pulls and catches up immediately when visible", async ({
  page,
}) => {
  const { requests, phase } = await open(page);
  for (let i = 0; i < 3; i++) {
    await page.clock.fastForward(30_100);
    // Queue a Web Locks snapshot behind the client's snapshot to let the tick finish.
    await page.evaluate(() => navigator.locks.query());
    expect(await phase()).toBe("saved");
    expect(requests).toEqual(["GET"]);
  }
  await visibility(page, "visible");
  await expect.poll(() => requests.length).toBe(2);
  await expect.poll(phase).toBe("saved");
  await page.clock.fastForward(30_100);
  await expect.poll(() => requests.length).toBe(3);
});

test("hidden staging keeps writes, Retry-After and cleanup working", async ({ page }) => {
  const { requests, responses, phase } = await open(page);
  await page.clock.fastForward(30_100);
  await page.evaluate(() => navigator.locks.query());
  responses.failNext = true;
  await page.evaluate(() => window.sync.edit());
  await page.clock.fastForward(6_100);
  await expect.poll(phase).toBe("unavailable");
  expect(await page.evaluate(() => window.sync.status().pending)).toBe(1);
  await page.clock.fastForward(11_900);
  expect(requests).toEqual(["GET", "GET"]);
  await page.clock.fastForward(200);
  await expect.poll(phase).toBe("saved");
  expect(requests).toEqual(["GET", "GET", "GET", "POST"]);
  expect(await page.evaluate(() => window.sync.status().pending)).toBe(0);
  await page.evaluate(() => window.sync.stop());
  await visibility(page, "visible");
  await page.clock.fastForward(60_000);
  expect(await phase()).toBe("local");
  expect(requests).toHaveLength(4);
});

test("another tab waiting for the same writer keeps pulls running", async ({ page }) => {
  const { requests } = await open(page);
  await page.evaluate((id) => {
    void navigator.locks.request("kova-work-sync:" + id, () => {});
  }, owner);
  await expect
    .poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.length))
    .toBe(1);
  await page.clock.fastForward(30_100);
  await expect.poll(() => requests.length).toBe(2);
});

test("a failed lock snapshot falls back to the ordinary sync", async ({ page }) => {
  const { requests } = await open(page);
  await page.evaluate(() => {
    navigator.locks.query = async () => {
      throw new Error("unavailable");
    };
  });
  await page.clock.fastForward(30_100);
  await expect.poll(() => requests.length).toBe(2);
});

for (const action of ["return", "sign out"]) {
  test(`${action} during a pending lock query cannot restart stale work`, async ({ page }) => {
    const { requests, phase } = await open(page);
    await page.evaluate(() => {
      const query = navigator.locks.query.bind(navigator.locks);
      navigator.locks.query = async () => {
        await new Promise<void>((resolve) => {
          window.addEventListener("release-query", () => resolve(), { once: true });
        });
        return query();
      };
    });
    await page.clock.fastForward(30_100);
    if (action === "sign out") await page.evaluate(() => window.sync.stop());
    await visibility(page, "visible");
    await page.evaluate(() => window.dispatchEvent(new Event("release-query")));
    const signedOut = action === "sign out";
    await expect.poll(phase).toBe(signedOut ? "local" : "saved");
    await page.clock.fastForward(30_100);
    await expect.poll(() => requests.length).toBe(signedOut ? 1 : 3);
  });
}

test("other origins keep polling even when hidden", async ({ page }) => {
  const { requests } = await open(page, "https://other-origin.invalid");
  await page.clock.fastForward(30_100);
  await expect.poll(() => requests.length).toBe(2);
});
