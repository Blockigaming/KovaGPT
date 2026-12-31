import { expect, test } from "@playwright/test";
import { png } from "../helpers/image-fixture.mjs";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import { revealSidebar } from "./current-ui";

const fence = (kind: string, value: object) =>
  ["```" + kind, JSON.stringify(value), "```"].join("\n");
const widget = (id: string, title: string, mode: string, options: object) =>
  fence("kova-interactive", { version: 1, type: "widget", id, title, mode, ...options });

for (const theme of ["light", "dark"] as const) {
  test(`inline tools and generated files work in ${theme} mode`, async ({
    page,
    browserName,
    hasTouch,
  }) => {
    const viewport = page.viewportSize()!;
    const desktop = viewport.width >= 1024;
    const imageSrc = `data:image/png;base64,${png(8, 8, false, () => [30, 64, 175]).toString("base64")}`;
    const images = [
      { src: imageSrc, alt: "First sample" },
      { src: imageSrc, alt: "Second sample" },
    ];
    const response = [
      "Use these values to compare the sample costs.",
      fence("kova-chart", {
        type: "bar",
        title: "Cost comparison",
        xKey: "group",
        keys: ["cost", "estimate"],
        data: [
          { group: "First", cost: 24, estimate: 28 },
          { group: "Second", cost: 36, estimate: 34 },
        ],
      }),
      fence("kova-chart", {
        type: "volume-3d",
        title: "Sample field",
        data: [
          { x: 0, y: 0, z: 0, value: 2 },
          { x: 1, y: 2, z: 3, value: 8 },
        ],
      }),
      "Adjust the amount to check the calculation.",
      widget("tax", "Calculate tax", "calculator", {
        inputs: [{ id: "amount", label: "Order amount", kind: "number", default: 80 }],
        results: [{ label: "Tax", tokens: ["amount", 0.1, "*"], unit: "USD" }],
      }),
      widget("steps", "Review steps", "checklist", {
        items: [{ label: "Check the totals" }],
      }),
      fence("kova-interactive", {
        version: 1,
        type: "quiz",
        id: "quiz",
        title: "Practice",
        cards: [
          {
            front: "What is 6 × 4?",
            kind: "number",
            answer: 24,
            back: "Six groups of four.",
            image: images[0],
          },
        ],
      }),
      fence("kova-interactive", {
        version: 1,
        type: "quiz",
        id: "deferred",
        title: "Deferred feedback",
        feedback: "end",
        cards: [
          {
            front: "3 + 4",
            kind: "number",
            answer: 7,
            back: "The sum is seven.",
            image: { src: "data:image/png;base64,AAAA", alt: "Broken sample" },
          },
          { front: "2 + 2", kind: "number", answer: 4, back: "The sum is four.", image: images[1] },
        ],
      }),
      fence("kova-interactive", {
        version: 1,
        type: "gallery",
        id: "photos",
        title: "Sample gallery",
        mode: "carousel",
        images,
      }),
      fence("kova-interactive", {
        version: 1,
        type: "gallery",
        id: "compare",
        title: "Sample comparison",
        mode: "comparison",
        images,
      }),
      "```javascript\nconst value = 24;\nconsole.log(value);\n```",
      '```elixir filename="output.exs"\nIO.puts("Hello from Elixir")\n```',
    ].join("\n\n");
    let sent = 0;
    let requestedTimeZone;
    await fixture(page, theme, true, false, "plus");
    await page.route("**/api/chat", async (route) => {
      sent += 1;
      requestedTimeZone = route.request().postDataJSON().timezone;
      await route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ choices: [{ delta: { content: response } }] })}\n\ndata: [DONE]\n\n`,
      });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await revealSidebar(page);
    await page.evaluate(() => {
      const key = "kova:localization:v1";
      const newValue = JSON.stringify({ timeZone: "Asia/Tokyo" });
      localStorage.setItem(key, newValue);
      window.dispatchEvent(
        new StorageEvent("storage", { key, newValue, storageArea: localStorage }),
      );
    });
    const sidebar = page.locator("[data-kova-core-sidebar][data-state=open]");
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveCSS("border-top-right-radius", "0px");
    const main = page.getByRole("main");
    const mainBackground = await main.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    await expect(sidebar).toHaveCSS("background-color", mainBackground);
    if (!desktop) await sidebar.getByRole("button", { name: /close sidebar/i }).click();

    const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
    if (desktop) {
      const tray = page.getByRole("group", { name: "Chat resources" });
      for (const name of ["Choose project", "Files", "Open desktop app"])
        await expect(tray.getByRole("button", { name, exact: true })).toBeVisible();
      await expect(tray.getByRole("button", { name: /^(?:Add |Choose )?plugins?$/i })).toHaveCount(
        0,
      );
      await input.fill("Create a practice qu");
      // At 390px high there is no room for a complete suggestion row.
      // Verify the draft survives resizing and suggestions return when space allows.
      if (viewport.height === 390) {
        const list = page.locator(".kova-home-autocomplete");
        await expect(list).toHaveAttribute("aria-hidden", "true");
        await expect(list.getByRole("button")).toHaveCount(0);
        await page.setViewportSize({ ...viewport, height: 900 });
        await expect(input).toHaveValue("Create a practice qu");
      }
      const suggestions = page.getByRole("list", { name: "Prompt suggestions" });
      const suggestion = suggestions.getByRole("button", { name: "Create a practice quiz" });
      await expect(suggestion).toBeVisible();
      await expect(suggestion.locator("svg")).toBeVisible();
      await suggestion.click();
      await expect(input).toHaveValue("Create a practice quiz");
      await expect(input).toBeFocused();
      if (viewport.height === 390) await page.setViewportSize(viewport);
    }
    // Automatic file previews depend on space left after the sidebar opens.
    const workspace = page.locator(".spec400-chat-workspace");
    const autoPreview = await workspace.evaluate((element) => element.clientWidth >= 1000);
    if (viewport.width >= 1440) expect(autoPreview).toBe(true);
    await input.fill("Create a tax estimator in Elixir");
    const savedNewChatPrompt = () =>
      page.evaluate(() =>
        Object.keys(localStorage).some(
          (key) =>
            key.startsWith("kova-draft-v2:") &&
            key.endsWith(":__new__") &&
            localStorage.getItem(key) === "Create a tax estimator in Elixir",
        ),
      );
    await expect.poll(savedNewChatPrompt).toBe(true);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const pane = page.locator("#result-pane");
    const file = page.getByRole("button", { name: /Open tax-estimator-in-elixir\.exs in preview/ });
    await expect(file).toBeVisible();
    await expect.poll(savedNewChatPrompt).toBe(false);
    if (autoPreview) {
      await expect(pane).toBeVisible();
      await expect
        .poll(async () => {
          const bounds = (await pane.boundingBox())!;
          return Math.abs(bounds.y - (await main.boundingBox())!.y);
        })
        .toBeLessThanOrEqual(1);
      await expect(page.getByRole("button", { name: "Share chat" })).toBeHidden();
    } else {
      // Let the streamed widgets above the file finish laying out before the
      // single click, especially when the landscape viewport is only 390px tall.
      await expect(page.getByText("KovaGPT response complete", { exact: true })).toBeAttached();
      await expect(
        page.getByRole("img", { name: "Interactive 3-D plot: volume-3d" }),
      ).toBeVisible();
      // Center the file in the transcript. Nearest-edge scrolling can leave the
      // button behind the composer in short landscape viewports during reflow.
      await file.evaluate((button) =>
        button.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }),
      );
      await expect(file).toBeInViewport();
      await file.click();
    }
    await expect(pane.getByText('IO.puts("Hello from Elixir")')).toBeVisible();
    await pane.getByRole("button", { name: "Close preview" }).click();

    const chart = page.getByRole("figure", { name: "Interactive chart: Cost comparison" });
    await expect(chart.getByText("Cost comparison", { exact: true })).toBeVisible();
    const surface = await chart.evaluate((element) => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--muted)";
      element.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    expect(surface).not.toBe("rgba(0, 0, 0, 0)");
    await expect(chart).toHaveCSS("background-color", surface);
    await expect(chart).toHaveCSS("border-radius", "16px");
    await expect(chart).toHaveCSS("border-width", "0px");
    await expect(chart).toHaveCSS("box-shadow", "none");
    const legend = chart.getByRole("list", { name: "Chart legend" });
    await expect(legend.getByRole("listitem")).toHaveText(["cost", "estimate"]);
    const values = chart.getByRole("table", { name: "Data used in Cost comparison" });
    await expect(values.getByRole("row", { name: "First 24 28" })).toHaveCount(1);
    await expect(values.getByRole("row", { name: "Second 36 34" })).toHaveCount(1);

    const volume = page.getByRole("figure", { name: "Interactive chart: Sample field" });
    await expect(
      volume.getByRole("img", { name: "Interactive 3-D plot: volume-3d" }),
    ).toBeVisible();
    const rotate = volume.getByRole("slider", { name: "Rotate" });
    await rotate.focus();
    await rotate.press("ArrowRight");
    await expect(rotate).not.toHaveValue("0.7");
    await volume.getByRole("button", { name: "Reset view" }).click();
    await expect(rotate).toHaveValue("0.7");
    const plot = volume.getByRole("img", { name: "Interactive 3-D plot: volume-3d" });
    await plot.scrollIntoViewIfNeeded();
    const bounds = (await plot.boundingBox())!;
    const x = Math.round(bounds.x + bounds.width * 0.42);
    const y = Math.round(bounds.y + bounds.height * 0.5);
    if (!hasTouch || browserName !== "chromium") {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 64, y + 20, { steps: 4 });
      await page.mouse.up();
    } else {
      const device = await page.context().newCDPSession(page);
      await device.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      for (const distance of [16, 32, 48, 64]) {
        await device.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + distance, y: y + distance / 4 }],
        });
      }
      await device.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await device.detach();
    }
    await expect.poll(async () => Number(await rotate.inputValue())).toBeGreaterThan(1.1);

    const calculator = page.getByRole("region", { name: "Calculate tax" });
    await expect(calculator).toHaveText(/8 USD/);
    await calculator.getByRole("spinbutton").fill("120");
    await expect(calculator).toHaveText(/12 USD/);
    const checklist = page.getByRole("region", { name: "Review steps" });
    await checklist.getByRole("checkbox").check();
    await expect(checklist).toHaveText(/1 of 1 completed/);
    const quiz = page.getByRole("region", { name: "Practice", exact: true });
    await expect(quiz.getByRole("img", { name: "First sample" })).toBeVisible();
    await quiz.getByRole("spinbutton").fill("24");
    await quiz.getByRole("button", { name: "Check answer" }).click();
    await expect(quiz.getByText("Correct", { exact: true })).toBeVisible();
    const deferred = page.getByRole("region", { name: "Deferred feedback" });
    // The quiz uses native lazy loading. Small viewports must reach the image
    // before the browser can report its decoding error.
    await deferred.scrollIntoViewIfNeeded();
    await expect(deferred.getByText("Broken sample · Image unavailable")).toBeVisible();
    await deferred.getByRole("spinbutton").fill("7");
    await deferred.getByRole("button", { name: "Next question", exact: true }).click();
    const nextImage = deferred.getByRole("img", { name: "Second sample" });
    await expect(nextImage).toBeVisible();
    await nextImage.scrollIntoViewIfNeeded();
    await expect(nextImage).toHaveJSProperty("naturalWidth", 8);
    await deferred.getByRole("button", { name: "Previous question", exact: true }).click();
    await expect(deferred.getByText("The sum is seven.")).toBeHidden();
    await deferred.getByRole("button", { name: "Back to current question" }).click();
    await deferred.getByRole("spinbutton").fill("3");
    await deferred.getByRole("button", { name: "See score" }).click();
    await expect(deferred.getByText("1 of 2 correct")).toBeVisible();
    await deferred.getByRole("button", { name: "Review answers" }).click();
    await deferred.getByRole("button", { name: "Next question", exact: true }).click();
    await expect(deferred.getByText("Incorrect", { exact: true })).toBeVisible();
    const gallery = page.getByRole("region", { name: "Sample gallery" });
    await expect(gallery.getByRole("img", { name: "First sample" })).toBeVisible();
    await gallery.getByRole("button", { name: "Next image" }).click();
    await expect(gallery.getByRole("img", { name: "Second sample" })).toBeVisible();
    await expect(gallery.getByRole("button", { name: "Next image" })).toBeDisabled();
    const comparison = page.getByRole("region", { name: "Sample comparison" });
    const slider = comparison.getByRole("slider");
    await slider.focus();
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuetext", "51% First sample, 49% Second sample");
    expect(sent).toBe(1);
    expect(requestedTimeZone).toBe("Asia/Tokyo");

    const box = page.locator('.kova-response-output[data-output-kind="code"]');
    const actions = box.locator(".kova-response-copy-panel > button");
    await expect(actions).toHaveCount(1);
    const copy = box.getByRole("button", { name: "Copy code", exact: true });
    await expect(copy).toBeVisible();
    await expect(box.locator("pre code")).toBeVisible();
    // Read dimensions directly. Firefox's automation protocol subtracts
    // fractional viewport coordinates, which can turn 36px into 36.00003px.
    const { width, height } = await copy.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    await expect(copy).toHaveCSS("width", hasTouch || viewport.width <= 1024 ? "44px" : "36px");
    await expect(copy).toHaveCSS("height", hasTouch || viewport.width <= 1024 ? "44px" : "36px");
    expect(width).toBe(height);
    if (hasTouch || !desktop) expect(width).toBeGreaterThanOrEqual(44);
    // Each collapsed chart contains an "Original" palette option. All visible
    // matches still indicate a stray label, even when there are several.
    const original = page.getByText("Original", { exact: true });
    await expect(original.filter({ visible: true })).toHaveCount(0);
    await expect(
      page.locator('[aria-label^="Chat branch: Original."], img[alt="Original"]'),
    ).toHaveCount(0);
  });
}
