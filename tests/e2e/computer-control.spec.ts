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

test("Computer Control motion can be paused and the walkthrough works without motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/computer-control");
  const guide = page.locator("main.computer-guide");
  await expect(guide.getByRole("status")).not.toBeEmpty();
  const pause = guide.getByRole("button", { name: "Pause animation" });
  if (await pause.isVisible()) {
    await pause.click();
    await expect(guide.locator(".cc-product .cc-wallpaper")).toHaveCSS(
      "animation-play-state",
      "paused",
    );
    await guide.getByRole("button", { name: "Play animation" }).click();
    await expect(guide.locator(".cc-product .cc-wallpaper")).toHaveCSS(
      "animation-play-state",
      "running",
    );
    const story = guide.locator("#cc-story");
    for (const step of [0, 1, 2]) {
      await story.evaluate(
        (el, n) =>
          window.scrollTo({
            top:
              scrollY +
              el.getBoundingClientRect().top +
              ((el.getBoundingClientRect().height - innerHeight) * n) / 2,
            behavior: "instant",
          }),
        step,
      );
      await expect(story).toHaveAttribute("data-scene", String(step));
      await expect(story.locator(".cc-copy>div").nth(step)).toHaveCSS("opacity", "1");
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(guide.locator(".cc-product .cc-wallpaper")).toHaveCSS("animation-name", "none");
  await expect(guide.locator(".cc-stage")).toHaveCSS("position", "static");
  for (const heading of ["Ask in chat.", "You decide.", "Watch it open."]) {
    await expect(guide.getByRole("heading", { name: heading })).toBeVisible();
  }
  await expect(guide.locator("[data-kova-computer-task]")).toHaveCount(0);
});

test("Features opens Computer Control without visiting Download", async ({ page }) => {
  await page.goto("/features");
  const entry = page.getByRole("main").getByRole("link", { name: "Computer Control", exact: true });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Computer Control");
  await expect(page).toHaveURL(/\/computer-control(?:[?#].*)?$/);
});

test("Calculator leaves the chat request readable when the laptop demo finishes", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/computer-control");
  const demo = page.locator(".cc-product");
  if (await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) {
    await expect(page.getByRole("heading", { name: "Ask in chat." })).toBeVisible();
    return;
  }
  await expect(demo).toBeVisible();
  const request = await demo.locator(".cc-request").boundingBox();
  const draft = await demo.locator(".cc-doc").boundingBox();
  expect(draft).toBeTruthy();
  expect(request!.x + request!.width).toBeLessThan(draft!.x);
  await page.getByRole("button", { name: "Open Calculator", exact: true }).click();
  const appRequest = await demo.locator(".cc-request").boundingBox();
  const calculator = await demo.locator(".cc-calc").boundingBox();
  expect(request).toBeTruthy();
  expect(calculator).toBeTruthy();
  expect(appRequest!.x + appRequest!.width).toBeLessThan(calculator!.x);
});
test("Computer Control examples separate approvals and keep completed changes after stopping", async ({
  page,
}) => {
  await page.goto("/computer-control");
  const area = page.locator("#cc-examples");
  const press = (name: string) => area.getByRole("button", { name, exact: true }).click();
  await press("Windows");
  for (const [name, count, expected] of [
    ["Plan a trip", 1, "Notepad"],
    ["Prepare a form", 3, "Ready for review"],
    ["Read a report", 1, "Page 2 of 4"],
    ["Find a detail", 0, "10:30 AM"],
    ["Open apps", 2, "Notepad · Open"],
  ] as const) {
    await press(name);
    await press("Continue");
    for (let i = 0; i < count; i++) await press("Allow once");
    await expect(area.locator(".cc-sheet")).toContainText(expected);
    await expect(area.getByText("Result", { exact: true })).toBeVisible();
    await press("Replay example");
  }
  await press("Mac");
  await expect(area.locator(".cc-sheet")).toContainText("Finder");
  await press("Prepare a form");
  await press("Continue");
  await press("Allow once");
  await press("Don’t allow");
  await expect(area.locator(".cc-sheet")).toContainText("Weekly update");
  await expect(area.locator(".cc-sheet")).toContainText("☐ Wrap");
  await expect(area.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(area.locator("a[href^='kovagpt:'],[data-kova-computer-task]")).toHaveCount(0);
});
