import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
test("desktop chat header does not duplicate the sidebar brand or composer model picker", () => {
  const source = readFileSync("src/components/DesktopChatToolbar.tsx", "utf8");
  const header = source.match(
    /<header\b[^>]*className="kova-topbar kova-desktop-topbar[^"]*"[^>]*>[\s\S]*?<\/header>/,
  )?.[0];
  assert.ok(header, "Desktop toolbar header must retain its reference class");
  assert.doesNotMatch(header, /ResponsiveModelSelector|NovaLogo/);
  assert.match(header, /sidebarOpen \? "" : "KovaGPT"/);
  assert.match(header, /\{actions\}/);
  const composer = readFileSync("src/components/ChatInput.tsx", "utf8");
  assert.match(composer, /ResponsiveModelSelector|ModelSelector/);
});
