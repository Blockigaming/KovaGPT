import { test, expect } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";
for (const theme of ["light", "dark"] as const)
  test("workspace " + theme, async ({ page }, info) => {
    test.setTimeout(110000);
    await fixture(page, theme, true, true, "plus", { accountHistory: true, branched: true });
    const btn = (name: string) => page.getByRole("button", { name, exact: true });
    const snap = async (state: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ animations: "disabled", path: info.outputPath(state + ".png") });
    };
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/chat", async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      const text =
        body.mode === "thinking"
          ? "Review access, test on mobile, then publish."
          : "Review access, test on desktop, then publish.";
      const event = (data: object) => "data: " + JSON.stringify(data) + "\n\n";
      await route.fulfill({
        contentType: "text/event-stream",
        body:
          event({ choices: [{ delta: { content: text } }] }) +
          event({ usage: { prompt_tokens: 217 } }) +
          "data: [DONE]\n\n",
      });
    });
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await expect(btn("Conversation canvas")).toBeVisible({ timeout: 20000 });
    const close = () => btn("Close panel").click();
    await expect(page.locator(".kw-turn")).toHaveCount(2);
    await snap("01-chat");
    await btn("Conversation canvas").focus();
    await snap("01b-canvas-focus");
    await btn("Exclude from context · user").click();
    await snap("01c-pruned-user");
    await btn("Exclude from context · assistant").click();
    await snap("01d-pruned-both");
    await btn("Include in context · assistant").click();
    await btn("Include in context · user").click();
    await page.locator(".kw-meter").click();
    await snap("02-usage");
    await page.locator(".kw-meter").click();
    await btn("Exclude from context · assistant").click();
    await snap("03-pruned");
    await btn("Include in context · assistant").click();
    await btn("Conversation canvas").click();
    await snap("04-canvas");
    await page.locator(".kw-board article button").first().click();
    await snap("05-selection");
    await btn("Zoom out").click();
    await snap("06-zoom");
    const cards = page.locator(".kw-board article");
    await expect(cards).toHaveCount(3);
    await cards.first().locator("button").first().click();
    await cards.nth(1).locator("button").first().click();
    await cards.nth(2).locator("button").first().click();
    await snap("06b-two-paths");
    await btn("Merge branches").click();
    await expect(btn("Add to draft")).toBeVisible();
    await snap("06c-merged");
    await close();
    await page
      .locator(".kw-turn")
      .last()
      .getByText("Review the draft.", { exact: false })
      .first()
      .evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
      });
    await expect(btn("Ask about this")).toBeVisible();
    await snap("07-quote");
    await btn("Ask about this").click();
    await snap("08-thread");
    await page.getByLabel("Ask about this passage").fill("What should I review?");
    await btn("Ask").click();
    await expect(page.locator(".kw-drawer .kw-assistant")).toBeVisible();
    await snap("09-reply");
    await close();
    await snap("10-collapsed");
    await input.fill("/");
    await expect(page.getByRole("group", { name: "Chat commands" })).toBeVisible();
    await snap("11-slash");
    await input.fill("/review");
    await snap("12-search");
    await page.getByRole("button", { name: /Review code.*Engineering/ }).click();
    await snap("13-fields");
    for (const [name, text] of [
      ["role", "developer"],
      ["language", "Python"],
      ["focus_area", "correctness"],
    ])
      await page.locator(".kw-fields").getByLabel(name).fill(text);
    await expect(input).toHaveValue(
      "Act as a developer and review this Python snippet for correctness.",
    );
    await snap("14-filled");
    await input.fill("");
    await btn("Saved prompts").click();
    await snap("15-prompts");
    await page.getByLabel("Prompt name").fill("Release note");
    await page.getByLabel("Category", { exact: true }).fill("Product");
    await page
      .getByLabel("Template", { exact: true })
      .fill("Describe {{feature}} for {{audience}}.");
    await snap("15b-new-template");
    await btn("Save prompt").click();
    await snap("15c-saved-template");
    await btn("Edit").first().click();
    await snap("16-edit");
    await close();
    await btn("Agent studio").click();
    await snap("17-studio");
    await page.getByLabel("Agent name").fill("editor");
    await page.getByLabel("Instructions", { exact: true }).fill("Review copy for clarity.");
    await page.getByLabel("Preferred output schema").fill("Findings and suggested edits");
    await page.getByLabel("Read files", { exact: true }).check();
    await page.getByLabel("Web search", { exact: true }).check();
    await snap("18-permissions");
    await page.getByLabel("Code execution").check();
    await page
      .getByLabel("Reference file", { exact: true })
      .setInputFiles({
        name: "guide.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Use short sentences and concrete examples."),
      });
    await expect(page.getByLabel("Reference knowledge")).toHaveValue(/concrete examples/);
    await snap("18b-knowledge");
    await btn("Save agent").click();
    await expect(btn("@editor")).toBeVisible();
    await snap("19-saved");
    await close();
    await input.fill("@ed");
    await snap("20-mention");
    await btn("@editor").click();
    await snap("21-agent");
    await input.fill("What checks should I run before publishing?");
    await btn("Compare").click();
    await snap("22-compare");
    await page.getByLabel("Configuration 2").selectOption("kova-argon-4.6:instant");
    await snap("22b-same");
    await page.getByLabel("Configuration 2").selectOption("kova-argon-4.6:thinking");
    await btn("Send message").click();
    await expect(page.locator(".kw-split mark").first()).toBeVisible({ timeout: 10000 });
    await snap("23-diff");
    await btn("Highlight differences").click();
    await snap("24-plain");
    await close();
    expect(requests).toHaveLength(4);
    expect(
      requests
        .slice(-2)
        .map((x) => x.mode)
        .sort(),
    ).toEqual(["instant", "thinking"]);
    await btn("Compare").click();
    await input.fill("");
    await revealSidebar(page);
    await page.locator(".kova-chat-row").filter({ hasText: "Second review chat" }).first().hover();
    await snap("24b-hover");
    await page.getByRole("button", { name: "Pin Second review chat", exact: true }).click();
    await expect(page.locator("#sidebar-pinned-heading")).toBeVisible();
    await snap("24c-pinned");
    await page.getByRole("button", { name: "Unpin Second review chat", exact: true }).click();
    await btn("Organize chats").click();
    await snap("25-organize");
    for (const f of ["Work", "Q4 Launch", "Copywriting"]) {
      await page.getByLabel("New folder", { exact: true }).fill(f);
      await btn("Add").click();
    }
    await page.getByLabel("Select Composer review chat").check();
    await page.getByLabel("Select Second review chat").check();
    await snap("26-bulk");
    await page.getByLabel("Tag name").fill("python");
    await btn("Apply tag").click();
    await snap("27-tags");
    await page.getByLabel("Tag name").fill("urgent");
    await page.getByLabel("Label color").fill("#ce5050");
    await btn("Apply tag").click();
    await snap("27b-multiple");
    await btn("Move 2 here").click();
    await snap("28-nested");
    await page.getByLabel("Filter tags").fill("tag:python AND NOT tag:draft");
    await snap("29-filter");
    await btn("Work").click();
    await snap("30-closed");
    await btn("Work").click();
    await page.getByLabel("Filter tags").fill("tag:python AND");
    await snap("31-invalid");
    await page.getByLabel("Filter tags").fill("tag:draft");
    await snap("32-empty");
    await page.getByLabel("Filter tags").fill("");
    await btn("Organize chats").click();
    await snap("33-filed");
  });
