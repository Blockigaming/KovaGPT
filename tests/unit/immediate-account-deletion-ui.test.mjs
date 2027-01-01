import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture, text } from "../helpers/kova-react-fixture.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const now = new Date();
const result = {
  state: "finalizing",
  scheduledAt: now.toISOString(),
  recoverUntil: new Date(now.getTime() + 30 * 86400000).toISOString(),
};

function fixture(response) {
  const calls = [],
    statuses = [];
  const f = reactFixture(
    "src/components/ImmediateAccountDeletion.tsx",
    (exports) => () =>
      exports.ImmediateAccountDeletion({
        ownerId: owner,
        disabled: false,
        onStatus: (status) => statuses.push(status),
      }),
    {
      globals: { AbortController },
      modules: {
        "@/components/ui/alert-dialog": Object.fromEntries(
          [
            "AlertDialog",
            "AlertDialogCancel",
            "AlertDialogContent",
            "AlertDialogDescription",
            "AlertDialogFooter",
            "AlertDialogHeader",
            "AlertDialogTitle",
          ].map((name) => [name, name]),
        ),
        "@/lib/account-deletion-client": {
          requestAccountDeletion: async (...args) => {
            calls.push(args);
            return response();
          },
          parseAccountDeletionStatus: (body) => (body.state === "finalizing" ? result : null),
        },
      },
    },
  );
  return { ...f, calls, statuses };
}
const confirm = (f) => f.find("button", (n) => text(n) === "Confirm immediate deletion");
async function fill(f, value) {
  f.find("input", (n) => n.props["aria-label"] === "Type DELETE NOW to confirm").props.onChange({
    target: { value },
  });
  await f.flush();
}
test("immediate deletion dialog requires exact confirmation; success is pending not completed", async () => {
  const f = fixture(() => Response.json({ ...result, accountId: owner }, { status: 202 }));
  await f.flush();
  await f.click("Delete immediately");
  assert.equal(confirm(f).props.disabled, true);
  await fill(f, "DELETE");
  assert.equal(confirm(f).props.disabled, true);
  assert.deepEqual(f.calls, []);
  await fill(f, "DELETE NOW");
  assert.equal(confirm(f).props.disabled, false);
  await f.click("Confirm immediate deletion");
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0].slice(0, 2), [owner, "POST"]);
  assert.ok(f.calls[0][2] instanceof AbortSignal);
  assert.equal(f.statuses[0].state, "finalizing");
  assert.match(f.messages[0][1], /Cleanup is pending/);
  f.unmount();
});
test("reauthentication failure stays visible; unknown result never claims completion", async () => {
  const stale = fixture(() =>
    Response.json({ code: "recent_authentication_required" }, { status: 403 }),
  );
  await stale.flush();
  await stale.click("Delete immediately");
  await fill(stale, "DELETE NOW");
  await stale.click("Confirm immediate deletion");
  assert.match(stale.text(), /Sign out and sign back in to this same account/);
  assert.equal(stale.statuses.length, 0);
  stale.unmount();
  const unknown = fixture(() =>
    Response.json({ ...result, accountId: "different-owner" }, { status: 202 }),
  );
  await unknown.flush();
  await unknown.click("Delete immediately");
  await fill(unknown, "DELETE NOW");
  await unknown.click("Confirm immediate deletion");
  assert.equal(unknown.statuses[0].state, "unknown");
  assert.equal(unknown.messages[0][0], "error");
  unknown.unmount();
});
test("closing account scope aborts the pending request and ignores late owner results", async () => {
  let release;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  await f.flush();
  await f.click("Delete immediately");
  await fill(f, "DELETE NOW");
  await f.click("Confirm immediate deletion");
  assert.equal(f.calls.length, 1);
  f.unmount();
  assert.equal(f.calls[0][2].aborted, true);
  release(Response.json({ ...result, accountId: owner }, { status: 202 }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.statuses, []);
  assert.deepEqual(f.messages, []);
});
