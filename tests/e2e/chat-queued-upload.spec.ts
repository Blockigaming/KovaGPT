import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

test("a queued upload can replace a response in progress", async ({ page }) => {
  await fixture(page, "dark", true);
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests: string[] = [];
  await page.route("**/api/chat", async (route) => {
    requests.push(route.request().postData() ?? "");
    if (requests.length === 1) await hold;
    await route
      .fulfill({
        contentType: "text/event-stream",
        body: 'data: {"choices":[{"delta":{"content":"Replacement received."}}]}\n\ndata: [DONE]\n\n',
      })
      .catch(() => {});
  });
  try {
    await page.goto("/");
    await waitForKovaHydration(page);
    const input = page.getByRole("textbox", { name: "Message KovaGPT" });
    await input.fill("Discard this request");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect.poll(() => requests.length).toBe(1);
    await page.getByLabel("Choose files", { exact: true }).setInputFiles({
      name: "replacement.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Replacement attachment contents"),
    });
    await input.fill("Read the replacement attachment");
    await page.getByRole("button", { name: "Queue message" }).click();
    const queue = page.getByRole("region", { name: "Next message" });
    await expect(queue).toContainText("Read the replacement attachment");
    expect(requests).toHaveLength(1);
    await queue.getByRole("button", { name: "replacement.txt" }).click();
    await expect(page.getByText("Replacement received.", { exact: true })).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toContain("Replacement attachment contents");
    expect(requests[1]).not.toContain("Discard this request");
  } finally {
    release();
  }
});
