import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";

function renderEntry(isIOSApp, mode = "sign-in", pending = false) {
  return reactFixture(
    "src/components/public/PublicWebsite.tsx",
    (exports) => () => exports.PublicWebsiteHome({ mode, pending }),
    {
      modules: {
        "./public-website.css": {},
        "@tanstack/react-router": { Link: "link" },
        "@/components/NovaLogo": { NovaLogo: "logo" },
        "@/components/auth/AuthDialog": { AuthDialog: "auth-dialog" },
        "@/components/PublicFooter": { PublicFooter: "public-footer" },
        "./PublicPlans": { PublicPlans: "public-plans" },
        "@/hooks/use-ios-app": { useIOSApp: () => isIOSApp },
      },
    },
  );
}

test("native iPhone and iPad account entry uses actual shared authentication, not browser marketing", async () => {
  for (const mode of ["sign-in", "sign-up"]) {
    const fixture = renderEntry(true, mode, true);
    await fixture.flush();
    assert.equal(fixture.tree.props["data-kova-native-account-entry"], true);
    assert.equal(fixture.find("main").props["aria-busy"], true);
    const auth = fixture.find("auth-dialog");
    assert.equal(auth.props.mode, mode);
    assert.equal(auth.props.inline, true);
    assert.equal(auth.props.open, true);
    assert.equal(typeof auth.props.onOpenChange, "function");
    assert.equal(fixture.find("link").props.to, "/contact-support");
    assert.doesNotMatch(
      fixture.text(),
      /Use KovaGPT in your browser|Explore KovaGPT|Explore plans/,
    );
    for (const element of fixture.nodes()) {
      assert.notEqual(element.type, "public-plans");
      assert.notEqual(element.type, "public-footer");
      assert.notEqual(element.type, "figure");
    }
  }
});

test("ordinary website keeps its current hero, authentication, pricing and footer", async () => {
  const fixture = renderEntry(false);
  await fixture.flush();
  assert.equal(fixture.find("auth-dialog").props.mode, "sign-in");
  assert.ok(fixture.find("public-plans"));
  assert.match(fixture.text(), /Use KovaGPT in your browser/);
  assert.ok(fixture.find("figure"));
});

test("early native UA marker and scoped CSS prevent public page and plans flashing before hydration", () => {
  const root = readFileSync("src/routes/__root.tsx", "utf8");
  const source = root.match(/const EARLY_THEME_BOOTSTRAP = String.raw`([\s\S]*?)`;/)?.[1];
  assert.ok(source);
  const head = source.slice(0, source.indexOf("  let mode"));
  const run = new Function("navigator", "document", head + "})();");
  for (const [ua, marked] of [
    ["Mozilla/5.0 KovaGPTNative/iOS KovaGPTApp/1.0", true],
    ["Mozilla/5.0 KovaGPTNative/CarPlay KovaGPTApp/1.0", true],
    ["Mozilla/5.0 (iPhone) Safari/604.1", false],
    ["Mozilla/5.0 KovaGPTNative/Android KovaGPTApp/1.0", false],
  ]) {
    const attributes = new Map();
    run({ userAgent: ua }, { documentElement: { setAttribute: (k, v) => attributes.set(k, v) } });
    assert.equal(attributes.get("data-kova-ios") === "true", marked);
  }
  const css = readFileSync("src/components/public/public-website.css", "utf8");
  assert.match(
    css,
    /html\[data-kova-ios="true"\] \[data-kova-account-entry\]:not\(\[data-kova-native-account-entry\]\) \{\s*visibility: hidden;\s*pointer-events: none;/,
  );
});
