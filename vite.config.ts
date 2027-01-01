import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { nitro } from "nitro/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

// Mermaid ships as its prebuilt file (bundling it exhausts build memory). It is served
// at a fixed versioned path and loaded only when a reply contains a diagram.
const MERMAID_ASSET = "assets/vendor/mermaid-12.3.0.min.js";
function mermaidAsset() {
  const file = createRequire(import.meta.url).resolve("mermaid/dist/mermaid.min.js");
  return {
    name: "kova-mermaid-asset",
    configureServer(server: {
      middlewares: {
        use: (
          fn: (
            req: { url?: string },
            res: { setHeader: (k: string, v: string) => void; end: (b: Buffer) => void },
            next: () => void,
          ) => void,
        ) => void;
      };
    }) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== `/${MERMAID_ASSET}`) return next();
        res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        res.end(readFileSync(file));
      });
    },
    generateBundle(this: {
      environment?: { name: string };
      emitFile: (asset: { type: "asset"; fileName: string; source: Buffer }) => void;
    }) {
      if (this.environment && this.environment.name !== "client") return;
      this.emitFile({ type: "asset", fileName: MERMAID_ASSET, source: readFileSync(file) });
    },
  };
}

const useNodeBrowserPreview = process.env.KOVA_BROWSER_PREVIEW === "node";
const buildSha = process.env.KOVA_BUILD_SHA || process.env.GITHUB_SHA || "unknown";
const buildTime = process.env.KOVA_BUILD_TIME || new Date().toISOString();
const appVersion = process.env.npm_package_version || "0.0.0";
const configDir = path.dirname(fileURLToPath(import.meta.url));

// Nitro's preview static handler sends MP3s as application/octet-stream.
// Serve the built recordings with the same media type as the deployed server.
function voicePreviewAudio(): Plugin {
  const recording =
    /^\/(?:voice-acks|voice-openings\/eleven_v4(?:_turbo)?)\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}\.mp3$/u;
  return {
    name: "kova-voice-preview-audio",
    enforce: "pre",
    configurePreviewServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const file = req.url?.split("?")[0];
        if ((req.method !== "GET" && req.method !== "HEAD") || !file || !recording.test(file))
          return next();
        try {
          const bytes = await readFile(path.join(configDir, "dist/client", file));
          res.setHeader("Content-Type", "audio/mpeg");
          res.setHeader("Content-Length", bytes.length);
          res.end(req.method === "HEAD" ? undefined : bytes);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return next();
          next(error);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), "");
  Object.assign(process.env, serverEnv);

  return {
    define: {
      "import.meta.env.VITE_KOVA_BUILD_SHA": JSON.stringify(buildSha),
      "import.meta.env.VITE_KOVA_BUILD_TIME": JSON.stringify(buildTime),
      "import.meta.env.VITE_KOVA_APP_VERSION": JSON.stringify(appVersion),
    },
    plugins: [
      useNodeBrowserPreview && voicePreviewAudio(),
      mermaidAsset(),
      tailwindcss(),
      tsconfigPaths({ projects: ["./tsconfig.json"] }),
      // TanStack resolves this entry relative to the default src directory.
      // Using "src/server.ts" would incorrectly resolve to "src/src/server.ts".
      tanstackStart({ server: { entry: "server" } }),
      // Production deploys the generated Nitro Cloudflare module. Browser CI
      // uses Nitro's in-process Node preview to avoid Wrangler's dev-only proxy.
      nitro({
        // Keep build intermediates local even when isolated worktrees share dependencies.
        buildDir: path.resolve(configDir, ".nitro"),
        preset: useNodeBrowserPreview ? "node-server" : "cloudflare-module",
        // Only the build's public, fingerprinted assets (and versioned Mermaid
        // bundle) are reusable across visits. No application or API response
        // is eligible for Nitro's shared response cache.
        routeRules: {
          "/assets/**": { headers: { "cache-control": "public, max-age=31536000, immutable" } },
          "/kova-sw.js": { headers: { "cache-control": "no-cache" } },
        },
        output: {
          dir: "dist",
          serverDir: "dist/server",
          publicDir: "dist/client",
        },
        ...(useNodeBrowserPreview
          ? {
              // Keep Apple's Node verification library intact and trace it into
              // the standalone server. Re-bundling its crypto dependency graph
              // exhausts build memory without changing verification behavior.
              traceDeps: ["@apple/app-store-server-library"],
            }
          : { cloudflare: { nodeCompat: true, deployConfig: true } }),
      }),
      react(),
    ],
    ssr: {
      noExternal: ["h3-v2", "rou3"],
    },
    resolve: {
      alias: [
        {
          find: /^lucide-react$/,
          replacement: path.resolve(configDir, "src/components/ui/product-icons.tsx"),
        },
        {
          find: "entities/lib/decode.js",
          replacement: path.resolve(configDir, "node_modules/entities/lib/decode.js"),
        },
        {
          find: "entities/lib/encode.js",
          replacement: path.resolve(configDir, "node_modules/entities/lib/encode.js"),
        },
        // Modern parser dependencies resolve their own entities export map.
        { find: /^entities$/, replacement: path.resolve(configDir, "node_modules/entities") },
      ],
    },
    worker: { format: "es" },
    build: {
      manifest: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            // The pinned SDK adapter replaces lucide-react at its exact entry alias.
            // Keep its glyphs in the existing icon vendor cache chunk as well.
            const normalizedId = id.replaceAll("\\", "/").split("?")[0];
            const referenceIconRoot = path
              .resolve(configDir, "src/components/ui/product-icons")
              .replaceAll("\\", "/");
            if (
              normalizedId === `${referenceIconRoot}.tsx` ||
              (normalizedId.startsWith(`${referenceIconRoot}/`) &&
                /^(?:factory|(?:glyphs|icons)\/[^/]+)\.tsx$/.test(
                  normalizedId.slice(referenceIconRoot.length + 1),
                ))
            )
              return "vendor-icons";
            // Keep preference parsing and contrast adjustment independently cacheable.
            if (
              normalizedId ===
              path.resolve(configDir, "src/lib/appearance-preferences.mjs").replaceAll("\\", "/")
            )
              return "appearance-preferences";
            // Reuse stable directory data and home controls across navigation and deployments.
            if (
              /\/src\/lib\/(?:connectors-catalog|connector-page-profiles)\.ts$/.test(normalizedId)
            )
              return "connection-directory";
            if (
              /\/src\/(?:components\/HomeChatStarters|lib\/(?:use-home-greeting|chat-send-next|chat-edit-draft|response-completion))\.tsx?$/.test(
                normalizedId,
              )
            )
              return "chat-controls";
            if (id.includes("/node_modules/zod/")) return "vendor-validation";
            if (
              id.includes("/node_modules/tailwind-merge/") ||
              id.includes("/node_modules/sonner/")
            )
              return "vendor-presentation";
            if (!id.includes("node_modules")) return;
            if (
              id.includes("/react-markdown/") ||
              id.includes("/remark-") ||
              id.includes("/micromark") ||
              id.includes("/mdast-") ||
              id.includes("/hast-") ||
              id.includes("/unist-")
            )
              return "vendor-markdown";
            if (id.includes("/@radix-ui/") || id.includes("/cmdk/") || id.includes("/vaul/"))
              return "vendor-overlays";
            if (id.includes("/@clerk/") || id.includes("/@supabase/")) {
              return "vendor-account";
            }
            if (id.includes("/@tanstack/")) return "vendor-tanstack";
            if (id.includes("/lucide-react/")) return "vendor-icons";
            if (id.includes("/react-dom/") || id.includes("/react/")) {
              return "vendor-react";
            }
          },
        },
      },
    },
  };
});
