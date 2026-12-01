import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
const component = readFileSync("src/components/ChatMessage.tsx", "utf8");
const styles = readFileSync("src/components/response-action-refinement.css", "utf8");
test("response actions use compact desktop and phone geometry", () => {
  assert.match(component, /import "\.\/response-action-refinement\.css"/);
  assert.match(component, /kova-response-action-bar/);
  const sheet = postcss.parse(styles);
  const controls = [];
  sheet.walkRules((rule) => {
    if (
      rule.selector.includes(".kova-response-action-bar") &&
      rule.selector.endsWith("button.kova-message-icon-action")
    )
      controls.push(rule);
  });
  assert.equal(controls.length, 3);
  for (const rule of controls) {
    const values = Object.fromEntries(
      rule.nodes.filter((node) => node.type === "decl").map((node) => [node.prop, node.value]),
    );
    const coarse = rule.parent.type === "atrule";
    const phone = coarse && rule.parent.params.startsWith("(width < 768px)");
    for (const key of ["width", "min-width", "flex-basis"])
      assert.equal(values[key], phone ? "34px" : coarse ? "44px" : "28px");
    for (const key of ["height", "min-height"]) {
      assert.equal(values[key], coarse ? "44px" : "28px");
    }
    if (!coarse) assert.equal(values["border-radius"], "8px");
    assert.ok(!rule.nodes.some((node) => node.important));
  }
  assert.match(styles, /stroke-linecap: round/);
  const assistant = postcss.parse(readFileSync("src/styles/assistant.css", "utf8"));
  const tokenRules = [];
  assistant.walkDecls("--chat-message-action", (decl) => {
    if (decl.value === "44px") tokenRules.push(decl.parent.parent.params);
  });
  assert.deepEqual(tokenRules, ["(width < 1024px), (pointer: coarse)"]);
});

test("assistant and Images retain bottom account access without duplicate top avatars", () => {
  for (const path of ["src/routes/index.tsx", "src/routes/images.tsx"])
    assert.doesNotMatch(readFileSync(path, "utf8"), /<UserButton\b/);
  assert.match(readFileSync("src/components/Sidebar.tsx", "utf8"), /kova-rail-account/);
});
