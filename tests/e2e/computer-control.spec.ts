import { test, expect } from "@playwright/test";

test("Computer Control separates a browser launch from entering a desktop request", async ({
  page,
}) => {
  await page.goto("/download");
  await page.locator('main a[href="/computer-control"]').click();
  const guide = page.locator("main.computer-guide");
  await expect(guide.getByRole("heading", { level: 1 })).toHaveText(
    "Kova can check dates, draft lists & fill forms on your computer.",
  );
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
  if (await page.evaluate(() => !matchMedia("(forced-colors: active)").matches)) {
    await expect(pause).toBeVisible();
    await pause.click();
    await expect(guide.locator(".cc-hero")).toHaveAttribute("data-paused", "true");
    await expect(guide.locator(".cc-pointer").first()).toBeHidden();
    await expect(guide.locator('.cc-sequence[aria-hidden="false"] .cc-pointer').first()).toHaveCSS(
      "animation-play-state",
      "paused",
    );
    await guide.getByRole("button", { name: "Play animation" }).click();
    await expect(guide.locator(".cc-hero")).toHaveAttribute("data-paused", "false");
    await expect(
      guide.locator('.cc-sequence[aria-hidden="false"] .cc-pointer').first(),
    ).not.toHaveCSS("animation-name", "none");
    await expect(guide.locator('.cc-sequence[aria-hidden="false"] .cc-pointer').first()).toHaveCSS(
      "animation-play-state",
      "running",
    );
  }
  for (const [index, title] of ["Schedule", "Draft", "Form"].entries()) {
    const cinema = guide.locator(".cc-cinema");
    await cinema.getByRole("button", { name: title, exact: true }).click();
    await expect(cinema).toHaveAttribute("data-film", String(index));
    await expect(cinema.getByRole("link", { name: "Try this task" })).toHaveCount(1);
    await expect(cinema.locator('.cc-sequence[aria-hidden="false"] .cc-file')).toHaveText(
      ["Calendar", "Draft.txt", "Project settings"][index],
    );
  }
  const headline = guide.getByRole("heading", { level: 1 });
  for (const [index, label] of ["check dates", "draft lists", "fill forms"].entries()) {
    const action = headline.getByRole("button", { name: label });
    await action.click();
    await expect(action).toHaveAttribute("aria-pressed", "true");
    await expect(guide.locator(".cc-cinema")).toHaveAttribute("data-film", String(index));
    await expect(guide.locator(".cc-guide-decor i")).toHaveCount(6);
  }
  await expect(guide.locator("#cc-start")).toHaveCSS("background-image", "none");
  const pin = guide.locator(".cc-guide-pin");
  const sticky = await page.evaluate(
    () =>
      matchMedia(
        "(min-height:580px) and (prefers-reduced-motion:no-preference) and (forced-colors:none)",
      ).matches,
  );
  await expect(pin).toHaveCSS("position", sticky ? "sticky" : "static");
  if (sticky) {
    const story = guide.locator("#cc-story");
    for (const step of [0, 1, 2, 1, 0]) {
      await story.evaluate(
        (el, n) =>
          window.scrollTo({
            top:
              scrollY +
              el.getBoundingClientRect().top +
              ((el.getBoundingClientRect().height -
                el.firstElementChild!.getBoundingClientRect().height) *
                n) /
                2,
            behavior: "instant",
          }),
        step,
      );
      await expect(story).toHaveAttribute("data-scene", String(step));
      await expect(story.locator(".cc-flow-grid article").nth(step)).toHaveCSS("opacity", "1");
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(guide.locator(".cc-guide-decor i").first()).toHaveCSS("animation-name", "none");
  await expect(guide.locator('.cc-sequence[aria-hidden="false"] .cc-pointer').first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(pin).toHaveCSS("position", "static");
  for (const heading of ["Ask in chat", "Review the request", "Save your draft"]) {
    await expect(guide.getByRole("heading", { name: heading })).toBeVisible();
  }
  const cinema = guide.locator(".cc-cinema");
  for (const [name, task] of [
    ["Schedule", "Find a detail"],
    ["Draft", "Plan a trip"],
    ["Form", "Prepare a form"],
  ] as const) {
    await cinema.getByRole("button", { name, exact: true }).click();
    await cinema.getByRole("link", { name: "Try this task" }).click();
    await expect(
      guide.locator("#cc-examples").getByRole("button", { name: task, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  }
  await expect(guide.locator("[data-kova-computer-task]")).toHaveCount(0);
});

test("Features opens Computer Control without visiting Download", async ({ page }) => {
  await page.goto("/features");
  const entry = page.getByRole("main").getByRole("link", { name: "Computer Control", exact: true });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Kova can check dates, draft lists & fill forms on your computer.",
  );
  await expect(page).toHaveURL(/\/computer-control(?:[?#].*)?$/);
});

test("App previews keep requests readable, including Calculator and custom app names", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/computer-control");
  const demo = page.locator(".cc-product");
  await expect(demo).toBeVisible();
  const app = demo.getByRole("textbox", { name: "App name" });
  const submit = demo.getByRole("button", { name: "Preview opening this app" });
  for (const title of ["Calculator", "TextEdit", "Visual Studio Code", "Affinity Photo"]) {
    await app.fill(title);
    const field = await app.boundingBox();
    const arrow = await submit.boundingBox();
    expect(field).toBeTruthy();
    expect(arrow).toBeTruthy();
    expect(field!.x + field!.width).toBeLessThan(arrow!.x);
    await submit.click();
    await expect(demo.getByText("Open " + title + "?", { exact: true })).toBeVisible();
    await demo.getByText("Don’t allow", { exact: true }).click();
    await expect(demo.getByText("Launch declined")).toBeVisible();
    await demo.getByRole("button", { name: "Try another", exact: true }).click();
  }
  for (const icon of await page.locator(".arc button").all()) {
    await icon.click();
    await expect(app).toHaveAttribute("placeholder", (await icon.getAttribute("aria-label"))!);
  }
  await submit.click();
  await demo.getByText("Allow once").click();
  await expect(demo.getByText("Launch approved")).toBeVisible();
  await expect(demo.locator("a[href^='kovagpt:'],[data-kova-computer-task]")).toHaveCount(0);
  await demo.getByRole("button", { name: "Try another", exact: true }).click();
  for (const invalid of ["https://example.com", "/usr/bin/example", "App --option"]) {
    await app.fill(invalid);
    await expect(submit).toBeDisabled();
  }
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

test("Computer Control launcher keeps nine stable targets when icons lift", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/computer-control");
  const icons = page.getByRole("group", { name: "Choose an app" }).getByRole("button");
  await expect(icons).toHaveCount(9);
  const hover = await page.evaluate(() => matchMedia("(hover:hover) and (pointer:fine)").matches);
  for (const button of await icons.all()) {
    const icon = button.locator(".cc-icon");
    await expect(icon).toBeVisible();
    if (hover) {
      await button.scrollIntoViewIfNeeded();
      const before = await button.evaluate((el: HTMLElement) => [
        el.offsetLeft,
        el.offsetTop,
        el.offsetWidth,
        el.offsetHeight,
      ]);
      await button.hover();
      await expect(icon).not.toHaveCSS("transform", "none");
      expect(
        await button.evaluate((el: HTMLElement) => [
          el.offsetLeft,
          el.offsetTop,
          el.offsetWidth,
          el.offsetHeight,
        ]),
      ).toEqual(before);
    }
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(icons.last().locator(".cc-icon")).toHaveCSS("transform", "none");
});
