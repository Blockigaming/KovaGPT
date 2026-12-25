import assert from "node:assert/strict";
import test from "node:test";
import { createWorkViewLifetime } from "../../src/lib/work-view-lifetime.mjs";
import { dispatchPrincipalBrowserStorageCleared } from "../../src/lib/principal-browser-storage.mjs";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";
import { WORK_TERMINAL } from "../../src/lib/work-execution-protocol.mjs";
import {
  createHookHarness,
  deferred,
  elements,
  loadUiModule,
  settle,
  text,
} from "../helpers/ui-state-harness.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const organization = "22222222-2222-4222-8222-222222222222";
const runId = "33333333-3333-4333-8333-333333333333";
const outputId = "44444444-4444-4444-8444-444444444444";
const incompleteId = "55555555-5555-4555-8555-555555555555";
const normalize = (value) => text(value).replace(/\s+/g, " ").trim();
const run = (status = "completed") => ({
  id: runId,
  ownerId: owner,
  revision: 3,
  status,
  model: "kova-xenon-5",
  request: { objective: "Private organization report", organizationId: organization },
  directions: [],
  evidence: [],
  outputRefs: [{ id: outputId }],
});
const snapshot = (item) => ({
  readiness: { available: false, reason: "Fixture runner unavailable" },
  runs: [item],
  nextCursor: null,
});
const pendingOutput = {
  id: incompleteId,
  fileName: "unfinished-report.pdf",
  state: "pending",
  bytes: 0,
};

function fixture() {
  const hooks = createHookHarness();
  const target = new EventTarget();
  target.CustomEvent = CustomEvent;
  const calls = [],
    fetches = [],
    headers = [],
    downloads = [],
    blobs = [],
    revoked = [],
    timers = [],
    deadlines = [];
  const listProjects = async () => {
    throw new Error("Organization results must not load personal Projects");
  };
  class FixtureURL extends URL {
    static createObjectURL(blob) {
      blobs.push(blob);
      return `blob:work-output-${blobs.length}`;
    }
    static revokeObjectURL(url) {
      revoked.push(url);
    }
  }
  const Panel = loadUiModule(
    "src/components/WorkExecutionPanel.tsx",
    {
      react: { ...hooks.react, lazy: () => "WorkBrowserPanel", Suspense: "Suspense" },
      "@/components/WorkQuestionCard": { WorkQuestionCard: "WorkQuestionCard" },
      "@/components/ui/select": Object.fromEntries(
        ["Select", "SelectContent", "SelectItem", "SelectTrigger", "SelectValue"].map((name) => [
          name,
          name,
        ]),
      ),
      "@/components/ui/searchable-picker": { SearchablePicker: "Picker" },
      "@tanstack/react-start": { useServerFn: (fn) => fn },
      "@/lib/projects.functions": { listProjects },
      "@/lib/work-view-lifetime.mjs": {
        createWorkViewLifetime: (id, clear) => createWorkViewLifetime(id, clear, target),
      },
      "@/lib/work-sync-client": {
        requestWorkSync: (principal, path, signal, body) => {
          const pending = deferred();
          calls.push({ principal, path, signal, body, ...pending });
          return pending.promise;
        },
      },
      "@/lib/library-original-client": {
        originalLibraryHeaders: async (principal, signal) => {
          headers.push({ principal, signal });
          signal.throwIfAborted();
          return { Authorization: "Bearer fixture-owner-token", "X-Kova-Owner": principal };
        },
      },
      "@/lib/endpoint-reliability.mjs": { readResponseBytesBounded },
      "@/lib/work-execution-protocol.mjs": { WORK_TERMINAL },
      "@/lib/ai/kova-model-migration.mjs": { resolveKovaModelAlias: () => null },
    },
    {
      AbortController,
      AbortSignal: {
        any: AbortSignal.any.bind(AbortSignal),
        timeout: (milliseconds) => {
          const controller = new AbortController();
          deadlines.push({ milliseconds, controller });
          return controller.signal;
        },
      },
      URL: FixtureURL,
      URLSearchParams,
      Blob,
      crypto: { randomUUID: () => "66666666-6666-4666-8666-666666666666" },
      fetch: (url, init) => {
        const pending = deferred();
        fetches.push({ url, init, ...pending });
        return pending.promise;
      },
      setTimeout: (callback) => {
        timers.push(callback);
        return timers.length;
      },
      document: {
        createElement: (type) => {
          assert.equal(type, "a");
          return {
            click() {
              downloads.push({ href: this.href, fileName: this.download });
            },
          };
        },
      },
    },
  ).WorkExecutionPanel;
  let tree;
  const render = () =>
    (tree = hooks.render(Panel, {
      ownerId: owner,
      organizationId: organization,
      initialObjective: "Private objective draft",
    }));
  const buttons = () => elements(tree, (element) => element.type === "button");
  const button = (label) => buttons().find((element) => normalize(element) === label);
  const flush = async () => {
    await settle();
    render();
  };
  render();
  return {
    calls,
    fetches,
    headers,
    downloads,
    blobs,
    revoked,
    timers,
    deadlines,
    render,
    flush,
    button,
    content: () => normalize(tree),
    click(label) {
      const control = button(label);
      assert.ok(control, `Missing control: ${label}`);
      assert.ok(!control.props.disabled, `Disabled control: ${label}`);
      control.props.onClick();
      render();
    },
    select() {
      const picker = elements(
        tree,
        (element) => element.type === "Picker" && element.props.searchLabel === "Search executions",
      )[0];
      assert.ok(picker);
      picker.props.onValueChange(runId);
      render();
    },
    async resolve(call, value) {
      call.resolve(value);
      await flush();
    },
    async selectRun(item = run()) {
      await this.resolve(calls[0], snapshot(item));
      this.select();
      return calls.at(-1);
    },
    clear(principal = owner) {
      dispatchPrincipalBrowserStorageCleared(principal, target);
      render();
    },
    unmount: () => hooks.unmount(),
  };
}

test("organization outputs remain inspectable while running but cleanup appears only after a terminal status", async () => {
  const f = fixture();
  const first = f.calls[0];
  assert.equal(first.principal, owner);
  assert.equal(
    new URL(first.path, "https://kova.test").searchParams.get("organizationId"),
    organization,
  );
  const listing = await f.selectRun(run("running"));
  assert.equal(listing.path, `/api/work/output?runId=${runId}`);
  await f.resolve(listing, { outputs: [pendingOutput] });
  assert.match(f.content(), /unfinished-report\.pdf · Upload incomplete/);
  assert.ok(f.button("Download result 1"));
  assert.equal(f.button("Remove result 1"), undefined);
  assert.equal(f.button("Remove incomplete result"), undefined);

  f.click("Refresh execution status");
  await f.resolve(f.calls.at(-1), snapshot(run("completed")));
  await f.resolve(f.calls.at(-1), { outputs: [pendingOutput] });
  assert.ok(f.button("Remove result 1"));
  assert.ok(f.button("Remove incomplete result"));
  f.click("Remove incomplete result");
  const removal = f.calls.at(-1);
  assert.equal(removal.principal, owner);
  assert.equal(removal.path, `/api/work/output?id=${incompleteId}&operation=delete`);
  assert.deepEqual(Object.keys(removal.body), []);
  assert.match(f.content(), /unfinished-report\.pdf/, "Do not hide an unconfirmed deletion");
  await f.resolve(removal, { ok: true });
  assert.doesNotMatch(f.content(), /unfinished-report\.pdf/);
  assert.ok(
    f.button("Download result 1"),
    "Removing an incomplete output leaves the ready output available",
  );
  f.unmount();
});

test("workspace output download authenticates the owner and preserves UTF-8 filename and extension", async () => {
  const f = fixture();
  await f.resolve(await f.selectRun(), { outputs: [] });
  f.click("Download result 1");
  await f.flush();
  const request = f.fetches[0];
  assert.equal(request.url, `/api/work/output?id=${outputId}&download=1`);
  assert.equal(f.headers[0].principal, owner);
  assert.equal(f.headers[0].signal, request.init.signal);
  assert.equal(request.init.headers.Authorization, "Bearer fixture-owner-token");
  assert.equal(request.init.headers["X-Kova-Owner"], owner);
  assert.equal(request.init.credentials, "same-origin");
  assert.equal(request.init.mode, "same-origin");
  assert.equal(request.init.redirect, "error");
  assert.equal(request.init.cache, "no-store");
  const filename = "Résumé 東京.pdf";
  await f.resolve(
    request,
    new Response("private PDF bytes", {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="fallback.txt"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    }),
  );
  assert.equal(f.downloads.length, 1);
  assert.equal(f.downloads[0].fileName, filename);
  assert.equal(await f.blobs[0].text(), "private PDF bytes");
  assert.equal(f.blobs[0].type, "application/pdf");
  assert.equal(f.revoked.length, 0);
  f.timers.forEach((callback) => callback());
  assert.deepEqual(f.revoked, [f.downloads[0].href]);
  f.unmount();
});

test("principal cleanup aborts outstanding output requests and late results cannot refill or download cleared data", async () => {
  const f = fixture();
  const listing = await f.selectRun();
  f.click("Download result 1");
  await f.flush();
  const download = f.fetches[0];
  f.clear(organization);
  assert.equal(
    listing.signal.aborted,
    false,
    "A different principal's event cannot clear this owner",
  );
  f.clear();
  assert.equal(listing.signal.aborted, true);
  assert.equal(download.init.signal.aborted, true);
  assert.match(f.content(), /Work controls were cleared on this device/);
  assert.equal(f.button("Download result 1"), undefined);
  await f.resolve(listing, { outputs: [pendingOutput] });
  await f.resolve(download, new Response("late private bytes"));
  assert.doesNotMatch(f.content(), /unfinished-report|Private objective|Private organization/);
  assert.equal(f.downloads.length, 0);
  assert.equal(f.blobs.length, 0);
  assert.match(f.content(), /Work controls were cleared on this device/);
  f.unmount();
});

test("a download deadline releases busy state and reports failure without starting a download", async () => {
  const f = fixture();
  await f.resolve(await f.selectRun(), { outputs: [] });
  f.click("Download result 1");
  await f.flush();
  const download = f.fetches[0];
  assert.equal(f.button("Download result 1").props.disabled, true);
  f.deadlines[0].controller.abort(new DOMException("Fixture elapsed deadline", "TimeoutError"));
  assert.equal(download.init.signal.aborted, true);
  await f.resolve(download, new Response("must not be downloaded"));
  assert.match(f.content(), /The result is unavailable/);
  assert.equal(f.button("Download result 1").props.disabled, false);
  assert.equal(f.downloads.length, 0);
  f.unmount();
});
