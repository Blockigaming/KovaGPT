import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const) {
  test(`source, activity and creation review · ${theme}`, async ({ page }, info) => {
    test.skip(
      !["desktop-1440x900", "phone-390x844"].includes(info.project.name),
      "Owner review captures use the representative desktop and phone projects.",
    );
    test.setTimeout(120_000);
    const desktop = page.viewportSize()!.width >= 1024;
    await fixture(page, theme, true, true, "free", {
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
    await page.goto("/");
    await waitForKovaHydration(page);
    const source = page.locator(".kova-response-sources-pill");
    const main = page.locator("#main-content");
    await expect(source).toBeVisible();
    const capture = (name: string) =>
      page.screenshot({ path: info.outputPath(`${theme}-${name}.png`), animations: "disabled" });
    const before = await main.boundingBox();
    const sidebar = await main.getAttribute("data-sidebar");
    await capture("01-source-closed");
    if (desktop) {
      await source.hover();
      await capture("02-source-hover");
      await page.mouse.down();
      await capture("02-source-pressed");
      await page.mouse.up();
    } else await source.click();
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
      await expect(panel).toHaveCSS("border-left-width", "1px");
      await expect
        .poll(async () => Math.abs((await main.boundingBox())!.x - before!.x))
        .toBeLessThan(2);
      await expect
        .poll(async () => (await main.boundingBox())!.width)
        .toBeLessThan(before!.width - 250);
      await expect(main).toHaveAttribute("data-sidebar", sidebar!);
    } else {
      await expect(panel).toHaveCSS("border-top-left-radius", "28px");
      await expect(panel).toHaveCSS("border-top-right-radius", "28px");
      await expect
        .poll(async () => (await panel.boundingBox())!.width)
        .toBe(page.viewportSize()!.width);
      await expect
        .poll(async () => (await panel.boundingBox())!.height)
        .toBeGreaterThan(page.viewportSize()!.height - 4);
    }
    await capture("03-source-open");
    await panel
      .getByRole("button", { name: "Options for Example source: interface review" })
      .click();
    await expect(page.getByRole("menuitem", { name: "Report issue" })).toBeVisible();
    await capture("03-source-options");
    await page.keyboard.press("Escape");
    await panel.locator(".kova-pages-article").first().click();
    const warning = page.getByRole("dialog", { name: "You're leaving KovaGPT" });
    await expect(warning).toBeVisible();
    await capture("03-external-warning");
    await warning.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(warning).toBeHidden();
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(source).toHaveAttribute("aria-expanded", "false");
    await capture("04-source-reclosed");

    const activity = page
      .getByRole("button", { name: "Activity", exact: true })
      .filter({ visible: true });
    await activity.click();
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
    if (desktop) {
      await web.hover();
      await capture("05-activity-web-hover");
      await page.mouse.down();
      await capture("05-activity-web-pressed");
      await page.mouse.up();
    } else await web.click();
    await expect(inventory.locator(".kova-source-branch")).toHaveCount(2);
    await expect(inventory.locator(".kova-source-branch").first()).toBeVisible();
    await capture("06-activity-expanded");
    await web.click();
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
      await attach.click();
      const menu = page.getByRole("dialog", { name: "Attach files and tools" });
      await expect(menu).toBeVisible();
      const option = menu.getByRole("button", { name: `Create ${kind}`, exact: true });
      await option.scrollIntoViewIfNeeded();
      await expect(option.locator(`[data-format="${format}"]`)).toBeVisible();
      await capture(`08-menu-${kind}`);
      if (desktop) {
        await option.hover();
        await capture(`09-hover-${kind}`);
        await page.mouse.down();
        await capture(`09-pressed-${kind}`);
        await page.mouse.up();
      } else await option.click();
      const templates = page.getByRole("region", { name: `${kind} templates` });
      await expect(templates).toBeVisible();
      await expect(
        templates.locator(`.kova-template-preview[data-format="${format}"]`),
      ).toHaveCount(100);
      await capture(`10-preview-${kind}`);
      await templates.getByRole("button", { name: "Next templates" }).click();
      await capture(`11-next-${kind}`);
      await templates.getByRole("button", { name: "Create template" }).click();
      await expect(templates.getByRole("button", { name: "Save and use template" })).toBeDisabled();
      await capture(`12-custom-${kind}`);
      await templates.getByRole("textbox", { name: "Template name" }).fill("Review template");
      await templates
        .getByRole("textbox", { name: "Instructions" })
        .fill("Use a clear review layout.");
      await expect(templates.getByRole("button", { name: "Save and use template" })).toBeEnabled();
      await capture(`12-custom-enabled-${kind}`);
      await templates.getByRole("button", { name: "Create template" }).click();
      await templates.locator(".kova-template-card").first().click();
      await expect(templates).toBeHidden();
      await expect(input).toHaveValue(new RegExp(`Create a ${kind}`, "i"));
      await capture(`13-selected-${kind}`);
      await input.clear();
    }
  });
}
