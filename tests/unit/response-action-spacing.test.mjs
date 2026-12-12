import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
const component = readFileSync("src/components/ChatMessage.tsx", "utf8");
const styles = readFileSync("src/components/response-action-refinement.css", "utf8");
test("response actions use compact desktop geometry and 36px by 44px coarse targets", () => {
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
  assert.equal(controls.length, 2);
  for (const rule of controls) {
    const values = Object.fromEntries(
      rule.nodes.filter((node) => node.type === "decl").map((node) => [node.prop, node.value]),
    );
    const coarse = rule.parent.type === "atrule";
    if (coarse) assert.equal(rule.parent.params, "(width < 1024px), (pointer: coarse)");
    for (const key of ["width", "height", "min-width", "min-height", "flex-basis"])
      assert.equal(
        values[key],
        coarse ? (key === "height" || key === "min-height" ? "44px" : "36px") : "28px",
      );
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
