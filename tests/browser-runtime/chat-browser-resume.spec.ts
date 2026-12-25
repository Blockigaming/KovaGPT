import { expect, test } from "@playwright/test";
import { visibleBrowserPageText } from "../../src/lib/chat-browser-resume";

test("resumed page evidence contains rendered content but not form values or hidden text", async ({
  page,
}) => {
  await page.setContent(`
    <main>
      <p>Authorized account page</p>
      <form><p>Private form text</p><input value="secret-value"></form>
      <input type="password" value="secret-password">
      <div hidden>hidden-private-text</div>
      <div style="opacity:0"><p>invisible-private-text</p></div>
      <div contenteditable>private-draft</div>
      <p>Visible balance information</p>
    </main>
  `);
  const text = await page.locator("body").evaluate(visibleBrowserPageText);
  expect(text).toContain("Authorized account page");
  expect(text).toContain("Visible balance information");
  expect(text).not.toMatch(/private|secret|invisible/i);
});
