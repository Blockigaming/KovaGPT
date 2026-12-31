import { registerPickerPlans } from "./workspace-picker-plans";
import { test, expect } from "@playwright/test";
import { chatA, fixture } from "./actual-app-fixture";
import { waitForCommittedChat } from "./chat-history-commit";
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
    await expect(btn("Compare")).toHaveCount(0);
    const picker = (variant: string) =>
      page.locator('.kova-consumer-model-menu[data-picker="' + variant + '"]');
    const first = picker("primary");
    await snap("21a-closed");
    await primary.hover();
    await snap("21a-hover");
    await primary.click();
    await expect(primary).toHaveAttribute("aria-expanded", "true");
    await expect(first.getByRole("slider")).toHaveAttribute("aria-valuetext", "Lite");
    await snap("21b-model");
    await first.getByRole("button", { name: "Select model", exact: true }).hover();
    await snap("21b-select");
    await btn("Select model").click();
    await expect(page.getByRole("group", { name: "Available models" })).toBeVisible();
    await snap("21c-models");
    const buttons = await first.getByTestId(/^consumer-model-kova-/).allTextContents();
    expect(buttons).toHaveLength(7);
    await first.getByTestId("consumer-model-kova-xenon-5").hover();
    await snap("21d-hover");
    await page.keyboard.press("Escape");
    await expect(primary).toHaveAttribute("aria-expanded", "false");
    await expect(first).toHaveCount(0);
    await expect(primary).toHaveAttribute("aria-label", label!);
    await expect(input).toHaveValue("What checks should I run before publishing?");
    expect(requests).toHaveLength(2);
    const toolbar = page.getByRole("group", { name: "Chat tools", exact: true });
    await expect(toolbar.getByRole("button")).toHaveCount(2);
    for (const name of ["Saved prompts", "Agent studio"]) {
      const action = toolbar.getByRole("button", { name });
      await action.hover();
      await snap("22-" + name);
      await action.click();
      await close();
      await expect(input).toHaveValue("What checks should I run before publishing?");
    }
    expect(requests).toHaveLength(2);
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

registerPickerPlans();

for (const theme of ["light", "dark"] as const)
  test(
    "no internet blocks generation and preserves the draft until explicit send " + theme,
    async ({ page, context, browserName }, info) => {
      await fixture(page, theme, true, true, "free", { accountHistory: true });
      const snapshot = (name: string) =>
        page.screenshot({ animations: "disabled", path: info.outputPath(name + ".png") });
      const prompt = "Draft a short notice about the library closing at noon.";
      const answer = "The library closes at noon today.";
      const calls: string[] = [];
      let cloud = 0;
      const writes: string[][] = [];
      // Older installed clients can still expose these bridges. Never invoke them.
      await page.route("**/api/chat", (route) =>
        route.fulfill({
          contentType: "text/event-stream",
          body:
            "data: " +
            JSON.stringify({ choices: [{ delta: { content: answer } }] }) +
            "\n\ndata: [DONE]\n\n",
        }),
      );
      await page.exposeFunction("draftOnDevice", (text: string) => {
        calls.push(text);
        return answer;
      });
      const platform = info.project.use.hasTouch
        ? browserName === "webkit"
          ? "ios"
          : "android"
        : "desktop";
      await page.addInitScript((platform) => {
        const { draftOnDevice } = window as Window & {
          draftOnDevice: (text: string) => Promise<string>;
        };
        if (platform === "ios") {
          const kovaEdge = { postMessage: ({ text }: { text: string }) => draftOnDevice(text) };
          const messageHandlers = { kovaNative: { postMessage() {} }, kovaEdge };
          Object.defineProperty(window, "webkit", { value: { messageHandlers } });
          return;
        }
        if (platform === "android") {
          const port = new EventTarget();
          Object.defineProperty(window, "kovaNative", {
            value: Object.assign(port, {
              async postMessage(value: string) {
                const { id, action, text } = JSON.parse(value);
                if (action !== "local-draft") return;
                const data = id + ":" + (await draftOnDevice(text));
                port.dispatchEvent(new MessageEvent("message", { data }));
              },
            }),
          });
          return;
        }
        Object.defineProperty(navigator, "userAgent", {
          value: navigator.userAgent + " KovaGPTDesktop/0.1.0",
        });
        const fetch = window.fetch.bind(window);
        window.fetch = async (url, init) => {
          if (String(url) === "kova-edge://model/generate" && init?.method === "POST")
            return new Response(await draftOnDevice(String(init.body)));
          return fetch(url, init);
        };
      }, platform);
      page.on("request", (request) => {
        if (new URL(request.url()).pathname === "/api/chat") cloud++;
      });
      await page.route("**/api/chat/history**", (route) => {
        if (route.request().method() === "GET") return route.fallback();
        const { id, mutationId, expectedRevision, payload } = route.request().postDataJSON();
        expect(id).toBe(chatA);
        writes.push(payload.messages.map((message: { content: string }) => message.content));
        return route.fulfill({
          json: { id, mutationId, revision: expectedRevision + 1, syncVersion: 2 + writes.length },
        });
      });
      await page.goto("/");
      await waitForKovaHydration(page);
      await expect(page.locator(".kw-turn")).toHaveCount(2, { timeout: 20000 });
      await waitForCommittedChat(
        page,
        "Draft a release checklist.",
        "Composer review chat",
        "synced",
      );
      await page.waitForLoadState("networkidle");
      // Route handlers can fulfill requests even while Playwright is offline.
      // Block assets and history explicitly until connectivity returns.
      let offline = true;
      await page.route("**/*", (route) =>
        offline ? route.abort("internetdisconnected") : route.fallback(),
      );
      await context.setOffline(true);
      const brand = page.locator(".kova-sidebar-brand:visible").first();
      if (await brand.count()) {
        await expect
          .poll(() => brand.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0);
      }
      const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
      const hint = page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "No internet connection" });
      const tools = page.getByRole("group", { name: "Chat tools", exact: true });
      const compare = tools.getByRole("button", { name: "Compare", exact: true });
      const checkStatus = async (message: string) => {
        await expect(hint).toHaveCount(1);
        const desktop = page.viewportSize()!.width >= 1024;
        await expect(hint).toHaveAttribute("data-x-position", desktop ? "right" : "center");
        await expect(hint).toHaveAttribute("data-y-position", "top");
        await expect(hint.locator("[data-title]")).toHaveText(message);
        await expect(hint.getByRole("button", { name: "Close toast" })).toBeVisible();
        await expect(hint).toBeInViewport({ ratio: 1 });
        await expect(tools).not.toContainText(message);
        await expect
          .poll(() =>
            hint.evaluate((el, desktop) => {
              const box = el.getBoundingClientRect();
              return Math.abs(
                desktop ? innerWidth - box.right - 16 : box.left + box.width / 2 - innerWidth / 2,
              );
            }, desktop),
          )
          .toBeLessThanOrEqual(2);
        await expect(tools.getByRole("button")).toHaveCount(2);
        await expect(tools.getByRole("button", { name: "Saved prompts" })).toBeVisible();
        await expect(tools.getByRole("button", { name: "Agent studio" })).toBeVisible();
        await expect(compare).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        const geometry = await tools.evaluate((row) => {
          const [first, last] = Array.from(row.querySelectorAll("button"), (b) =>
            b.getBoundingClientRect(),
          );
          return {
            overflow: row.scrollWidth - row.clientWidth,
            rightGap: row.getBoundingClientRect().right - last.right,
            gap: last.left - first.right,
            offset: Math.abs(first.y + first.height / 2 - last.y - last.height / 2),
          };
        });
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        expect(Math.abs(geometry.rightGap)).toBeLessThanOrEqual(1);
        expect(geometry.gap).toBeGreaterThanOrEqual(3);
        expect(geometry.offset).toBeLessThanOrEqual(1);
        expect(await hint.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        expect(
          await hint
            .locator("[data-title]")
            .evaluate(
              (el) =>
                el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
            ),
        ).toBeCloseTo(1, 1);
      };
      await input.fill("Find the latest headlines.");
      const required = "No internet connection";
      await checkStatus(required);
      await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeDisabled();
      await snapshot("33b-connection-required");
      const send = page.getByRole("button", { name: "Send message", exact: true });
      for (const draft of [
        "Summarize this text: A short report.",
        "Check the syntax of x = 2",
        prompt,
      ]) {
        await input.fill(draft);
        await checkStatus(required);
        await expect(send).toBeDisabled();
        await expect(send).toHaveAttribute("title", required);
        await input.press("Enter");
        // Enter inserts a line break on touch layouts. It must never submit offline.
        expect([draft, draft + "\n"]).toContain(await input.inputValue());
        await input.fill(draft);
        await expect(page.locator(".kw-turn")).toHaveCount(2);
      }
      await snapshot("34-no-internet-draft");
      expect(writes).toHaveLength(0);
      expect(calls).toHaveLength(0);
      expect(cloud).toBe(0);
      offline = false;
      await context.setOffline(false);
      await expect(hint).toHaveCount(0);
      await expect(input).toHaveValue(prompt);
      await expect(send).toBeEnabled();
      expect(cloud).toBe(0);
      await snapshot("35-reconnected-draft");
      await send.click();
      await expect(page.locator(".kw-turn").last()).toContainText(answer);
      await expect.poll(() => writes.at(-1)?.at(-1), { timeout: 30000 }).toContain(answer);
      await waitForCommittedChat(page, answer, undefined, "synced");
      await expect(hint).toHaveCount(0);
      await snapshot("36-reconnected");
      expect(writes).toHaveLength(1);
      expect(writes[0].at(-2)).toBe(prompt);
      expect(calls).toHaveLength(0);
      expect(cloud).toBe(1);
    },
  );
