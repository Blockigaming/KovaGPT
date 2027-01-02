import { expect, test, type Locator } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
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
    await expect(quiz).toBeVisible();
    for (const side of ["top", "right", "bottom", "left"])
      await expect(quiz).toHaveCSS(`border-${side}-width`, "0px");
    expect(
      parseFloat(await quiz.evaluate((element) => getComputedStyle(element).borderRadius)),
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
    await quiz.getByRole("radio", { name: "Three", exact: true }).check();
    await quiz.getByRole("button", { name: "Check answer", exact: true }).click();
    const incorrect = quiz.getByText("Incorrect", { exact: true });
    await expect(incorrect).toBeVisible();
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
