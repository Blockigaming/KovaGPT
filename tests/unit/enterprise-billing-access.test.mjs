import test from "node:test";
import assert from "node:assert/strict";
import { enterpriseBillingAllowed } from "../../src/lib/enterprise-billing-access.ts";

const org = "org";
const scope = { id: org, active: true, canAdminister: true, role: "owner" };
const entitled = { features: { billing: true }, administration: ["billing"] };

test("billing reads require current role, organization scope and negotiated permission", () => {
  assert.equal(enterpriseBillingAllowed([scope], org, entitled), true);
  assert.equal(enterpriseBillingAllowed([{ ...scope, role: "admin" }], org, entitled), true);
  for (const denied of [
    [],
    [null],
    [scope, scope],
    [{ ...scope, id: "other" }],
    [{ ...scope, active: false }],
    [{ ...scope, canAdminister: false }],
    [{ ...scope, role: "member" }],
    [{ ...scope, role: null }],
  ]) {
    assert.equal(enterpriseBillingAllowed(denied, org, entitled), false);
  }
  assert.equal(
    enterpriseBillingAllowed([scope], org, { ...entitled, features: { billing: false } }),
    false,
  );
  assert.equal(
    enterpriseBillingAllowed([scope], org, { ...entitled, administration: ["members"] }),
    false,
  );
});
