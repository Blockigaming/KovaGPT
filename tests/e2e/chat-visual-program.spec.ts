import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

test("inline visual programs handle taps, keyboard shortcuts, and conditional controls", async ({
  page,
}) => {
  const program = {
    version: 1,
    type: "program",
    id: "marker-game",
    title: "Marker game",
    width: 400,
    height: 200,
    variables: [
      { id: "x", value: 0 },
      { id: "y", value: 0 },
      { id: "started", value: 0 },
    ],
    inputs: [],
    actions: [
      {
        label: "Move right",
        key: "ArrowRight",
        when: ["started"],
        updates: { x: ["x", 10, "+"] },
      },
    ],
    pointer: {
      label: "Place marker",
      updates: { x: ["$pointerX", "round"], y: ["$pointerY", "round"], started: [1] },
    },
    marks: [{ kind: "circle", label: "Marker", x: ["x"], y: ["y"], r: [5], when: ["started"] }],
    results: [{ label: "Score", tokens: ["x", "y", "+"] }],
  };
  await fixture(page, "dark", true, true, "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      {
        id: "visual-program",
        role: "assistant",
        content: ["```kova-interactive", JSON.stringify(program), "```"].join("\n"),
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const app = page.getByRole("region", { name: "Marker game" });
  const board = app.getByRole("group", { name: "Place marker" });
  const marker = board.locator("circle");
  const move = app.getByRole("button", { name: /Move right/ });
  await expect(move).toBeDisabled();
  await expect(marker).toHaveCount(0);
  const drawing = board.getByRole("img");
  // Playwright's default point centers the visible portion, which can be clipped in landscape.
  await drawing.evaluate((svg) =>
    svg.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }),
  );
  const position = await drawing.evaluate((svg) => {
    const { width, height } = svg.getBoundingClientRect();
    return { x: width / 2, y: height / 2 };
  });
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await drawing.tap({ position });
  else await drawing.click({ position });
  await expect(marker).toBeVisible();
  const x = Number(await marker.getAttribute("cx"));
  const y = Number(await marker.getAttribute("cy"));
  expect(Math.abs(x - 200)).toBeLessThanOrEqual(2);
  expect(Math.abs(y - 100)).toBeLessThanOrEqual(2);
  await expect(app.getByText(String(x + y), { exact: true })).toBeVisible();
  await board.press("ArrowRight");
  await expect(marker).toHaveAttribute("cx", String(x + 10));
  await move.click();
  await expect(marker).toHaveAttribute("cx", String(x + 20));
  await app.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(move).toBeDisabled();
  await expect(marker).toHaveCount(0);
});
