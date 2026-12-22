import { defineConfig } from "@playwright/test";
import publicDesign from "./playwright.public-design.config";

export default defineConfig({
  ...publicDesign,
  testMatch: "public-destination-review.spec.ts",
  timeout: 240_000,
  workers: 3,
});
