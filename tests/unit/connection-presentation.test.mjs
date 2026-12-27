import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as flows from "../../src/integrations/connection-flows.mjs";
import * as master from "../../src/lib/connector-master-list.mjs";

// Exercise the real review and entitlement metadata without requiring Vite to load artwork.
const modules = {
  "@/integrations/connection-flows.mjs": flows,
  "./connector-master-list.mjs": master,
};
function load(name) {
  const source = readFileSync(`src/lib/${name}.ts`, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", "require", outputText)(exports, (id) => {
    if (/^\.\.\/assets\/plugins\/[\w-]+\.(svg|png)$/u.test(id)) return { default: id };
    assert.ok(Object.hasOwn(modules, id), id);
    return modules[id];
  });
  modules[`./${name}`] = exports;
  return exports;
}

load("connectors-catalog");
load("connector-write-actions");
const { MASTER_PLUGIN_REVIEW_CATALOG } = load("plugin-review-catalog");
load("connector-page-profiles");
const { getConnectionColors } = load("connection-colors");
const { getConnectionPresentation } = load("connection-presentation");

function luminance(hex) {
  assert.match(hex, /^#[a-f\d]{6}$/iu);
  return hex
    .slice(1)
    .match(/../gu)
    .reduce((sum, channel, i) => {
      const value = Number.parseInt(channel, 16) / 255;
      const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
}

test("every connection has three distinct examples, a unique backdrop and accessible mention colors", () => {
  const prompts = new Set();
  const backgrounds = new Set();
  for (const {
    connector: { id },
  } of MASTER_PLUGIN_REVIEW_CATALOG) {
    const details = getConnectionPresentation(id);
    const { background, accentLight, accentDark } = getConnectionColors(id);
    assert.equal(details.background, background);
    assert.equal(details.accentLight, accentLight);
    assert.equal(details.accentDark, accentDark);
    assert.match(background, /gradient\(/u);
    assert.equal(backgrounds.has(background), false, id);
    backgrounds.add(background);
    assert.ok((luminance("#eeeeee") + 0.05) / (luminance(accentLight) + 0.05) >= 4.5, id);
    assert.ok((luminance(accentDark) + 0.05) / (luminance("#333333") + 0.05) >= 4.5, id);
    assert.equal(details.prompts.length, 3);
    for (const prompt of details.prompts) {
      assert.ok(prompt.trim().length > 0);
      assert.equal(prompts.has(prompt), false, id);
      prompts.add(prompt);
    }
  }
});

test("settings use HTTPS provider links and only show supported capabilities", () => {
  for (const {
    connector: { id, domain },
    permissions,
    availability,
  } of MASTER_PLUGIN_REVIEW_CATALOG) {
    const { website, privacy, terms, skills } = getConnectionPresentation(id);
    if (domain) assert.equal(new URL(website).hostname, domain);
    else assert.equal(website, undefined);
    for (const url of [privacy, terms, website].filter(Boolean)) {
      const link = new URL(url);
      assert.equal(link.protocol, "https:");
      assert.equal(link.username + link.password + link.search, "");
    }
    if (availability === "planned") assert.deepEqual(skills, [], id);
    for (const { verification, label } of permissions) {
      assert.equal(
        skills.some((s) => s.description.includes(label)),
        verification === "source_contract",
        id,
      );
    }
  }
  assert.equal(
    getConnectionPresentation("google-drive").privacy,
    "https://policies.google.com/privacy",
  );
  assert.match(
    getConnectionPresentation("google-drive").skills.find(({ name }) => name === "Google Docs")
      .description,
    /Plus or Pro/u,
  );
  for (const id of ["__proto__", "constructor", "not-in-directory"]) {
    assert.throws(() => getConnectionPresentation(id), /Unknown connection/u);
  }
});

test("Drive examples cover file discovery and a confirmation-first folder request", () => {
  const { prompts } = getConnectionPresentation("google-drive");
  assert.match(prompts[0], /title.*links/u);
  assert.match(prompts[1], /file type/u);
  assert.match(prompts[2], /ask before creating.*My Drive/u);
});
