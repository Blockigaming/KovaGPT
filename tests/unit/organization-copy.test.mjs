import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(
  new URL("../../src/components/OrganizationAdminPage.tsx", import.meta.url),
  "utf8",
);

test("Organization page explains the unavailable state in plain words", () => {
  assert.match(page, /description="Manage organization members and admin settings\."/);
  assert.match(
    page,
    /Organization accounts aren't set up yet\. Your personal account keeps working as usual\./,
  );
  for (const jargon of [
    "awaiting service configuration",
    "explicit membership",
    "commercial terms",
  ]) {
    assert.equal(page.includes(jargon), false, jargon);
  }
});
