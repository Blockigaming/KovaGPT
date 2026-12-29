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
    const trigger = btn("Compare");
    const picker = (variant: string) =>
      page.locator('.kova-consumer-model-menu[data-picker="' + variant + '"]');
    const first = picker("primary");
    const second = picker("compare");
    const style = (target: typeof first) =>
      target.evaluate((node) => {
        const css = getComputedStyle(node);
        return [
          css.width,
          css.borderRadius,
          css.backgroundColor,
          css.padding,
          css.fontFamily,
          css.fontSize,
          css.boxShadow,
        ];
      });
    await snap("21a-closed");
    await primary.hover();
    await snap("21a-hover");
    await primary.click();
    await expect(primary).toHaveAttribute("aria-expanded", "true");
    await expect(first.getByRole("slider")).toHaveAttribute("aria-valuetext", "Lite");
    await snap("21b-model");
    const originalStyle = await style(first);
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
    await trigger.click();
    await expect(first).toHaveCount(0);
    await expect(second).toHaveAttribute("data-state", "open");
    const slider = second.getByRole("slider", { name: "Response effort" });
    await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
    await expect(slider).toHaveAttribute("max", "4");
    await expect(trigger).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".kw-dock select, .kw-compare-menu, .kw-efforts")).toHaveCount(0);
    await snap("22-compare");
    expect(await style(second)).toEqual(originalStyle);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const modelsButton = second.getByRole("button", { name: "Select model", exact: true });
    await modelsButton.hover();
    await snap("22a-select");
    await modelsButton.click();
    await expect(second.getByTestId(/^consumer-model-kova-/)).toHaveText(buttons);
    await snap("22b-alternates");
    const xenon = second.getByTestId("consumer-model-kova-xenon-5");
    await xenon.hover();
    await snap("22b-hover");
    await xenon.click();
    await expect(trigger).toHaveAttribute("title", "Compare with Xenon 5 Lite");
    await snap("22b-manual");
    await modelsButton.click();
    await expect(xenon).toHaveAttribute("aria-pressed", "true");
    await snap("22b-selected");
    await btn("Back to response effort").click();
    await slider.press("End");
    await expect(trigger).toHaveAttribute("title", "Compare with Xenon 5 Max");
    await snap("22b-max");
    const reset = second.getByRole("button", {
      name: "Reset to recommended model and Lite effort",
    });
    await reset.hover();
    await snap("22b-reset");
    await reset.click();
    await expect(trigger).toHaveAttribute("aria-pressed", "false");
    await expect(slider).toHaveValue("0");
    await snap("22b-matched");
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuetext", "Medium");
    await expect(trigger).toHaveAttribute("title", "Compare with Neon 4.6 Medium");
    await expect(primary).toHaveAttribute("aria-label", label!);
    await expect(trigger).toHaveAttribute("aria-pressed", "true");
    await expect(input).toHaveValue("What checks should I run before publishing?");
    await page.keyboard.press("Escape");
    await expect(second).toHaveCount(0);
    await snap("22c-active");
    await trigger.click();
    await expect(slider).toHaveAttribute("aria-valuetext", "Medium");
    await snap("22d-current");
    await page.keyboard.press("Escape");
    await expect(second).toHaveCount(0);
    expect(requests).toHaveLength(2);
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
    expect(
      requests
        .slice(-2)
        .map((x) => x.hostedModel)
        .sort(),
    ).toEqual(["kova-argon-4.6", "kova-neon-4.6"]);
    await btn("Stop comparing").hover();
    await snap("24a-stop");
    await btn("Stop comparing").click();
    await trigger.hover();
    await snap("24a-hover");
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

registerPickerPlans();

for (const theme of ["light", "dark"] as const)
  test(
    "first native draft works offline and syncs once on reconnect " + theme,
    async ({ page, context, browserName }, info) => {
      await fixture(page, theme, true, true, "free", { accountHistory: true });
      const snapshot = (name: string) =>
        page.screenshot({ animations: "disabled", path: info.outputPath(name + ".png") });
      const prompt = "Draft a short notice about the library closing at noon.";
      const answer = "The library closes at noon today.";
      const calls: string[] = [];
      let cloud = 0;
      const writes: string[][] = [];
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
      await page.waitForLoadState("networkidle");
      // Route handlers can fulfill requests even while Playwright is offline.
      // Block assets and history explicitly until the first local reply is durable.
      let offline = true;
      await page.route("**/*", (route) =>
        offline ? route.abort("internetdisconnected") : route.fallback(),
      );
      await context.setOffline(true);
      const brand = page.locator(".kova-sidebar-brand:visible").first();
      if (await brand.count()) {
        await expect
          .poll(() =>
            brand.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth),
          )
          .toBeGreaterThan(0);
      }
      const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
      const hint = page.getByRole("status").filter({ hasText: /^Offline/ });
      const tools = page.getByRole("group", { name: "Chat tools", exact: true });
      const compare = tools.getByRole("button", { name: "Compare", exact: true });
      const checkStatus = async (message: string, comparing = false) => {
        await expect(hint).toHaveCount(1);
        await expect(hint).toHaveAccessibleName(message);
        await expect(hint.locator(":scope > span").first()).toHaveText(message);
        await expect(hint).toBeInViewport({ ratio: 1 });
        await expect(tools.getByRole("button")).toHaveCount(comparing ? 4 : 3);
        await expect(tools.getByRole("button", { name: "Saved prompts" })).toBeVisible();
        await expect(tools.getByRole("button", { name: "Agent studio" })).toBeVisible();
        await expect(compare).toHaveAttribute("aria-pressed", String(comparing));
        await page.evaluate(() => document.fonts.ready);
        const geometry = await tools.evaluate((row) => {
          const status = row.querySelector<HTMLElement>('[role="status"]')!;
          const box = status.getBoundingClientRect();
          const controls = Array.from(row.querySelectorAll("button"), (button) =>
            button.getBoundingClientRect(),
          );
          return {
            text: status.innerText,
            overflow: Math.max(
              status.scrollWidth - status.clientWidth,
              row.scrollWidth - row.clientWidth,
            ),
            gap: controls[0].left - box.right,
            offset: Math.max(
              ...controls.map((control) =>
                Math.abs(control.y + control.height / 2 - box.y - box.height / 2),
              ),
            ),
            lines: box.height / parseFloat(getComputedStyle(status).lineHeight),
          };
        });
        expect(geometry.text).toMatch(/^Offline/);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        expect(geometry.gap).toBeGreaterThanOrEqual(3);
        expect(geometry.offset).toBeLessThanOrEqual(1);
        expect(geometry.lines).toBeCloseTo(1, 1);
      };
      await input.fill("Find the latest headlines.");
      const required = "Offline. Your draft is preserved. Reconnect to send.";
      await checkStatus(required);
      await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeDisabled();
      await snapshot("33b-connection-required");
      await compare.click();
      await checkStatus(required, true);
      await snapshot("33c-offline-compare");
      await tools.getByRole("button", { name: "Stop comparing" }).click();
      await input.fill(prompt);
      await checkStatus("Offline · Runs on this device");
      const send = page.getByRole("button", { name: "Send message", exact: true });
      await expect(send).toHaveAttribute("title", "Use on-device model");
      await snapshot("34-offline-draft");
      await send.click();
      await expect(page.locator(".kw-turn").last()).toContainText("On device");
      await expect(page.locator(".kw-turn").last()).toContainText(answer);
      await waitForCommittedChat(page, answer);
      expect(writes).toHaveLength(0);
      await checkStatus("Offline · Saved chats sync when you reconnect");
      await snapshot("35-on-device");
      offline = false;
      await context.setOffline(false);
      await expect.poll(() => writes.at(-1)?.at(-1), { timeout: 30000 }).toContain(answer);
      await waitForCommittedChat(page, answer, undefined, "synced");
      await expect(hint).toHaveCount(0);
      await snapshot("36-reconnected");
      expect(writes).toHaveLength(1);
      expect(writes[0].at(-2)).toBe(prompt);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toContain(prompt);
      expect(cloud).toBe(0);
    },
  );
