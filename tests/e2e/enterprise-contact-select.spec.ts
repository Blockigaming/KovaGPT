import { expect, test } from "@playwright/test";
import { build } from "esbuild";

let bundle = "";
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{EnterpriseContactDialog}from'./src/components/EnterpriseContactDialog';function Harness(){const[open,setOpen]=useState(true);return <EnterpriseContactDialog open={open} onOpenChange={setOpen}/>};createRoot(document.getElementById('root')).render(<Harness/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
  });
  bundle = result.outputFiles[0].text;
});

test("Enterprise team-size popup preserves required empty state, clearing and focus", async ({
  page,
}) => {
  const submissions: object[] = [];
  await page.route("**/*", (route) => {
    if (route.request().url() === "https://enterprise-select-fixture.invalid/")
      return route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
    if (new URL(route.request().url()).pathname === "/api/public/enterprise-request") {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({
        status: 201,
        json: { requestId: "e32aaece-a73c-4956-90f5-f9f4fa9b9a81" },
      });
    }
    return route.abort("blockedbyclient");
  });
  await page.goto("https://enterprise-select-fixture.invalid/");
  await page.addScriptTag({ content: bundle });
  const dialog = page.getByRole("dialog", { name: "Build your Kova Enterprise workspace" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Your name", { exact: true }).fill("Review User");
  await dialog.getByLabel("Work email", { exact: true }).fill("review@example.invalid");
  await dialog.getByLabel("Company name", { exact: true }).fill("Review workspace");
  await dialog.getByLabel("Intended use cases", { exact: true }).fill("Interface review");
  await dialog.getByLabel("Company website", { exact: true }).fill("example.com");
  await dialog.getByLabel("Requested seats", { exact: true }).fill("80");
  await dialog.getByLabel("Preferred billing", { exact: true }).selectOption("annual");
  const form = dialog.locator("form");
  const teamSize = dialog.getByRole("combobox", { name: "Organization size", exact: true });
  await expect(teamSize).toContainText("Select a range");
  expect(await form.evaluate((element: HTMLFormElement) => element.checkValidity())).toBe(false);
  await teamSize.click();
  await expect(page.getByRole("option", { name: "50–249", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(teamSize).toBeFocused();
  await teamSize.click();
  await page.getByRole("option", { name: "50–249", exact: true }).click();
  await expect(teamSize).toContainText("50–249");
  await expect
    .poll(() => form.evaluate((element: HTMLFormElement) => element.checkValidity()))
    .toBe(true);
  await teamSize.click();
  await page.getByRole("option", { name: "Select a range", exact: true }).click();
  await expect(teamSize).toContainText("Select a range");
  await expect
    .poll(() => form.evaluate((element: HTMLFormElement) => element.checkValidity()))
    .toBe(false);
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await teamSize.click();
  await page.getByRole("option", { name: "50–249", exact: true }).click();
  await dialog.getByRole("button", { name: "Submit request", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("e32aaece-a73c-4956-90f5-f9f4fa9b9a81");
  expect(submissions).toEqual([
    expect.objectContaining({
      billingPreference: "annual",
      requestedSeats: 80,
      website: "https://example.com",
    }),
  ]);
  await expect(dialog.getByRole("form")).toHaveCount(0);
});
