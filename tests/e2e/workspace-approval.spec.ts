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
    if (info.project.name === "zoom-200") {
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(2);
    }
    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    await expect(btn("Conversation canvas")).toBeVisible({ timeout: 20000 });
    const close = () => btn("Close panel").click();
    await expect(page.locator(".kw-turn")).toHaveCount(2);
    await expect(page.locator(".kw-meter, .kw-usage, .kw-turn-actions, .kw-pair")).toHaveCount(0);
    await expect(page.locator(".kw-dock")).not.toContainText(/128,000|tokens|estimate/i);
    await expect(page.getByRole("button", { name: /Exclude from context/ })).toHaveCount(0);
    await snap("01-chat");
    await btn("Conversation canvas").focus();
    await snap("01b-canvas-focus");
    await btn("Conversation canvas").click();
    await btn("Context").click();
    const turns = page.locator(".kw-context-list [role=switch]");
    await expect(turns).toHaveCount(2);
    await snap("02-context");
    await turns.first().click();
    await expect(turns.first()).not.toBeChecked();
    await snap("02b-excluded");
    await turns.last().click();
    await expect(turns.last()).not.toBeChecked();
    await snap("02c-excluded");
    await turns.first().click();
    await close();
    await expect(page.locator(".kw-turn[data-excluded=true]")).toHaveCount(1);
    await snap("03-pruned");
    await btn("Conversation canvas").click();
    await btn("Context").click();
    await turns.last().click();
    await expect(turns.last()).toBeChecked();
    await btn("Map").click();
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
    await expect(page.locator(".kw-turn-actions")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Review the draft/ })).toHaveCount(0);
    await snap("10-collapsed");
    await btn("Conversation canvas").click();
    await btn("Follow-ups").click();
    await snap("10b-followups");
    await page.locator(".kw-context-list button").first().click();
    await expect(page.locator(".kw-drawer .kw-assistant")).toContainText("Review access");
    await close();
    await close();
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
    const bounds = await page.evaluate(() => {
      const get = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return {
        buttons: get(".kw-actions").bottom,
        fields: get(".kw-fields").top,
        bottom: get(".kw-fields").bottom,
        composer: get(".spec400-composer").top,
      };
    });
    expect(bounds.buttons).toBeLessThanOrEqual(bounds.fields + 1);
    expect(bounds.bottom).toBeLessThanOrEqual(bounds.composer + 1);
    await expect(page.locator(".kw-fields input")).toHaveCount(3);
    const inside = await page.evaluate(() => {
      const composer = document.querySelector(".spec400-composer")!.getBoundingClientRect();
      const send = document.querySelector('[data-testid="send-button"]')!.getBoundingClientRect();
      return send.bottom <= composer.bottom + 1 && send.right <= composer.right + 1;
    });
    expect(inside).toBe(true);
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
    await page.getByLabel("Reference file", { exact: true }).setInputFiles({
      name: "guide.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Use short sentences and concrete examples."),
    });
    await expect(page.getByLabel("Reference knowledge")).toHaveValue(/concrete examples/);
    await btn("Save agent").scrollIntoViewIfNeeded();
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
    const primary = page.getByTestId("model-selector-trigger");
    await expect(primary).toHaveCount(1);
    const label = await primary.getAttribute("aria-label");
    await primary.click();
    await expect(primary).toHaveAttribute("aria-expanded", "true");
    await snap("21b-model");
    await btn("Select model").click();
    await expect(page.getByRole("group", { name: "Available models" })).toBeVisible();
    await snap("21c-models");
    await page.keyboard.press("Escape");
    await expect(primary).toHaveAttribute("aria-expanded", "false");
    await btn("Compare").click();
    await expect(page.locator(".kova-consumer-model-menu")).toHaveCount(0);
    await expect(page.locator(".kw-compare-menu[data-state=open]")).toBeVisible();
    await expect(btn("Lite")).toBeDisabled();
    await expect(page.locator(".kw-dock select")).toHaveCount(0);
    await snap("22-compare");
    await expect(btn("Compare")).toHaveAttribute("aria-expanded", "true");
    await btn("Change comparison model").click();
    await snap("22b-alternates");
    await btn("Models").click();
    await btn("Medium").click();
    await expect(primary).toHaveAttribute("aria-label", label!);
    await expect(btn("Compare")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".kw-compare-menu")).toHaveCount(0);
    await snap("22c-active");
    await btn("Compare").click();
    await expect(btn("Medium")).toHaveAttribute("aria-pressed", "true");
    await snap("22d-current");
    await page.keyboard.press("Escape");
    await expect(page.locator(".kw-compare-menu")).toHaveCount(0);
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
    await btn("Stop comparing").click();
    await expect(btn("Compare")).toHaveAttribute("aria-pressed", "false");
    await input.fill("");
    await revealSidebar(page);
    await page.locator(".kova-chat-row").filter({ hasText: "Second review chat" }).first().hover();
    await snap("24b-hover");
    await page.getByRole("button", { name: "Pin Second review chat", exact: true }).click();
    await expect(page.locator("#sidebar-pinned-heading")).toBeVisible();
    const gap = await page.evaluate(() => {
      const heading = document.querySelector(".kw-recents .kw-organize")!.getBoundingClientRect();
      return (
        document.querySelector(".kw-recents .kova-chat-row")!.getBoundingClientRect().top -
        heading.bottom
      );
    });
    expect(gap).toBeGreaterThanOrEqual(4);
    const inset = await page
      .locator(".kova-chat-row-main > span.truncate")
      .evaluateAll((titles) =>
        titles.map(
          (title) =>
            title.getBoundingClientRect().left -
            title.closest(".kova-chat-row")!.getBoundingClientRect().left,
        ),
      );
    expect(inset).toHaveLength(2);
    expect(Math.abs(inset[0] - inset[1])).toBeLessThan(2);
    await snap("24c-pinned");
    await btn("Pin Composer review chat").click();
    const pins = page.locator(".kw-sticky .kova-chat-row");
    await expect(pins).toHaveCount(2);
    const spacing = await pins.evaluateAll(
      ([first, second]) =>
        second.getBoundingClientRect().top - first.getBoundingClientRect().bottom,
    );
    expect(spacing).toBeGreaterThanOrEqual(4);
    await snap("24d-pins");
    await btn("Unpin Composer review chat").click();
    await page.getByRole("button", { name: "Unpin Second review chat", exact: true }).click();
    await btn("Organize chats").click();
    await snap("25-organize");
    await expect(page.locator(".kw-recents input[type=checkbox]")).toHaveCount(0);
    for (const f of ["Work", "Q4 Launch", "Copywriting"]) {
      await btn("New folder").click();
      await page.getByLabel("Folder name", { exact: true }).fill(f);
      if (f === "Copywriting") await snap("26-folder");
      await btn("Create folder").click();
    }
    const editChat = btn("Organize Composer review chat");
    await editChat.click();
    await page
      .getByLabel("Destination folder", { exact: true })
      .selectOption({ label: "Work / Q4 Launch / Copywriting" });
    await page.getByLabel("Tag name", { exact: true }).fill("urgent");
    await page.getByLabel("Label color").fill("#bf5a40");
    await snap("26b-edit");
    await btn("Save changes").click();
    await expect(editChat.locator(".kw-single-tag")).toHaveText("#urgent");
    await snap("27-tag");
    await editChat.click();
    await page.getByLabel("Tag name", { exact: true }).fill("python");
    await page.getByLabel("Label color").fill("#3975c5");
    await btn("Save changes").click();
    await expect(editChat.locator(".kw-single-tag")).toHaveCount(1);
    await expect(editChat.locator(".kw-single-tag")).toHaveText("#python");
    await expect(page.getByText("#urgent", { exact: true })).toHaveCount(0);
    await btn("Organize Second review chat").click();
    await page
      .getByLabel("Destination folder", { exact: true })
      .selectOption({ label: "Work / Q4 Launch / Copywriting" });
    await btn("Save changes").click();
    await snap("28-nested");
    await page.getByLabel("Filter tags").fill("tag:python AND NOT tag:draft");
    await expect(editChat).toBeVisible();
    await expect(btn("Organize Second review chat")).toHaveCount(0);
    await snap("29-filter");
    await btn("Work").click();
    await snap("30-closed");
    await btn("Work").click();
    await page.getByLabel("Filter tags").fill("tag:python AND");
    await expect(page.getByText("Use tag:name with AND, OR or NOT.")).toBeVisible();
    await snap("31-invalid");
    await page.getByLabel("Filter tags").fill("tag:draft");
    await expect(page.getByText("No matching chats")).toBeVisible();
    await snap("32-empty");
    await page.getByLabel("Filter tags").fill("");
    await btn("Done organizing chats").click();
    await snap("33-filed");
  });
