import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { render as renderComponent } from "@react-email/components";
import { render } from "@react-email/render";

// Both installed renderers convert HTML through different versions of htmlparser2.
for (const [name, renderer] of [
  ["components", renderComponent],
  ["render", render],
]) {
  test(`plain text email preserves nested text and entities via ${name}`, async () => {
    const body = createElement("p", null, "Tasks & ", createElement("span", null, "reminders"));
    const text = await renderer(body, { plainText: true });
    assert.equal(text.trim(), "Tasks & reminders");
  });
}
