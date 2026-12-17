import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

function fixture(platform, systemDark = false) {
  let dark = false;
  const messages = [],
    storage = [],
    meta = [];
  const window = {
    matchMedia: (query) => ({
      matches: query === "(prefers-color-scheme: dark)" ? systemDark : true,
    }),
    ...(platform === "ios"
      ? {
          webkit: {
            messageHandlers: { kovaNative: { postMessage: (message) => messages.push(message) } },
          },
        }
      : {}),
    ...(platform === "android"
      ? { kovaNative: { postMessage: (message) => messages.push(message) } }
      : {}),
  };
  const globals = {
    window,
    document: {
      documentElement: {
        classList: {
          toggle: (_name, value) => {
            dark = value;
          },
          contains: () => dark,
        },
      },
      querySelector: () => ({ setAttribute: (_name, value) => meta.push(value) }),
    },
    localStorage: { setItem: (_key, value) => storage.push(value) },
  };
  const load = (path, deps = {}) => {
    const exports = {};
    vm.runInNewContext(
      ts.transpileModule(readFileSync(path, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
      {
        ...globals,
        exports,
        require: (name) => {
          assert.ok(name in deps, name);
          return deps[name];
        },
      },
    );
    return exports;
  };
  const native = load("src/lib/kova-native.ts");
  const theme = load("src/lib/theme.ts", { "./kova-native": native });
  return { theme, messages, storage, meta, dark: () => dark };
}
test("iOS appearance bridge sends the raw selected mode and never pins system to a resolved color", () => {
  const f = fixture("ios", false);
  f.theme.applyThemeMode("dark");
  assert.equal(f.dark(), true);
  f.theme.applyThemeMode("light");
  assert.equal(f.dark(), false);
  f.theme.applyThemeMode("system");
  assert.equal(f.dark(), false);
  assert.deepEqual(
    f.messages.map((m) => JSON.parse(JSON.stringify(m))),
    [
      { action: "appearance", mode: "dark" },
      { action: "appearance", mode: "light" },
      { action: "appearance", mode: "system" },
    ],
  );
  assert.deepEqual(f.meta, ["#111111", "#ffffff", "#ffffff"]);
  const systemDark = fixture("ios", true);
  systemDark.theme.applyThemeMode("system");
  assert.equal(systemDark.dark(), true);
  assert.equal(systemDark.messages[0].mode, "system");
});
test("standard browser and Android theme behavior are unchanged", () => {
  for (const platform of [null, "android"]) {
    const f = fixture(platform);
    f.theme.applyThemeMode("dark");
    assert.equal(f.dark(), true);
    assert.deepEqual(f.messages, []);
    assert.deepEqual(f.storage, ["dark"]);
  }
});
test("native app accepts only trusted unlocked main-frame appearance messages, uses dark fallback and releases the system override", () => {
  const bridge = readFileSync("ios/KovaChat/KovaChatWebView.swift", "utf8");
  const app = readFileSync("ios/KovaChat/KovaChatApp.swift", "utf8");
  const handler = bridge.slice(
    bridge.indexOf(
      "func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage)",
    ),
  );
  assert.match(
    handler,
    /guard unlocked, message\.webView === web, message\.frameInfo\.isMainFrame,[\s\S]*?KovaDestination\.isTrusted\(message\.frameInfo\.request\.url\)/,
  );
  assert.match(
    handler,
    /if carPlay \{[\s\S]*?return[\s\S]*?case "appearance":[\s\S]*?KovaNativeAppearance\(rawValue: raw\)/,
  );
  assert.match(bridge, /web\.backgroundColor = \.clear/);
  assert.match(
    app,
    /@AppStorage\("kova\.native-appearance"\) private var appearance = KovaNativeAppearance\.dark/,
  );
  assert.match(app, /case \.system: return nil/);
  assert.match(app, /\.preferredColorScheme\(appearance\.colorScheme\)/);
  assert.match(app, /\.background\(windowSurface\.ignoresSafeArea\(\)\)/);
});
