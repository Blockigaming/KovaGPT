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
