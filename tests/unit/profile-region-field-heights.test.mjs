import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/components/ProfileSettings.tsx", import.meta.url),
  "utf8",
);

test("Profile language and timezone fields match the Time format menu height", () => {
  const trigger = source.match(
    /<SelectTrigger[\s\S]*?aria-label="Time format"[\s\S]*?className="([^"]*)"/,
  );
  assert.ok(trigger, "Time format trigger found");
  assert.match(trigger[1], /\bmin-h-11\b/);
  for (const describedBy of ["profile-language-limit", "profile-time-limit"]) {
    const input = source.match(
      new RegExp(`<Input[^>]*?aria-describedby="${describedBy}"[^>]*?/>`, "s"),
    );
    assert.ok(input, `${describedBy} input found`);
    assert.match(input[0], /className="[^"]*\bmin-h-11\b[^"]*"/);
  }
});
