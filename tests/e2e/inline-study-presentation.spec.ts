import { expect, test, type Locator } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForCommittedChat } from "./chat-history-commit";
import { revealSidebar, dismissMobileSidebar } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

async function renderedColor(locator: Locator) {
  return locator.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.fillStyle = getComputedStyle(element).color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  });
}

// Read the actual pixels. A checked state alone also passes for a hollow ring.
async function expectSolidChoice(choice: Locator) {
  await expect(choice).toBeChecked();
  await expect(choice).toHaveCSS("background-image", "none");
  const png = await choice.screenshot({ scale: "css" });
  const samples = await choice.evaluate(async (input, data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const x = Math.floor(image.width / 2);
    const y = Math.floor(image.height / 2);
    ctx.fillStyle = getComputedStyle(input.closest("label")!).color;
    ctx.fillRect(0, 0, 1, 1);
    const expected = ctx.getImageData(0, 0, 1, 1).data;
    return [-4, 0, 4].map((dx) => {
      const pixel = ctx.getImageData(x + dx, y, 1, 1).data;
      return Math.max(...[0, 1, 2].map((i) => Math.abs(pixel[i] - expected[i])));
    });
  }, png.toString("base64"));
  expect(Math.max(...samples)).toBeLessThanOrEqual(3);
}

for (const theme of ["light", "dark"] as const) {
  test(`inline questions keep concise spacing, borderless cards and colored results (${theme})`, async ({
    page,
  }, info) => {
    const block = {
      version: 1,
      type: "quiz",
      id: "pairs",
      title: "Practice with pairs",
      cards: [
        {
          front: "How many items are in two pairs?",
          options: [
            { value: "three", label: "Three" },
            { value: "four", label: "Four" },
          ],
          answer: "four",
          back: "Two pairs contain four items.",
        },
        {
          front: "What is two plus two?",
          options: [
            { value: "three", label: "Three" },
            { value: "four", label: "Four" },
          ],
          answer: "four",
          back: "Adding two and two gives four.",
        },
      ],
    };
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        { id: "quiz-request", role: "user", content: "Make a short practice quiz." },
        {
          id: "quiz-response",
          role: "assistant",
          content: [
            "Try these two questions. Check each answer when you are ready.",
            "```kova-interactive",
            JSON.stringify(block),
            "```",
          ].join("\n\n"),
        },
      ],
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const response = page.locator('[data-message-id="quiz-response"]');
    const quiz = response.locator('[data-interactive-type="quiz"]');
    const surface = response
      .locator("[data-widget-reply]")
      .or(response.locator('.prose-chat:not([data-widget-reply]) [data-interactive-type="quiz"]'));
    await expect(quiz).toBeVisible();
    for (const side of ["top", "right", "bottom", "left"])
      await expect(surface).toHaveCSS(`border-${side}-width`, "0px");
    expect(
      parseFloat(await surface.evaluate((element) => getComputedStyle(element).borderRadius)),
    ).toBeGreaterThan(0);
    const intro = response.getByText(
      "Try these two questions. Check each answer when you are ready.",
      { exact: true },
    );
    await expect(intro).toBeVisible();
    await expect(quiz.locator("legend")).toBeVisible();
    await expect(quiz.locator("fieldset label").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Read all coordinates in the same layout frame. The chat can adjust its
    // scroll anchor between separate Playwright boundingBox calls.
    const geometry = await intro.evaluate((element) => {
      const response = element.closest('[data-message-id="quiz-response"]')!;
      const card = response.querySelector('[data-interactive-type="quiz"]')!;
      const introRect = element.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const questionRect = card.querySelector("legend")!.getBoundingClientRect();
      const choiceRect = card.querySelector("fieldset label")!.getBoundingClientRect();
      return {
        introBeforeCard: introRect.bottom <= cardRect.top + 1,
        questionGap: choiceRect.top - questionRect.bottom,
      };
    });
    expect(geometry.introBeforeCard).toBeTruthy();
    expect(geometry.questionGap).toBeLessThanOrEqual(16);
    const choices = quiz.locator("fieldset label");
    const forcedColors = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
    if (!forcedColors) {
      await page.mouse.move(0, 0);
      await expect(choices.first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    const choiceBoxes = await choices.evaluateAll((elements) =>
      elements.map((element) => ({
        height: element.getBoundingClientRect().height,
        width: element.getBoundingClientRect().width,
      })),
    );
    for (const choice of choiceBoxes) {
      expect(choice.height).toBeGreaterThanOrEqual(page.viewportSize()!.width < 640 ? 44 : 36);
      expect(choice.width).toBeGreaterThan(44);
    }
    await expect(quiz.getByText("Two pairs contain four items.")).toHaveCount(0);
    await expect(quiz).toHaveAccessibleName("Practice with pairs");
    const group = quiz.getByRole("group", { name: "How many items are in two pairs?" });
    const three = group.getByRole("radio", { name: "Three", exact: true });
    await three.focus();
    await three.press("Space");
    await expect(three).toBeChecked();
    await expectSolidChoice(three);
    if (!forcedColors) {
      const selected = quiz.locator("label[data-study-choice]:has(:checked)");
      await expect(selected).toHaveCSS("outline-style", "none");
      const contrast = await selected.evaluate((row) => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        const sample = (element: Element) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = getComputedStyle(element).backgroundColor;
          ctx.fillRect(0, 0, 1, 1);
          return Array.from(ctx.getImageData(0, 0, 1, 1).data);
        };
        const [r, g, b, alpha] = sample(row);
        const [base] = sample(
          row.closest("[data-widget-reply]") ?? row.closest('[data-interactive-type="quiz"]')!,
        );
        return { alpha, spread: Math.max(r, g, b) - Math.min(r, g, b), delta: Math.abs(base - r) };
      });
      expect(contrast.alpha).toBe(255);
      expect(contrast.spread).toBeLessThanOrEqual(5);
      expect(contrast.delta).toBeGreaterThan(0);
      expect(contrast.delta).toBeLessThan(40);
    }
    await quiz.getByRole("button", { name: "Check answer", exact: true }).click();
    const incorrect = quiz.getByText("Incorrect", { exact: true });
    await expect(incorrect).toBeVisible();
    await expectSolidChoice(three);
    await expect(quiz.getByRole("status").filter({ hasText: "Incorrect" })).toContainText(
      "Two pairs contain four items.",
    );
    const red = await renderedColor(incorrect);
    expect(red[0]).toBeGreaterThan(red[1] + 40);
    expect(red[0]).toBeGreaterThan(red[2] + 30);
    await expect(quiz.getByText("Two pairs contain four items.")).toBeVisible();
    expect(await renderedColor(quiz.getByText("Two pairs contain four items."))).not.toEqual(red);
    await page.screenshot({ path: info.outputPath("quiz-incorrect.png") });
    await quiz.getByRole("button", { name: "Next question", exact: true }).click();
    await quiz.getByRole("radio", { name: "Four", exact: true }).check();
    await quiz.getByRole("button", { name: "Check answer", exact: true }).click();
    const correct = quiz.getByText("Correct", { exact: true });
    await expect(correct).toBeVisible();
    await expect(quiz.getByRole("status").filter({ hasText: "Correct" })).toContainText(
      "Adding two and two gives four.",
    );
    const green = await renderedColor(correct);
    expect(green[1]).toBeGreaterThan(green[0] + 20);
    expect(green[1]).toBeGreaterThan(green[2] + 10);
    await expect(quiz.getByText("Adding two and two gives four.")).toBeVisible();
    expect(await renderedColor(quiz.getByText("Adding two and two gives four."))).not.toEqual(
      green,
    );
    await page.screenshot({ path: info.outputPath("quiz-correct.png") });
    expect(
      await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`widget-only guidance and authored text order (${theme})`, async ({ page }, info) => {
    // Each project measures 288 layouts, including forced colors and zoom, with two frames per layout.
    test.setTimeout(240000);
    const quiz = [
      "```kova-interactive",
      JSON.stringify({
        version: 1,
        type: "quiz",
        id: "history",
        title: "American History",
        cards: [
          {
            front:
              "Which 1803 purchase from France greatly expanded the territory of the United States?",
            options: [
              "The Oregon Country",
              "The Louisiana Purchase",
              "The Gadsden Purchase",
              "The Florida Purchase",
            ].map((label, i) => ({ label, value: "opt" + i })),
            answer: "opt1",
            back: "The Louisiana Purchase nearly doubled the size of the United States.",
            hint: "Think of New Orleans.",
          },
        ],
      }),
      "```",
    ].join("\n");
    const plot = [
      "```kova-chart",
      JSON.stringify({
        type: "bar",
        title: "Survey results",
        xKey: "name",
        keys: ["value"],
        data: [
          { name: "A", value: 3 },
          { name: "B", value: 6 },
        ],
      }),
      "```",
    ].join("\n");
    await fixture(page, theme, true, true, "plus", {
      savedMessages: [
        { id: "prompt", role: "user", content: "Make a quiz and chart." },
        {
          id: "cut-quiz",
          role: "assistant",
          content:
            quiz.slice(0, quiz.indexOf("nearly doubled")) + "\n\n_Interrupted (ref: req_123-ab)_",
        },
        { id: "bare-plot", role: "assistant", content: plot },
        {
          id: "mixed-reply",
          role: "assistant",
          content: [
            "First compare the groups.",
            plot,
            "Now try the quiz.",
            quiz,
            "Review your answer.",
          ].join("\n\n"),
        },
        { id: "bare-quiz", role: "assistant", content: quiz },
      ],
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const interrupted = page.locator('[data-message-id="cut-quiz"]');
    await expect(interrupted).toContainText("The quiz didn’t finish.");
    await expect(interrupted).toContainText("req_123-ab");
    await expect(interrupted).not.toContainText("Louisiana Purchase");
    await expect(interrupted.locator("pre, code, [data-interactive-type]")).toHaveCount(0);
    const scroll = page.locator('[data-chat-transcript="true"]');
    await page.mouse.move(0, 0);
    await scroll.evaluate((el) => el.scrollTo({ top: 0, behavior: "instant" }));
    const jump = page.getByRole("button", { name: "Scroll to latest message" });
    if (await scroll.evaluate((el) => el.scrollHeight > el.clientHeight + 2)) {
      await expect(jump).toBeVisible();
      const desktop = await page.evaluate(
        () => matchMedia("(width >= 1024px) and (hover: hover) and (pointer: fine)").matches,
      );
      const dots = jump.locator(".kova-jump-dots");
      const arrow = jump.locator("svg");
      await expect(dots).toBeVisible({ visible: desktop });
      await expect(arrow).toBeVisible({ visible: !desktop });
      if (desktop) {
        await jump.hover();
        await expect(arrow).toBeVisible();
        await expect(dots).toBeHidden();
      }
      await jump.click();
      await expect(jump).toHaveCount(0);
    }
    const mixed = page.locator('[data-message-id="mixed-reply"]');
    await expect(mixed.locator("[data-widget-intro]")).toHaveCount(0);
    await expect(page.locator('[data-message-id="bare-plot"] [data-widget-intro]')).toContainText(
      "2 rows",
    );
    const sequence = [
      mixed.getByText("First compare the groups.", { exact: true }),
      mixed.locator(".kova-chart-workbench"),
      mixed.getByText("Now try the quiz.", { exact: true }),
      mixed.locator('[data-interactive-type="quiz"]'),
      mixed.getByText("Review your answer.", { exact: true }),
    ];
    for (const item of sequence) await expect(item).toBeVisible();
    const ys = await Promise.all(
      sequence.map((item) => item.evaluate((e) => e.getBoundingClientRect().top)),
    );
    expect(ys.every((y, i) => !i || y > ys[i - 1])).toBe(true);
    const response = page.locator('[data-message-id="bare-quiz"]');
    await expect(response.locator("[data-widget-intro]")).toContainText("Try this question");
    const card = response.locator('[data-interactive-type="quiz"]');
    await expect(card).toBeVisible();
    await expect(response.locator("[data-widget-reply] [data-widget-intro]")).toBeVisible();
    await expect(response.locator("[data-widget-reply] [data-interactive-type]")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await response.screenshot({ path: info.outputPath("american-history.png") });
    for (const width of [
      320, 360, 375, 390, 412, 430, 568, 667, 768, 820, 844, 1024, 1180, 1280, 1366, 1440, 1728,
      1920,
    ]) {
      await page.setViewportSize({ width, height: 920 });
      for (const forcedColors of ["none", "active"] as const)
        for (const reducedMotion of ["reduce", "no-preference"] as const) {
          await page.emulateMedia({ forcedColors, reducedMotion });
          for (const scale of [1, 1.25, 1.5, 2]) {
            const geometry = await card.evaluate(async (el, zoom) => {
              if (!(el instanceof HTMLElement)) throw new Error("Missing quiz element");
              el.style.zoom = String(zoom);
              // Read the card's resolved zoom. WebKit can report a descendant's
              // rectangle in local CSS pixels, so measure the resulting layout
              // from an unzoomed parent outside the card instead.
              const host = document.createElement("div");
              host.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;width:1px";
              const probe = document.createElement("div");
              probe.style.cssText = "height:40px;margin:0;padding:0;border:0";
              host.append(probe);
              document.body.append(host);
              try {
                const deadline = performance.now() + 2000;
                const nextFrame = () =>
                  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                const settled = () => {
                  const resolved = getComputedStyle(el).zoom;
                  const applied = parseFloat(resolved) / (resolved.endsWith("%") ? 100 : 1);
                  probe.style.zoom = resolved;
                  return applied === zoom && Math.abs(host.offsetHeight - 40 * zoom) < 0.5;
                };
                await nextFrame();
                while (!settled()) {
                  if (performance.now() > deadline) {
                    throw new Error(
                      `Quiz zoom ${zoom}: computed ${getComputedStyle(el).zoom}, layout ${host.offsetHeight}px`,
                    );
                  }
                  await nextFrame();
                }
              } finally {
                host.remove();
              }
              await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
              const title = el.querySelector("h3")!.getBoundingClientRect();
              const question = el.querySelector("legend")!.getBoundingClientRect();
              return {
                top: title.top - el.getBoundingClientRect().top,
                firstLine: Array.from(
                  el.querySelectorAll("input"),
                  (input) =>
                    input.getBoundingClientRect().top -
                    input.closest("label")!.getBoundingClientRect().top,
                ),
                centerError: Array.from(el.querySelectorAll("input"), (input) => {
                  const bubble = input.getBoundingClientRect();
                  const answer = input.nextElementSibling!;
                  const box = answer.getBoundingClientRect();
                  const text = document.createRange();
                  text.selectNodeContents(answer);
                  const lines = new Set(Array.from(text.getClientRects(), (rect) => rect.top));
                  const firstCenter = box.top + box.height / lines.size / 2;
                  return Math.abs(bubble.top + bubble.height / 2 - firstCenter);
                }),
                align: Array.from(el.querySelectorAll("input"), (input) =>
                  Math.abs(input.getBoundingClientRect().left - question.left),
                ),
                overflow: el.scrollWidth - el.clientWidth,
              };
            }, scale);
            expect(geometry.top).toBeLessThanOrEqual(21 * scale);
            expect(geometry.align).toHaveLength(4);
            expect(Math.max(...geometry.centerError)).toBeLessThanOrEqual(1);
            expect(Math.max(...geometry.firstLine)).toBeLessThanOrEqual(13 * scale);
            expect(Math.max(...geometry.align)).toBeLessThanOrEqual(1);
            expect(geometry.overflow).toBeLessThanOrEqual(1);
          }
        }
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`full conversation notice fits above the composer in ${theme}`, async ({ page }, info) => {
    await fixture(page, theme, true, true, "free", {
      savedMessages: Array.from({ length: 60 }, (_, i) => ({
        id: "limit-" + i,
        role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: "Message " + i,
      })),
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    const notice = page.locator(".spec400-conversation-limit");
    const composer = page.locator(".spec400-composer:visible");
    await expect(notice).toHaveRole("status");
    await expect(notice).toHaveText(
      "You've reached the maximum length for this conversation, but you can keep talking by starting a new chat.",
    );
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width < 500 ? 740 : 900 });
      await expect(notice).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => {
          const box = await notice.boundingBox(),
            input = await composer.boundingBox();
          return (
            !!box &&
            !!input &&
            Math.abs(box.width - input.width) < 2 &&
            box.y + box.height <= input.y + 1 &&
            box.x >= 0 &&
            box.x + box.width <= width + 1
          );
        })
        .toBe(true);
      expect(
        await notice.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath("limit-" + width + ".png"),
        animations: "disabled",
      });
    }
    await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Unsent draft");
    await expect(page.getByTestId("send-button")).toBeDisabled();
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`a saved generated image survives reload and a temporary quiz still works (${theme})`, async ({
    page,
  }) => {
    const marker = "Saved picture from an earlier conversation";
    const image =
      "![generated image](data:image/png;base64," + "AAAA".repeat(95000) + ")\n" + marker;
    await fixture(page, theme, true, true, "plus", {
      accountHistory: true,
      preserveStorageOnReload: true,
      savedMessages: [
        { id: "image-prompt", role: "user", content: "Draw a picture." },
        { id: "image-answer", role: "assistant", content: image, requestedTool: "image" },
      ],
    });
    const quiz = [
      "```kova-interactive",
      JSON.stringify({
        version: 1,
        type: "quiz",
        id: "even-numbers",
        title: "Even numbers",
        cards: [
          {
            front: "Which number is even?",
            options: [
              { value: "two", label: "Two" },
              { value: "three", label: "Three" },
            ],
            answer: "two",
            back: "Two is divisible by two.",
          },
        ],
      }),
      "```",
    ].join("\n");
    const requests: string[] = [];
    await page.route("**/api/chat", (route) => {
      requests.push(route.request().postData() ?? "");
      return route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ choices: [{ delta: { content: quiz } }] })}\n\ndata: [DONE]\n\n`,
      });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await waitForCommittedChat(page, marker);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(page.locator('[data-message-id="image-answer"]')).toContainText(marker);
    const sidebar = await revealSidebar(page);
    await sidebar.getByRole("button", { name: "New chat", exact: true }).click();
    if (await page.getByRole("dialog", { name: "Primary navigation", exact: true }).isVisible())
      await dismissMobileSidebar(page);
    await page
      .getByRole("button", { name: "Start temporary chat", exact: true })
      .filter({ visible: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "Start a temporary chat" });
    await dialog.getByRole("button", { name: "Start temporary chat", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Message KovaGPT" })
      .fill("Make a quiz about even numbers.");
    await page.getByRole("button", { name: "Send message" }).click();
    const card = page.locator('[data-interactive-type="quiz"]');
    await expect(card).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0]).temporary).toBe(true);
    expect(requests[0]).not.toContain("data:image/png");
    expect(requests[0]).not.toContain(marker);
    await card.getByRole("radio", { name: "Two", exact: true }).check();
    await card.getByRole("button", { name: "Check answer", exact: true }).click();
    await expect(card.getByText("Correct", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry chat sync" })).toHaveCount(0);
    await waitForCommittedChat(page, marker);
  });
}
