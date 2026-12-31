import { test } from "node:test";
import assert from "node:assert/strict";
import {
  installedResolver,
  isInstalledName,
  resolveInstalled,
  verifyMacBundle,
} from "../computer/installed.mjs";

const mac = {
  label: "Visual Studio Code",
  gui: true,
  path: "/Applications/Visual Studio Code.app",
  binary: "Electron",
  id: "com.microsoft.VSCode",
};
const windows = {
  label: "Visual Studio Code",
  gui: true,
  path: "C:\\Program Files\\VS Code\\Code.exe",
  binary: "Code.exe",
  original: "Code.exe",
  id: "Microsoft.VisualStudioCode",
  publisher: "test-signer",
  packaged: false,
};

function fixture(row) {
  const state = { rows: [row], opened: [], stamp: "current", reads: 0 };
  state.resolve = installedResolver(
    async () => {
      state.reads++;
      return state.rows;
    },
    async () => state.stamp,
    async (platform, target) => state.opened.push([platform, target.path]),
  );
  return state;
}
test("Only local GUI display names may be queried", async () => {
  for (const good of ["Visual Studio Code", "Notepad++", "Résumé", "A & B", "工具箱"])
    assert.equal(isInstalledName(good), true, good);
  for (const bad of [
    "",
    null,
    42,
    " ",
    " App",
    "App\n",
    "A\u202eB",
    "https://example.com",
    "../Notes",
    "App.exe",
    "App.app",
    "cmd",
    "powershell",
    "iTerm2",
    "Script Editor",
    "Kova --flag",
    "Name && Foo",
    "App -x",
    "a|b",
    "Calculator",
    "calc",
    "Finder",
    "explorer",
    "Notepad",
    "Preview",
    "Control Panel",
    "Paint",
    "System Settings",
    "TextEdit",
  ])
    assert.equal(isInstalledName(bad), false, String(bad));
  assert.equal(await resolveInstalled("linux", "Visual Studio Code"), null);
});

for (const [platform, row] of [
  ["win32", windows],
  ["darwin", mac],
]) {
  test(
    platform + " resolves only one whole display name and never launches during discovery",
    async () => {
      const f = fixture({ ...row, label: "Re\u0301sume\u0301" });
      const app = await f.resolve(platform, "RÉSUMÉ");
      assert.equal(app.label.normalize("NFC"), "Résumé");
      assert.equal(app.iconPath, row.path);
      assert.deepEqual(f.opened, []);
      await app.launch(new AbortController().signal);
      await assert.rejects(app.launch(new AbortController().signal), /already requested/);
      assert.equal(f.reads, 2);
      assert.deepEqual(f.opened, [[platform, row.path]]);
    },
  );
  test(platform + " blocks missing, duplicate, partial and non-app targets", async () => {
    const f = fixture(row);
    f.rows = [];
    assert.equal(await f.resolve(platform, row.label), null);
    for (const rows of [
      [row, row],
      [{ ...row, label: "Visual Studio Code Beta" }],
      [{ ...row, gui: false }],
      [{ ...row, id: "" }],
      [{ ...row, binary: "cmd.exe" }],
      [{ ...row, binary: "sh" }],
      [{ ...row, path: "/tmp/Example.app" }],
    ]) {
      f.rows = rows;
      await assert.rejects(f.resolve(platform, row.label));
    }
    assert.deepEqual(f.opened, []);
  });
  test(platform + " never reuses consent for a stale or swapped target", async () => {
    const f = fixture(row);
    for (const rows of [[], [row, row], [{ ...row, id: "test.alternate" }]]) {
      f.rows = [row];
      const app = await f.resolve(platform, row.label);
      f.rows = rows;
      await assert.rejects(app.launch(new AbortController().signal));
    }
    f.rows = [row];
    const app = await f.resolve(platform, row.label);
    f.stamp = "changed file";
    await assert.rejects(app.launch(new AbortController().signal));
    f.stamp = "current";
    const ctrl = new AbortController();
    ctrl.abort();
    const reads = f.reads;
    await assert.rejects(app.launch(ctrl.signal), { name: "AbortError" });
    assert.equal(f.reads, reads);
    assert.deepEqual(f.opened, []);
  });
}
test("macOS refuses renamed built-ins and interpreter bundles", async () => {
  for (const id of [
    "com.apple.TextEdit",
    "com.apple.iCal",
    "com.apple.Terminal",
    "com.apple.finder",
    "com.apple.systempreferences",
    "com.apple.ScriptEditor2",
  ])
    await assert.rejects(fixture({ ...mac, id }).resolve("darwin", mac.label));
});
const metadata = {
  code: 1,
  stderr:
    mac.path +
    ": resource fork, Finder information, or similar detritus not allowed\nIn subcomponent: framework\n",
};
test("Finder metadata requires a valid nested signature and macOS assessment", async () => {
  const calls = [];
  const signal = new AbortController().signal;
  await verifyMacBundle(mac.path, signal, async (program, args, options) => {
    assert.equal(options.signal, signal);
    calls.push([program, ...args]);
    if (calls.length === 1) throw metadata;
  });
  const verify = ["--verify", "--all-architectures", "-R=anchor apple generic", mac.path];
  assert.deepEqual(calls, [
    ["/usr/bin/codesign", "--strict", ...verify],
    ["/usr/bin/codesign", "--deep", ...verify],
    ["/usr/sbin/spctl", "--assess", "--type", "execute", mac.path],
  ]);
  for (const failAt of [2, 3]) {
    let count = 0;
    await assert.rejects(
      verifyMacBundle(mac.path, signal, async () => {
        if (++count === 1) throw metadata;
        if (count === failAt) throw Error("Denied");
      }),
      /Denied/,
    );
    assert.equal(count, failAt);
  }
});
test("macOS rejects invalid seals, unsigned code, timeouts and cancellation immediately", async () => {
  for (const error of [
    { code: 1, stderr: mac.path + ": a sealed resource is missing or invalid" },
    { code: 1, stderr: mac.path + ": code object is not signed at all" },
    { ...metadata, code: 2 },
    { ...metadata, killed: true },
    { ...metadata, stderr: "Another app" + metadata.stderr },
  ]) {
    let calls = 0;
    await assert.rejects(
      verifyMacBundle(mac.path, undefined, async () => {
        calls++;
        throw error;
      }),
      (e) => (error.killed ? e.cause === error && /--strict stopped/.test(e.message) : e === error),
    );
    assert.equal(calls, 1);
  }
  const stop = new AbortController();
  await assert.rejects(
    verifyMacBundle(mac.path, stop.signal, async () => {
      stop.abort();
      throw metadata;
    }),
    { name: "AbortError" },
  );
});
test("a cold recursive verification has a separate budget and a timeout cannot launch an app", async () => {
  const calls = [];
  await assert.rejects(
    verifyMacBundle(mac.path, undefined, async (_program, args, options) => {
      calls.push([args[0], options.timeout]);
      if (calls.length === 1) throw metadata;
      throw Object.assign(Error("terminated"), { killed: true });
    }),
    /--deep stopped after \d+ ms/,
  );
  assert.deepEqual(calls, [
    ["--strict", 45000],
    ["--deep", 90000],
  ]);
});
test("a Gatekeeper timeout on revalidation consumes approval without opening the app", async () => {
  const calls = [];
  const signal = new AbortController().signal;
  let opened = 0;
  const resolve = installedResolver(
    async () => [mac],
    async (_platform, row, active) => {
      await verifyMacBundle(row.path, active, async (program, args, options) => {
        assert.equal(options.signal, signal);
        calls.push([program, args[0], options.timeout]);
        if (args[0] === "--strict") throw metadata;
        if (args[0] === "--assess" && calls.length === 6)
          throw Object.assign(Error("terminated"), { killed: true });
      });
      return "unchanged";
    },
    async () => {
      opened++;
    },
  );
  const app = await resolve("darwin", mac.label, signal);
  await assert.rejects(app.launch(signal), /--assess stopped after \d+ ms/);
  await assert.rejects(app.launch(signal), /Launch already requested/);
  const pass = [
    ["/usr/bin/codesign", "--strict", 45000],
    ["/usr/bin/codesign", "--deep", 90000],
    ["/usr/sbin/spctl", "--assess", 120000],
  ];
  assert.deepEqual(calls, [...pass, ...pass]);
  assert.equal(opened, 0);
});
test("Windows checks package identity, binary and original file metadata", async () => {
  for (const change of [
    { publisher: null },
    { original: "calc.exe" },
    { original: "cmd.exe" },
    { original: "pwsh.exe" },
    { packaged: true, id: "Fake!invalid --arg" },
    { packaged: true, id: "Microsoft.WindowsNotepad_8wekyb3d8bbwe!App" },
  ])
    await assert.rejects(fixture({ ...windows, ...change }).resolve("win32", windows.label));
  const store = fixture({ ...windows, packaged: true, id: "Example.Tools_123456!App" });
  assert.equal((await store.resolve("win32", windows.label)).label, windows.label);
});

if (["darwin", "win32"].includes(process.platform)) {
  test("native installed-app lookup can return no match without launching", async () => {
    assert.equal(
      await resolveInstalled(process.platform, "Kova Fixture No Such App 0A76FBCB"),
      null,
    );
  });
}

for (const [platform, rows] of [
  [
    "darwin",
    [
      {
        ...mac,
        binary: "Google Chrome",
        label: "Google Chrome",
        path: "/Applications/Google Chrome.app",
        id: "com.google.Chrome",
      },
      {
        ...mac,
        binary: "Example",
        label: "Example",
        path: "/Applications/Vendor/Example.app",
        id: "org.example.App",
      },
    ],
  ],
  [
    "win32",
    [
      {
        ...windows,
        binary: "chrome.exe",
        original: "chrome.exe",
        label: "Google Chrome",
        path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        id: "Chrome",
      },
      {
        ...windows,
        binary: "chrome.exe",
        original: "chrome.exe",
        label: "Google Chrome",
        path: "C:\\Program Files (x86)\\Google\\Chrome\\Application\\CHROME.EXE",
        id: "AppPaths.chrome.exe",
      },
    ],
  ],
]) {
  test(platform + " registered GUI applications survive lookup and one revalidation", async () => {
    for (const row of rows) {
      const f = fixture(row);
      const app = await f.resolve(platform, row.label);
      assert.equal(app.iconPath, row.path);
      assert.equal(f.opened.length, 0);
      await app.launch(new AbortController().signal);
      assert.deepEqual(f.opened, [[platform, row.path]]);
    }
  });
  test(platform + " refuses publisher or binary path changes after approval", async () => {
    const row = rows[0];
    const f = fixture(row);
    const app = await f.resolve(platform, row.label);
    f.rows = [
      platform === "darwin"
        ? { ...row, path: "/Applications/Vendor/Google Chrome.app" }
        : { ...row, publisher: "other-certificate" },
    ];
    await assert.rejects(app.launch(new AbortController().signal), /App changed/);
    assert.deepEqual(f.opened, []);
  });
}
test("cancelling an in-flight recheck prevents dispatch", async () => {
  const stop = new AbortController();
  let reads = 0;
  const find = installedResolver(
    async () => [mac],
    async () => {
      if (++reads === 2) stop.abort();
      return "stamp";
    },
    () => assert.fail("unexpected launch"),
  );
  const app = await find("darwin", mac.label);
  await assert.rejects(app.launch(stop.signal), { name: "AbortError" });
});
