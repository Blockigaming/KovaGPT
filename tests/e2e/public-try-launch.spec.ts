import { expect, test, type Page } from "@playwright/test";
import { installAuthenticatedFixture } from "./authenticated-fixture";
import { waitForKovaHydration } from "./hydration";
import { HOSTED_MODEL_MAP } from "../../src/lib/kova-foundation-models.mjs";
import { CONSUMER_MODELS } from "../../src/lib/consumer-model-selection.mjs";

// Keep these expectations independent of the policy used to render the page.
const levels = [
  { label: "Lite", effort: "Low", reviews: 0 },
  { label: "Medium", effort: "Medium", reviews: 0 },
  { label: "High", effort: "High", reviews: 1 },
  { label: "Extra High", effort: "Extra High", reviews: 2 },
  { label: "Max", effort: "Max", reviews: 3 },
  { label: "Ultra", effort: "Max", reviews: 4 },
] as const;

async function verifyModelDirectory(page: Page) {
  const directory = page.locator('.models-public[data-reader="false"]');
  await expect(directory.locator(".models-card")).toHaveCount(8);
  await expect(directory.locator(".models-family:last-child")).toHaveAttribute(
    "aria-label",
    "Argon models",
  );
  await expect(directory.locator(".public-try-kova, textarea, .models-footnote")).toHaveCount(0);
  await expect(directory).not.toContainText(/Try Argon|Model selection and response effort/i);
}

async function verifyBenchmarkGroup(page: Page) {
  const proof = page.locator(".model-evidence");
  const metrics = proof.getByRole("group", { name: "OpenAI benchmarks" }).getByRole("button");
  await expect(metrics).toHaveCount(4);
  const projector = proof.locator(".evidence-projector");
  const metricPositions = () =>
    metrics.evaluateAll((buttons) =>
      buttons.map((b) =>
        Math.round(
          b.getBoundingClientRect().top - b.closest(".model-evidence")!.getBoundingClientRect().top,
        ),
      ),
    );
  const originalPositions = await metricPositions();
  const explanations = new Set<string>();
  for (const index of [1, 2, 3, 0]) {
    const metric = metrics.nth(index);
    await metric.click();
    await expect(metric).toHaveAttribute("aria-pressed", "true");
    await expect(projector.locator("strong")).toHaveText(
      (await metric.locator("span").textContent())!,
    );
    await expect(projector.locator(".evidence-number")).toHaveText(
      (await metric.locator("b").textContent())!,
    );
    await expect(proof.getByRole("link")).toHaveAttribute(
      "href",
      /^https:\/\/openai\.com\/index\/[a-z0-9-]+\/$/,
    );
    explanations.add(await projector.locator("p").innerText());
    await expect(proof.locator(".evidence-readings > div:visible")).toHaveCount(1);
    expect(await metricPositions()).toEqual(originalPositions);
  }
  expect(explanations.size).toBe(4);
  return metrics.locator("span").allTextContents();
}

async function verifyArticleOpening(page: Page) {
  const nav = page.getByRole("navigation", { name: "Article navigation", exact: true });
  const back = nav.getByRole("link", { name: "All models", exact: true });
  const opening = page.locator(".models-reader-head");
  await expect(back).toHaveAttribute("href", "/modes");
  await expect(back).toBeInViewport({ ratio: 1 });
  await expect(
    page.locator(".models-reader .film-toggle, .models-reader .motion-control"),
  ).toHaveCount(0);
  await expect(
    nav.getByRole("button", { name: /^(play story|pause|replay|(?:pause|resume) scene motion)$/i }),
  ).toHaveCount(0);
  await expect(opening.locator("h1")).toBeInViewport();
  await expect
    .poll(() =>
      opening
        .locator(".cinema-plate img")
        .evaluate(
          (node: HTMLImageElement) =>
            node.complete && node.naturalWidth > 0 && node.naturalHeight > 0,
        ),
    )
    .toBe(true);
  const photo = opening.locator(".cinema-plate img");
  const motion = opening.locator(".cinema-plate .title-motion");
  await expect(photo).toHaveCount(1);
  await expect(motion).toHaveCount(1);
  await expect(opening.locator(".opening-shot, .film-cut")).toHaveCount(0);
  await expect(photo).toHaveCSS("transform", "none");
  await expect(motion).toHaveCSS("transform", "none");
  expect(await photo.evaluate((image) => image.getAnimations().length)).toBe(0);
  const still = await page.evaluate(
    () => matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)").matches,
  );
  if (still) {
    await expect(motion).toBeHidden();
  } else {
    await expect(motion).toBeVisible();
    // Require frames to change while the page remains untouched.
    const pixels = () =>
      motion.evaluate((layer: HTMLCanvasElement) => {
        if (layer.width <= 1 || layer.height <= 1) return "";
        const sample = document.createElement("canvas");
        sample.width = 64;
        sample.height = 40;
        const ctx = sample.getContext("2d");
        if (!ctx) return "";
        ctx.drawImage(layer, 0, 0, 64, 40);
        return sample.toDataURL();
      });
    await expect.poll(pixels).not.toBe("");
    const first = await pixels();
    await expect
      .poll(async () => {
        const next = await pixels();
        return !!next && next !== first;
      })
      .toBe(true);
    // Allow the opening to end naturally. Its last frame must then hold.
    await expect(motion).toHaveAttribute("data-settled", "true", { timeout: 8000 });
    const held = await pixels();
    expect(held).not.toBe("");
    await page.evaluate(async () => {
      for (let i = 0; i < 12; i++) await new Promise<number>(requestAnimationFrame);
    });
    expect(await pixels()).toBe(held);
  }
  // The link overlays the picture near its left edge, without a separate toolbar row.
  const link = (await back.boundingBox())!;
  const cover = (await opening.boundingBox())!;
  expect(link.x).toBeGreaterThanOrEqual(cover.x);
  expect(link.x - cover.x).toBeLessThan(Math.max(15, cover.width * 0.03));
  expect(link.y).toBeGreaterThanOrEqual(cover.y - 1);
  expect(link.y + link.height).toBeLessThanOrEqual(cover.y + cover.height);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  // Time-based artwork may advance without moving the reader down the page.
  const drift = await page.evaluate(async () => {
    const start = window.scrollY;
    for (let i = 0; i < 5; i++) await new Promise<number>(requestAnimationFrame);
    return Math.abs(window.scrollY - start);
  });
  expect(drift).toBeLessThanOrEqual(1);
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  // Isolate the eight long interactions so a failure keeps the other articles testable.
  for (const model of CONSUMER_MODELS) {
    test(`public model directory and all configurations remain interactive for ${model.label} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/modes");
      await waitForKovaHydration(page);
      await verifyModelDirectory(page);
      await page.locator(`.models-card [data-model-article="${model.id}"]`).click();
      await expect(page.locator(".models-reader")).toHaveAttribute("data-active-model", model.id);
      await expect(page.locator(".model-source")).toContainText("Powered by OpenAI");
      await expect(page.locator(".model-source code")).toHaveText(HOSTED_MODEL_MAP[model.id]);
      const action = page.locator(".models-jump");
      const tryLabel = "Explore settings";
      await expect(
        page.locator(".models-reader .public-try-kova, .models-reader textarea"),
      ).toHaveCount(0);
      await expect(page.getByText("How we tested", { exact: true })).toHaveCount(
        model.id.startsWith("kova-xenon-") ? 0 : 1,
      );
      await verifyArticleOpening(page);
      await expect(page.locator(".film-cut")).toHaveCount(2);
      await expect(action).toHaveAccessibleName(tryLabel);
      await expect(action).toHaveText(tryLabel);
      await expect(action.locator("svg, img")).toHaveCount(0);
      await expect(page.locator("[data-film-chapter]")).toHaveCount(6);
      await expect(page.locator(".film-beat")).toHaveCount(3);
      await expect(page.locator(".film-visual")).toBeVisible();
      await expect(page.locator(".cinema-plate img")).toHaveCount(3);
      const experiment = page.getByRole("group", { name: "Interactive example" });
      const outcome = experiment.locator("output");
      const initial = await outcome.textContent();
      const adjust = experiment.locator('input[type="range"]');
      if (await adjust.count()) {
        await adjust.press("ArrowRight");
      } else {
        await experiment.getByRole("button").last().click();
      }
      await expect(outcome).not.toHaveText(initial!);

      await expect(page.locator(".film-final .film-signature")).toBeVisible();
      const legend = page.getByRole("group", { name: "Chart series" });
      const rows = await page.locator(".story-row").count();
      expect(rows).toBeGreaterThan(1);
      await legend.getByRole("button").nth(1).click();
      await expect(page.locator(".story-bar")).toHaveCount(rows);
      await legend.getByRole("button", { name: "Both" }).click();
      await expect(page.locator(".story-bar")).toHaveCount(rows * 2);
      const chartRows = page.locator(".cc-plot button.story-row");
      const insight = page.locator('.cc-insight[aria-live="polite"]');
      await expect(chartRows).toHaveCount(rows);
      await chartRows.first().click();
      for (let i = 0; i < rows; i++) {
        if (i > 0) await chartRows.nth(i - 1).press("ArrowDown");
        const row = chartRows.nth(i);
        if (i > 0) {
          await expect(row).toBeFocused();
          // Scrolling can place the previous row under a stationary pointer.
          const previous = chartRows.nth(i - 1);
          await previous.dispatchEvent("pointerover", { pointerType: "mouse" });
          await previous.dispatchEvent("pointermove", {
            pointerType: "mouse",
            movementX: 0,
            movementY: 0,
          });
        }
        await expect(row).toHaveAttribute("aria-pressed", "true");
        const rowLabel = await row.locator("strong").textContent();
        await expect(insight.locator("strong")).toHaveText(rowLabel!);
        await expect(insight).toContainText(/\d/);
      }

      await verifyBenchmarkGroup(page);
      const config = page.locator(".kova-config");
      const stops = config.locator("button.config-stop");
      const disclosure = config.locator(".config-detail");
      const settings = disclosure.locator("tbody tr");
      await expect(stops).toHaveText(levels.map(({ label }) => label));
      await disclosure.locator("summary").click();
      await expect(disclosure.locator(".config-model")).toBeVisible();
      await expect(disclosure.locator(".config-model")).toHaveText(HOSTED_MODEL_MAP[model.id]);
      await expect(settings.locator("th button")).toHaveText(levels.map(({ label }) => label));
      await expect(settings.locator("td:first-of-type")).toHaveText(
        levels.map(({ effort }) => effort),
      );
      await expect(settings.locator("td:nth-of-type(2)")).toHaveText(
        levels.map(({ reviews }) => String(reviews)),
      );
      await settings.last().getByRole("button").click();
      await expect(stops.last()).toHaveAttribute("aria-pressed", "true");
      await disclosure.locator("summary").click();
      await expect(disclosure.locator("table")).toBeHidden();

      await expect(page.locator(".story-plans>div")).toHaveCount(3);
      const planToggle = page.locator(".access-toggle");
      if (width === 390) {
        await expect(planToggle).toHaveAttribute("aria-expanded", "false");
        await planToggle.click();
        await expect(planToggle).toHaveAttribute("aria-expanded", "true");
      }
      await expect(page.locator(".story-plans")).toBeVisible();
      if (width === 390) {
        await planToggle.click();
        await expect(page.locator(".story-plans")).toBeHidden();
      }
      const slider = page.getByRole("slider", { name: "Response effort" });
      await expect(slider).toBeVisible();
      const example = page.locator(".models-example p");
      const prompts: string[] = [];
      for (const [i, { label, effort, reviews }] of levels.entries()) {
        await stops.nth(i).click();
        await expect(slider).toHaveAttribute("aria-valuetext", label);
        await expect(config.locator(".config-reason, .config-reviews")).toHaveText([
          effort,
          String(reviews),
        ]);
        await expect(config.locator(".config-nodes button")).toHaveCount(reviews);
        await expect(page.locator(".models-selection strong")).toHaveText(label);
        await expect(config.locator(".config-reason")).toHaveAttribute(
          "data-api-effort",
          effort === "Extra High" ? "xhigh" : effort.toLowerCase(),
        );
        prompts.push(await example.innerText());
      }
      expect(new Set(prompts).size).toBe(levels.length);
      const run = config.locator(".measured-run");
      const bars = run.locator(".run-bars button");
      await expect(bars).toHaveCount(6);
      await expect(bars.last()).toHaveAttribute("aria-pressed", "true");
      await expect(run.locator(".run-result")).toContainText(
        /Ultra · [0-9]+ output tokens · 5 calls/,
      );
      const values = run.locator(".run-bars button>span:last-child");
      const outputTokens = await values.allTextContents();
      await run.getByRole("button", { name: "Input", exact: true }).click();
      await bars.first().click();
      await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
      await expect(run.locator(".run-result")).toContainText(/Lite · [0-9]+ input tokens · 1 call/);
      const inputTokens = await values.allTextContents();
      await run.getByRole("button", { name: "Total", exact: true }).click();
      await expect(values).toHaveText(
        inputTokens.map((n, i) => String(Number(n) + Number(outputTokens[i]))),
      );
      await expect(bars.locator(".run-input")).toHaveCount(6);
      await run.getByRole("button", { name: "Output", exact: true }).click();
      await expect(values).toHaveText(outputTokens);
      await bars.last().click();
      await expect(stops.last()).toHaveAttribute("aria-pressed", "true");
      const steps = config.locator(".config-nodes button");
      const explanation = config.locator(".config-explain p");
      const firstCheck = await explanation.innerText();
      await steps.last().click();
      await expect(steps.last()).toHaveAttribute("aria-pressed", "true");
      await expect(explanation).not.toHaveText(firstCheck);

      for (const [i, { label }] of levels.entries()) {
        await page
          .locator(".models-effort-labels")
          .getByRole("button", { name: label, exact: true })
          .click();
        await expect(slider).toHaveAttribute("aria-valuetext", label);
        await expect(stops.nth(i)).toHaveAttribute("aria-pressed", "true");
        await expect(example).toHaveText(prompts[i]);
        await expect(page.locator(".models-config-content")).toHaveAttribute(
          "data-configuration",
          label,
        );
        await expect(page.locator(".models-selection strong")).toHaveText(label);
      }
      await slider.focus();
      await slider.press("Home");
      await expect(slider).toHaveAttribute("aria-valuetext", "Lite");
      await expect(stops.first()).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("link", { name: "All models" }).click();
      await verifyModelDirectory(page);
    });

    // Give direct links to each article an independent interaction test. A failed data view
    // should not hide coverage of configuration, plan access or the article directory.
    test(`OpenAI results, effort charts and API specs for ${model.label} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/modes#" + model.id);
      await waitForKovaHydration(page);
      await expect(page.locator(".models-reader")).toHaveAttribute("data-active-model", model.id);
      const comparison = page.locator(".openai-comparison");
      await expect(comparison).toHaveAttribute("data-foundation", HOSTED_MODEL_MAP[model.id]);
      const series = comparison
        .getByRole("group", { name: "Compare OpenAI results" })
        .getByRole("button");
      const prices = comparison.locator("tbody td");
      const astra = model.id === "kova-xenon-6.2";
      await expect(series).toHaveText(
        astra ? ["Terminal tasks", "Research"] : ["Score", "Cost per task"],
      );
      const original = await prices.allTextContents();
      expect(original.length).toBeGreaterThanOrEqual(6);
      if (astra)
        expect(original).toEqual([
          "49.7%",
          "$0.68",
          "62.4%",
          "$1.31",
          "65.5%",
          "$2.10",
          "64.8%",
          "$2.72",
          "67.3%",
          "$4.40",
        ]);
      else expect(original.every((x) => x.endsWith("%"))).toBe(true);
      await series
        .last()
        .evaluate((el) => el.scrollIntoView({ behavior: "instant", block: "center" }));
      await series.last().click();
      await expect(series.last()).toHaveAttribute("aria-pressed", "true");
      if (astra) await expect(prices).toHaveText(["67.3%", "78.5%", "60.8%", "76.5%"]);
      else await expect(prices).toHaveText(original.map(() => /^\$\d+\.\d{2,5}$/));
      await expect(comparison.getByRole("link")).toHaveAttribute(
        "href",
        /^https:\/\/openai\.com\/index\/[a-z0-9-]+\/$/,
      );
      await series.first().click();
      await expect(prices).toHaveText(original);
      const proof = page.locator(".model-evidence");
      await expect(proof).toHaveAttribute("data-foundation", HOSTED_MODEL_MAP[model.id]);
      const projector = proof.locator(".evidence-projector");
      const dataViews = proof.getByRole("group", { name: "OpenAI data views" });
      await expect(dataViews.getByRole("button")).toHaveText([
        "Highlights",
        "More tests",
        "By effort",
        "API specs",
      ]);
      const selectData = async (name: string) => {
        const tab = dataViews.getByRole("button", { name, exact: true });
        await tab.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await tab.click();
        await expect(tab).toHaveAttribute("aria-pressed", "true");
      };
      await expect(dataViews.getByRole("button", { name: "Highlights" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      const highlights = await proof.locator(".evidence-stat span").allTextContents();
      await selectData("More tests");
      const more = await verifyBenchmarkGroup(page);
      expect(new Set([...highlights, ...more]).size).toBe(8);
      await selectData("By effort");
      const columns = proof.locator(".effort-columns button");
      const curves = proof.locator(".curve-choice button");
      await expect(columns).toHaveCount(5);
      await expect(columns.locator("span")).toHaveText([
        "Low",
        "Medium",
        "High",
        "Extra High",
        "Max",
      ]);
      if (model.id === "kova-xenon-6.2") {
        await expect(curves).toHaveCount(0);
        await expect(columns.locator("b")).toHaveText([
          "49.7%",
          "62.4%",
          "65.5%",
          "64.8%",
          "67.3%",
        ]);
      } else {
        await expect(curves).toHaveCount(2);
        const first = await columns.locator("b").allTextContents();
        await curves.last().click();
        await expect(curves.last()).toHaveAttribute("aria-pressed", "true");
        await expect(columns.locator("b")).not.toHaveText(first);
      }
      for (const index of [0, 1, 2, 3, 4]) {
        const column = columns.nth(index);
        await column.click();
        await expect(column).toHaveAttribute("aria-pressed", "true");
        await expect(projector.locator(".evidence-number")).toHaveText(
          (await column.locator("b").textContent())!,
        );
        await expect(projector.locator("strong")).toContainText(levels[index].effort);
      }
      await expect(proof.getByRole("link")).toHaveAttribute(
        "href",
        /^https:\/\/openai\.com\/index\/[a-z0-9-]+\/$/,
      );
      await selectData("API specs");
      await expect(projector.locator(".evidence-number")).toHaveText("1.05M");
      await expect(proof.locator(".model-specs dd").first()).toHaveText("128,000 tokens");
      await expect(proof.locator(".evidence-rates dd")).toHaveText(
        Array.from({ length: 3 }, () => /^\$\d+\.\d{2}$/),
      );
      await expect(proof.getByRole("link")).toHaveAttribute(
        "href",
        "https://developers.openai.com/api/docs/models/" + HOSTED_MODEL_MAP[model.id],
      );
      const rates = proof.locator(".prompt-rates");
      await rates.locator("summary").click();
      const dollars = await proof.locator(".evidence-rates dd").allTextContents();
      await expect(rates.locator("td")).toHaveText([
        "$" + (Number(dollars[0].slice(1)) * 2).toFixed(2),
        "$" + (Number(dollars[2].slice(1)) * 1.5).toFixed(2),
      ]);
      await rates.locator("summary").click();
      await expect(rates.locator("table")).toBeHidden();
      await selectData("Highlights");
      await expect(proof.locator(".evidence-stat span")).toHaveText(highlights);
    });
  }
}

for (const scenario of [
  { path: "/modes#kova-xenon-6.2", model: "kova-xenon-6.2", mode: "ultra", search: false },
  { path: "/modes#kova-xenon-6.1", model: "kova-xenon-6.1", mode: "ultra", search: false },
  { path: "/modes", model: "kova-argon-4.6", mode: "instant", search: false },
  { path: "/features/reasoning", model: "kova-argon-4.6", mode: "instant", search: false },
  { path: "/features/search", model: "kova-argon-4.6", mode: "instant", search: true },
]) {
  test(`model selection reaches the real chat request boundary: ${scenario.path}`, async ({
    page,
  }) => {
    await installAuthenticatedFixture(page, { tier: "pro", preserveStorageOnReload: true });
    const requests: Array<Record<string, unknown>> = [];
    await page.route("**/api/chat", async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"choices":[{"delta":{"content":"Public launch fixture response"}}]}\n\ndata: [DONE]\n\n',
      });
    });
    await page.route("**/api/title", (route) =>
      route.fulfill({ json: { title: "Public launch" } }),
    );
    await page.goto(scenario.path);
    await waitForKovaHydration(page);
    const directory = scenario.path === "/modes";
    const fromModels = directory || scenario.path.startsWith("/modes#");
    if (directory) {
      await verifyModelDirectory(page);
    } else if (fromModels) {
      await expect(page.locator(".models-reader .public-try-composer")).toHaveCount(0);
      await page
        .locator(".models-effort-labels")
        .getByRole("button", { name: "Ultra", exact: true })
        .click();
      await expect(page.locator(".models-selection strong")).toHaveText("Ultra");
    }
    if (fromModels) {
      expect(requests).toHaveLength(0);
      // The directory and articles are read-only. Send through the actual chat picker.
      if (directory) await page.locator('.models-crumb a[href="/"]').click();
      else await page.goto("/");
      await waitForKovaHydration(page);
      await page.getByTestId("model-selector-trigger").click();
      const picker = page.getByRole("dialog", { name: "Select model", exact: true });
      await picker.getByRole("button", { name: "Select model", exact: true }).click();
      await picker.getByTestId("consumer-model-" + scenario.model).click();
      const slider = picker.getByRole("slider", { name: "Response effort" });
      await slider.press(directory ? "Home" : "End");
      await expect(slider).toHaveAttribute("aria-valuetext", directory ? "Lite" : "Ultra");
      await slider.press("Escape");
    } else if (scenario.path === "/features/reasoning") {
      // Keep the ordinary non-search public composer handoff covered on Thinking.
      await page
        .getByRole("group", { name: "Response effort" })
        .getByRole("button", { name: "Lite", exact: true })
        .click();
      await expect(page.locator("[data-try-selection]")).toHaveAttribute(
        "aria-label",
        "Argon 4.6 Lite",
      );
      expect(requests).toHaveLength(0);
    }
    const prompt = "A public composer launch test & a question?";
    const box = fromModels
      ? page.getByRole("textbox", { name: "Message KovaGPT", exact: true })
      : page.locator(".public-try-composer textarea");
    await box.fill(prompt);
    const send = page.getByRole("button", {
      name: fromModels ? "Send message" : "Send prompt to KovaGPT",
      exact: true,
    });
    await expect(send).toBeEnabled();
    await send.click();
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBe(1);
    expect(requests[0].hostedModel).toBe(scenario.model);
    expect(requests[0].mode).toBe(scenario.mode);
    expect(JSON.stringify(requests[0])).toContain(prompt);
    if (scenario.search) expect(requests[0].clientTool).toBe("web_search");
    await expect(page.getByText("Public launch fixture response", { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).not.toContain(encodeURIComponent(prompt));
    expect(requests).toHaveLength(1);
  });
}

test("featured Xenon article opens from the archive and jumps to configuration", async ({
  page,
}) => {
  await page.goto("/changelog");
  await waitForKovaHydration(page);
  await page.getByRole("link", { name: /Introducing Xenon 6.2/ }).click();
  await expect(page.locator(".models-reader")).toHaveAttribute(
    "data-active-model",
    "kova-xenon-6.2",
  );
  await page.getByRole("button", { name: "Trace a single packet", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Trace a single packet" })).toBeVisible();
  await page.getByRole("button", { name: "Explore settings", exact: true }).click();
  await expect(page.locator("#model-config")).toBeFocused();
});

for (const [width, height] of [
  [1440, 900],
  [768, 1024],
  [390, 844],
]) {
  for (const colorScheme of ["dark", "light"] as const) {
    test(`model opening, manual scenes and ending at ${width}px in ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto("/modes#kova-xenon-6.2");
      await waitForKovaHydration(page);
      await verifyArticleOpening(page);
      const scenes = page.getByRole("group", { name: "Story scenes" }).getByRole("button");
      await expect(scenes).toHaveCount(3);
      for (const index of [1, 2, 0]) {
        await scenes.nth(index).click();
        await expect(scenes.nth(index)).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator(".film-beat").nth(index)).toHaveAttribute("data-focus", "true");
        await expect(page.locator(".film-stage")).toBeInViewport();
        await expect(page.locator(".film-beat").nth(index)).toBeVisible();
        if (width === 390) await expect(page.locator(".film-beat:visible")).toHaveCount(1);
      }
      if (width === 1440) {
        const nav = page.getByRole("navigation", { name: "Article navigation", exact: true });
        const data = nav.getByRole("button", { name: "Data", exact: true });
        await data.click();
        await expect(page.locator(".film-evidence")).toBeInViewport();
        await expect(data).toHaveAttribute("aria-current", "step");
      }
      await page.getByRole("button", { name: "What Kova adds", exact: true }).click();
      await expect(page.locator("#kova-setup")).toBeFocused();
      await page.locator(".models-jump").click();
      await page
        .locator(".models-effort-labels")
        .getByRole("button", { name: "Ultra", exact: true })
        .click();
      await expect(
        page.locator(".models-config-header .film-signature>g[data-active=true]"),
      ).toHaveCount(6);
      await page.locator(".film-final button").click();
      await expect(page.locator(".models-reader-head")).toBeInViewport();
    });
  }
}
