import { expect, test, type Locator } from "@playwright/test";
import { fixture, owner } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const) {
  test(`source, activity and creation review · ${theme}`, async ({ page, browserName }, info) => {
    test.skip(
      !["desktop-1440x900", "phone-390x844"].includes(info.project.name),
      "Owner review captures use the representative desktop and phone projects.",
    );
    test.setTimeout(150_000);
    const desktop = page.viewportSize()!.width >= 1024;
    await fixture(page, theme, true, true, "free", {
      accountHistory: true,
      savedMessages: [
        { id: "prompt-review", role: "user", content: "Research a release checklist." },
        {
          id: "answer-review",
          role: "assistant",
          content: "Review the interface, verify the interaction, and record the evidence.",
          activities: [
            { tool: "github_read", label: "GitHub read failed", status: "failed" },
            { tool: "web_search", label: "Searched 2 sources", status: "done" },
          ],
          memorySources: {
            ownerId: owner,
            sources: [{ kind: "chat_memory", id: "33333333-3333-4333-8333-333333333333" }],
          },
          sources: [
            {
              id: "review-source-a",
              title: "Example source: interface review",
              url: "https://example.com/interface",
              domain: "example.com",
              snippet: "Review the interface and accessibility.",
            },
            {
              id: "review-source-b",
              title: "Example source: interaction review",
              url: "https://example.org/interactions",
              domain: "example.org",
              snippet: "Verify interactive behavior and record evidence.",
            },
          ],
        },
      ],
    });
    const accountHistoryLoaded = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/chat/history" &&
        url.searchParams.get("cursor") === "1" &&
        response.request().method() === "GET" &&
        response.ok()
      );
    });
    await page.goto("/");
    await waitForKovaHydration(page);
    await accountHistoryLoaded;
    const source = page.locator(".kova-response-sources-pill");
    const main = page.locator("#main-content");
    await expect(source).toBeVisible();
    const historyNotice = page.getByLabel("Chat history synchronization", { exact: true });
    await expect(historyNotice).toHaveCount(0);
    const capture = async (name: string) => {
      await expect(historyNotice).toHaveCount(0);
      return page.screenshot({
        path: info.outputPath(`${theme}-${name}.png`),
        animations: "disabled",
      });
    };
    // The review workflow runs pinned Chromium on both projects. On a phone,
    // dispatch genuine touch-down/up so the pressed screenshot isn't a fake hover.
    const touch =
      !desktop && browserName === "chromium" ? await page.context().newCDPSession(page) : null;
    const press = async (target: Locator, name: string, activate = true) => {
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeEnabled();
      if (desktop) {
        await target.hover();
        await capture(`${name}-hover`);
        await page.mouse.down();
        try {
          await capture(`${name}-pressed`);
        } finally {
          if (!activate) await page.mouse.move(5, 5);
          await page.mouse.up();
        }
      } else if (touch) {
        const box = (await target.boundingBox())!;
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
        });
        try {
          await capture(`${name}-touch-pressed`);
        } finally {
          await touch.send("Input.dispatchTouchEvent", {
            type: activate ? "touchEnd" : "touchCancel",
            touchPoints: [],
          });
        }
      } else if (activate) {
        await target.tap();
      }
    };
    const before = await main.boundingBox();
    const sidebar = await main.getAttribute("data-sidebar");
    if (!desktop) {
      const icons = page.locator(".kova-mobile-conversation-tools button:visible");
      const chrome = await icons.evaluateAll((buttons) =>
        buttons.map((button) => ({
          button: button.getBoundingClientRect().width,
          icon: button.querySelector("svg")?.getBoundingClientRect().width,
        })),
      );
      expect(chrome.length).toBeGreaterThanOrEqual(2);
      expect(chrome.every((item) => item.button >= 44 && (item.icon ?? 0) >= 20)).toBe(true);
      const action = page.locator(".kova-response-action-bar .kova-message-icon-action").first();
      await expect(action).toHaveCSS("min-height", "44px");
      await expect(action.locator("svg")).toHaveCSS("width", "20px");
    }
    await capture("01-source-closed");
    await press(source, "02-source");
    const panel = page.getByRole("dialog", { name: "Pages", exact: true });
    await expect(panel).toBeVisible();
    await expect(source).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toHaveCSS(
      "background-color",
      await main.evaluate((node) => getComputedStyle(node).backgroundColor),
    );
    await expect(page.locator('[data-slot="dialog-overlay"]:visible')).toHaveCount(0);
    if (desktop) {
      await expect(panel).toHaveCSS("border-radius", "0px");
      await expect(panel).toHaveCSS("position", "relative");
      const dock = page.locator("#chat-sources-preview-dock");
      await expect(dock).toHaveCSS("border-left-width", "1px");
      await expect(dock).toHaveCSS("border-left-style", "solid");
      // The generic floating-dialog override previously made the 1px rule
      // transparent. Check the actual computed opacity, not only its width.
      expect(
        await dock.evaluate((node) => {
          const canvas = document.createElement("canvas");
          canvas.width = 1;
          canvas.height = 1;
          const context = canvas.getContext("2d")!;
          context.fillStyle = getComputedStyle(node).borderLeftColor;
          context.fillRect(0, 0, 1, 1);
          return context.getImageData(0, 0, 1, 1).data[3];
        }),
      ).toBeGreaterThan(0);
      await expect
        .poll(async () => Math.abs((await main.boundingBox())!.x - before!.x))
        .toBeLessThan(2);
      await expect
        .poll(async () => (await main.boundingBox())!.width)
        .toBeLessThan(before!.width - 250);
      await expect(main).toHaveAttribute("data-sidebar", sidebar!);
    } else {
      await expect(panel).toHaveCSS("border-top-left-radius", "32px");
      await expect(panel).toHaveCSS("border-top-right-radius", "32px");
      await expect
        .poll(async () => (await panel.boundingBox())!.width)
        .toBe(page.viewportSize()!.width);
      await expect
        .poll(async () => (await panel.boundingBox())!.height)
        .toBeGreaterThan(page.viewportSize()!.height - 4);
    }
    await capture("03-source-open");
    const optionsTrigger = panel.getByRole("button", {
      name: "Options for Example source: interface review",
    });
    const optionsTriggerBox = (await optionsTrigger.boundingBox())!;
    await press(optionsTrigger, "03-source-options-trigger");
    const report = page.getByRole("menuitem", { name: "Report issue" });
    const options = page.locator(".kova-pages-options");
    await expect(report).toBeVisible();
    await expect(report).toHaveAttribute("href", "/contact-support");
    const menuBounds = (await options.boundingBox())!;
    const reportBounds = (await report.boundingBox())!;
    expect(menuBounds.width).toBeLessThan(120);
    expect(menuBounds.height - reportBounds.height).toBeLessThanOrEqual(8);
    expect(Math.abs(menuBounds.y - optionsTriggerBox.y)).toBeLessThan(100);
    if (!desktop) {
      await expect(options).toHaveCSS("border-top-left-radius", "999px");
      expect(reportBounds.height).toBeGreaterThanOrEqual(44);
    }
    await capture("03-source-options");
    await press(report, "03-report-issue", false);
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await panel.locator(".kova-pages-article").first().click();
    const warning = page.getByRole("dialog", { name: "You're leaving KovaGPT" });
    await expect(warning).toBeVisible();
    await capture("03-external-warning");
    await warning.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(warning).toBeHidden();
    await expect(panel).toBeVisible();
    await press(panel.getByRole("button", { name: "Close", exact: true }), "04-source-close");
    await expect(panel).toBeHidden();
    await expect(source).toHaveAttribute("aria-expanded", "false");
    await capture("04-source-reclosed");

    const activity = page
      .getByRole("button", { name: "Activity", exact: true })
      .filter({ visible: true });
    await press(activity, "05-activity-trigger");
    const inventory = page.locator(".kova-conversation-outputs:visible");
    await expect(inventory).toBeVisible();
    await expect(inventory.getByRole("button", { name: "Create an output" })).toHaveCount(0);
    await expect(inventory.getByRole("button", { name: "Add source" })).toHaveCount(0);
    const provider = inventory.locator(".kova-source-provider-github");
    const web = inventory.locator(".kova-source-group > summary").filter({ hasText: "Web search" });
    await expect(provider).toBeVisible();
    await expect(web).toBeVisible();
    const alignment = await inventory.evaluate((node) => {
      const github = node.querySelector(".kova-source-provider-github")!;
      const web = [...node.querySelectorAll(".kova-source-group > summary")].find((item) =>
        item.textContent?.includes("Web search"),
      )!;
      return [
        Math.abs(
          github.children[0].getBoundingClientRect().x - web.children[0].getBoundingClientRect().x,
        ),
        Math.abs(
          github.children[1].getBoundingClientRect().x - web.children[1].getBoundingClientRect().x,
        ),
      ];
    });
    expect(Math.max(...alignment)).toBeLessThan(2);
    await capture("05-activity-collapsed");
    await press(web, "05-activity-web");
    await expect(inventory.locator(".kova-source-branch")).toHaveCount(2);
    await expect(inventory.locator(".kova-source-branch").first()).toBeVisible();
    // The expansion state is an arrow, not a second selected/filled row.
    await page.mouse.move(5, 5);
    const result = inventory.locator(".kova-source-group a").first();
    const transparent = "rgba(0, 0, 0, 0)";
    await expect(web).toHaveCSS("background-color", transparent);
    await expect(result).toHaveCSS("background-color", transparent);
    await capture("06-activity-expanded");
    if (desktop) {
      await result.hover();
      await expect(web).toHaveCSS("background-color", transparent);
      await expect(result).not.toHaveCSS("background-color", transparent);
    }
    await press(result, "06-activity-result", false);
    await expect(web).toHaveCSS("background-color", transparent);
    if (!desktop) await expect(result).toHaveCSS("background-color", transparent);
    const memory = inventory.locator(".kova-source-group > summary").filter({ hasText: "Memory" });
    await expect(memory).toBeVisible();
    await press(memory, "06-activity-memory");
    await expect(inventory.locator(".kova-source-group[open]")).toHaveCount(1);
    await expect(inventory.locator(".kova-source-branch").first()).toBeHidden();
    await expect(memory.locator("..")).toHaveAttribute("open", "");
    await page.mouse.move(5, 5);
    await capture("06-activity-memory-expanded");
    await press(web, "06-activity-web-from-memory");
    await expect(inventory.locator(".kova-source-group[open]")).toHaveCount(1);
    await expect(memory.locator("..")).not.toHaveAttribute("open", "");
    await expect(inventory.locator(".kova-source-branch").first()).toBeVisible();
    await press(web, "06-activity-collapse");
    await expect(inventory.locator(".kova-source-branch").first()).toBeHidden();
    await page.mouse.move(5, 5);
    await capture("06-activity-recollapsed");
    await page.keyboard.press("Escape");
    await expect(inventory).toBeHidden();

    const attach = page.getByRole("button", { name: "Attach", exact: true });
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    await capture("07-composer-closed");
    for (const [kind, format] of [
      ["document", "docx"],
      ["presentation", "pptx"],
      ["spreadsheet", "xlsx"],
    ] as const) {
      await press(attach, `08-attach-${kind}`);
      const menu = page.getByRole("dialog", { name: "Attach files and tools" });
      await expect(menu).toBeVisible();
      const option = menu.getByRole("button", { name: `Create ${kind}`, exact: true });
      await option.scrollIntoViewIfNeeded();
      await expect(option.locator(`[data-format="${format}"]`)).toBeVisible();
      await capture(`08-menu-${kind}`);
      await press(option, `09-create-${kind}`);
      const templates = page.getByRole("region", { name: `${kind} templates` });
      await expect(templates).toBeVisible();
      await expect(
        templates.locator(`.kova-template-preview[data-format="${format}"]`),
      ).toHaveCount(100);
      await capture(`10-preview-${kind}`);
      await press(templates.getByRole("button", { name: "Next templates" }), `11-next-${kind}`);
      await expect(templates.getByRole("button", { name: "Previous templates" })).toBeEnabled();
      await capture(`11-next-${kind}`);
      await press(
        templates.getByRole("button", { name: "Previous templates" }),
        `11-previous-${kind}`,
      );
      await expect(templates.getByRole("button", { name: "Previous templates" })).toBeDisabled();
      const gallery = templates.locator(".kova-template-scroll");
      // Scroll the real gallery to its end, then verify the opposite boundary.
      await gallery.evaluate((node) => node.scrollTo({ left: node.scrollWidth, behavior: "auto" }));
      await expect(templates.getByRole("button", { name: "Next templates" })).toBeDisabled();
      await capture(`11-last-${kind}`);
      await gallery.evaluate((node) => node.scrollTo({ left: 0, behavior: "auto" }));
      await expect(templates.getByRole("button", { name: "Previous templates" })).toBeDisabled();
      await press(templates.getByRole("button", { name: "Create template" }), `12-create-${kind}`);
      await expect(templates.getByRole("button", { name: "Save and use template" })).toBeDisabled();
      await capture(`12-custom-${kind}`);
      await templates.getByRole("textbox", { name: "Template name" }).fill("Review template");
      await templates
        .getByRole("textbox", { name: "Instructions" })
        .fill("Use a clear review layout.");
      await expect(templates.getByRole("button", { name: "Save and use template" })).toBeEnabled();
      await capture(`12-custom-enabled-${kind}`);
      await press(
        templates.getByRole("button", { name: "Save and use template" }),
        `12-custom-save-${kind}`,
      );
      await expect(templates).toBeHidden();
      await expect(input).toHaveValue(/Template instructions: Use a clear review layout\./);
      await capture(`12-custom-selected-${kind}`);
      await input.clear();
      await attach.click();
      await page
        .getByRole("dialog", { name: "Attach files and tools" })
        .getByRole("button", { name: `Create ${kind}`, exact: true })
        .click();
      await expect(
        templates.getByRole("button", { name: "Review template", exact: true }),
      ).toBeVisible();
      await capture(`12-custom-saved-${kind}`);
      await press(templates.getByRole("button", { name: "Close templates" }), `12-close-${kind}`);
      await expect(templates).toBeHidden();
      await attach.click();
      await page
        .getByRole("dialog", { name: "Attach files and tools" })
        .getByRole("button", { name: `Create ${kind}`, exact: true })
        .click();
      await press(
        templates.getByRole("button", { name: "Remove template Review template" }),
        `12-remove-custom-${kind}`,
      );
      await expect(
        templates.getByRole("button", { name: "Review template", exact: true }),
      ).toHaveCount(0);
      await capture(`12-custom-removed-${kind}`);
      await press(templates.locator(".kova-template-card").first(), `13-select-${kind}`);
      await expect(templates).toBeHidden();
      await expect(input).toHaveValue(new RegExp(`Create a ${kind}`, "i"));
      await capture(`13-selected-${kind}`);
      await input.clear();
    }
    await touch?.detach();
  });
}
