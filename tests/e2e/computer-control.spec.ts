import { test, expect } from "@playwright/test";

test("Computer Control separates a browser launch from entering a desktop request", async ({
  page,
}) => {
  await page.goto("/download");
  await page.locator('main a[href="/computer-control"]').click();
  const guide = page.locator("main.computer-guide");
  await expect(guide.getByRole("heading", { level: 1 })).toHaveText("Computer Control");
  await expect(guide.getByRole("status")).toHaveText(/installed desktop app|on that computer/);
  const launch = guide.locator('a[href^="kovagpt:"]');
  const desktop = await page.evaluate(
    () =>
      /Windows NT|Macintosh/i.test(navigator.userAgent) &&
      !/Mobile|Android|iPhone|iPad/i.test(navigator.userAgent) &&
      !(/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1),
  );
  if (desktop) {
    await expect(launch).toHaveAttribute("href", "kovagpt://open");
    await launch.evaluate((node) =>
      node.addEventListener("click", (event) => event.preventDefault(), { once: true }),
    );
    await launch.click();
    await expect(guide.getByRole("status")).toContainText("Nothing opened?");
  } else {
    await expect(launch).toHaveCount(0);
    await expect(guide).toContainText("Continue on a Mac or Windows PC");
  }
  await expect(guide.locator("[data-kova-computer-task]")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.kovaComputer = "desktop";
  });
  await expect(guide.getByRole("link", { name: "Open chat" })).toHaveAttribute("href", "/");
  await expect(guide.getByRole("link", { name: "Manage permissions" })).toHaveAttribute(
    "href",
    "/?settings=security",
  );
  await expect(launch).toHaveCount(0);
  expect(await guide.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});
