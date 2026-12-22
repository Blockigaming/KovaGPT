import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const) {
  test(`observed activity remains expandable above text and generated content · ${theme}`, async ({
    page,
  }) => {
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        { id: "activity-question", role: "user", content: "Review the connected project." },
        {
          id: "activity-answer",
          role: "assistant",
          content: "Here is the project summary.",
          workedMs: 1500,
          activities: [
            {
              activityId: "github-operation",
              tool: "github_read",
              label: "Read the project repository",
              status: "done",
              at: 0,
            },
            {
              activityId: "gmail-operation",
              tool: "gmail_search",
              label: "Gmail access expired",
              status: "failed",
              at: 0,
            },
          ],
        },
        {
          id: "activity-widget",
          role: "assistant",
          content: [
            "Here is the draft based on the available files.",
            "```kova-ui",
            JSON.stringify({
              version: 1,
              type: "document",
              title: "Project summary",
              content: "# Project summary\n\nThe project files are ready for review.",
            }),
            "```",
          ].join("\n\n"),
          activities: [
            {
              activityId: "onedrive-operation",
              tool: "onedrive_search",
              label: "Found the project document in OneDrive",
              status: "done",
              at: 0,
            },
          ],
        },
      ],
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const answer = page.locator('[data-message-id="activity-answer"]');
    const group = answer.locator(".kova-step-group");
    await expect(group).toBeVisible();
    await expect(group).not.toHaveAttribute("open", "");
    await expect(group.locator("summary")).toContainText("Used GitHub");
    await expect(group.locator("summary")).toContainText("needs attention");
    await expect(group.getByText("Gmail access expired", { exact: true })).not.toBeVisible();
    await group.locator("summary").click();
    await expect(group.getByText("Read the project repository", { exact: true })).toBeVisible();
    await expect(group.getByText("Gmail access expired", { exact: true })).toBeVisible();
    await group.locator("summary").click();
    await expect(group).not.toHaveAttribute("open", "");

    const widget = page.locator('[data-message-id="activity-widget"]');
    const widgetActivity = widget.locator(".kova-activity-group");
    await expect(widgetActivity).toBeVisible();
    await expect(widgetActivity).not.toHaveAttribute("open", "");
    await expect(widgetActivity.locator("summary")).toContainText("Used OneDrive");
    await widgetActivity.locator("summary").click();
    await expect(
      widgetActivity.getByText("Found the project document in OneDrive", { exact: true }),
    ).toBeVisible();
    const activityBox = await widgetActivity.boundingBox();
    const answerBox = await widget.locator(".prose-chat").boundingBox();
    expect(
      activityBox && answerBox && activityBox.y + activityBox.height <= answerBox.y + 1,
    ).toBeTruthy();
    expect(
      await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
  });
}
