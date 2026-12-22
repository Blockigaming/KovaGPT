import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Keep the non-deployable fixture self-contained without copying the public
// directory or reading configuration, credentials, or provider data.
const reviewAssets = {
  "/images/about/vision.webp": "image/webp",
  "/images/about/future.webp": "image/webp",
  "/images/about/structure.webp": "image/webp",
  "/images/overview/editorial-watercolors.avif": "image/avif",
  "/kova-logo.png": "image/png",
  "/fonts/dm-sans-variable.woff2": "font/woff2",
} as const;

const inlineReviewAssets = {
  name: "kova-inline-review-assets",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    const sourceRoot = fileURLToPath(new URL("../../src/", import.meta.url));
    if (!id.startsWith(sourceRoot)) return;
    let result = code;
    for (const [path, mime] of Object.entries(reviewAssets)) {
      const literal = JSON.stringify(path);
      if (!result.includes(literal)) continue;
      const bytes = readFileSync(new URL(`../../public${path}`, import.meta.url));
      result = result.replaceAll(
        literal,
        JSON.stringify(`data:${mime};base64,${bytes.toString("base64")}`),
      );
    }
    return result === code ? undefined : { code: result, map: null };
  },
};

export default defineConfig({
  root: fileURLToPath(new URL("./fixture", import.meta.url)),
  // Never load application secrets into this isolated, non-deployable fixture.
  envDir: false,
  publicDir: false,
  plugins: [inlineReviewAssets, react(), tailwindcss()],
  resolve: {
    alias: [
      {
        find: "@/components/auth/ClerkSafe",
        replacement: fileURLToPath(new URL("./fixture/auth.ts", import.meta.url)),
      },
      { find: "@", replacement: fileURLToPath(new URL("../../src", import.meta.url)) },
    ],
  },
  build: {
    outDir: fileURLToPath(new URL("../../test-results/ui-foundations/site", import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./fixture/index.html", import.meta.url)),
        palette: fileURLToPath(new URL("./fixture/palette.html", import.meta.url)),
      },
    },
  },
});
