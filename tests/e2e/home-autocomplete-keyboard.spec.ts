import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

test("desktop autocomplete keeps suggestions below the composer and supports keyboard selection", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024);
  await fixture(page, "dark", true, false, "plus");
  await page.goto("/");
  await waitForKovaHydration(page);

  const input = page.getByRole("textbox", { name: "Message KovaGPT", exact: true });
  const suggestions = page.getByRole("list", { name: "Prompt suggestions" });
  await input.fill("Create a practice qu");
  const row = suggestions.getByRole("button", { name: "Create a practice quiz" });
  await expect(row).toBeVisible();
  await input.press("ArrowDown");
  await expect(row).toBeFocused();
  await row.press("Escape");
  await expect(suggestions).toBeHidden();
  await expect(input).toBeFocused();

  await input.fill("Create a practice qui");
  await expect(row).toBeVisible();
  await input.press("ArrowDown");
  await row.press("Enter");
  await expect(input).toHaveValue("Create a practice quiz");
  await expect(input).toBeFocused();
  await expect(suggestions).toBeHidden();
});
