import assert from "node:assert/strict";
import test from "node:test";
import { createOutlineRef } from "../../src/components/public/phone-outline-state.ts";

function outline(pathname = "/academy/ai-fundamentals") {
  return { open: false, ownerDocument: { location: { pathname } } };
}

test("one tap on the server outline survives article replacement during hydration", () => {
  const server = outline();
  const attach = createOutlineRef({ querySelector: () => server });
  server.open = true;
  const client = outline();
  const detach = attach(client);
  assert.equal(client.open, true);
  detach();
  const replacement = outline();
  attach(replacement);
  assert.equal(replacement.open, true);
});

test("a closed outline, a different article and a later visit all stay closed", async () => {
  const server = outline();
  const attach = createOutlineRef({ querySelector: () => server });
  const client = outline();
  const detach = attach(client);
  assert.equal(client.open, false);
  client.open = true;
  detach();
  const other = outline("/developers/responses");
  const leave = attach(other);
  assert.equal(other.open, false);
  other.open = true;
  leave();
  await Promise.resolve();
  const later = outline("/developers/responses");
  attach(later);
  assert.equal(later.open, false);
});
