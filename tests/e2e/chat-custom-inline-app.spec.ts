import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

test("custom JavaScript replies wait for user launch and update from native controls", async ({
  page,
}) => {
  const source = `globalThis.kovaApp = (state, action) => {
    const count = (state ?? 0) + Number(action.type === "button");
    return { state: count, text: "Count is " + count,
      controls: [{ id: "increment", type: "button", label: "Increment" }] };
  };`;
  await fixture(page, "dark", true, true, "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      {
        id: "custom-inline-app",
        role: "assistant",
        content: ["```kova-app", source, "```"].join("\n"),
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const app = page.getByRole("region", { name: "Interactive JavaScript app" });
  const launch = app.getByRole("button", { name: "Run JavaScript app" });
  await expect(launch).toBeVisible();
  await expect(app.locator("iframe")).toHaveCount(0);

  await launch.click();
  await expect(app.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await expect(app.getByText("Count is 0")).toBeVisible();
  await app.getByRole("button", { name: "Increment" }).click();
  await expect(app.getByText("Count is 1")).toBeVisible();
  await app.getByRole("button", { name: "Stop app" }).click();
  await expect(launch).toBeVisible();
  await expect(app.locator("iframe")).toHaveCount(0);
});

test("custom apps accept range and text controls, stop on failure, and restart without changing the chat draft", async ({
  page,
}) => {
  const source = `globalThis.kovaApp = (state, action) => {
    const next = state ?? { amount: 2, label: "Initial" };
    if (action.type === "range") next.amount = action.value;
    if (action.type === "text") next.label = action.value;
    if (action.id === "fail") throw new Error("fixture failure");
    return { state: next, text: next.label + ": " + next.amount,
      controls: [
        { id: "amount", type: "range", label: "Amount", min: 0, max: 10, step: 1, value: next.amount },
        { id: "label", type: "text", label: "Result label", value: next.label },
        { id: "fail", type: "button", label: "Trigger failure" }
      ] };
  };`;
  await fixture(page, "dark", true, true, "free", {
    preserveStorageOnReload: true,
    savedMessages: [
      {
        id: "custom-inline-controls",
        role: "assistant",
        content: ["```kova-app", source, "```"].join("\n"),
      },
    ],
  });
  await page.goto("/");
  await waitForKovaHydration(page);
  const draft = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  await draft.fill("Keep this separate chat draft.");
  const app = page.getByRole("region", { name: "Interactive JavaScript app" });
  await app.getByRole("button", { name: "Run JavaScript app" }).click();
  await expect(app.getByText("Initial: 2", { exact: true })).toBeVisible();
  await app.getByRole("slider", { name: "Amount" }).focus();
  await page.keyboard.press("End");
  await expect(app.getByText("Initial: 10", { exact: true })).toBeVisible();
  await app.getByRole("textbox", { name: "Result label" }).fill("<img> is plain text");
  await app.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(app.getByText("<img> is plain text: 10", { exact: true })).toBeVisible();
  await expect(app.locator("img")).toHaveCount(0);
  await app.getByRole("button", { name: "Trigger failure" }).click();
  await expect(app.getByRole("alert")).toHaveText(
    "The app stopped before returning a valid result.",
  );
  await expect(app.locator("iframe")).toHaveCount(0);
  await expect(draft).toHaveValue("Keep this separate chat draft.");
  await app.getByRole("button", { name: "Restart app" }).click();
  await expect(app.getByText("Initial: 2", { exact: true })).toBeVisible();
  await expect(app.getByRole("textbox", { name: "Result label" })).toHaveValue("Initial");
  await expect(app.getByRole("slider", { name: "Amount" })).toHaveValue("2");
  await expect(app.getByRole("alert")).toHaveCount(0);
  await app.getByRole("button", { name: "Stop app" }).click();
  await expect(app.locator("iframe")).toHaveCount(0);
  await expect(draft).toHaveValue("Keep this separate chat draft.");
});
