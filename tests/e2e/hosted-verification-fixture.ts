import { build } from "esbuild";
import { expect, type Page } from "@playwright/test";

// Compile the application dialog with its actual client and status checks.
// Only the external Supabase session and test responses are supplied by this fixture.
// This bundle is held in memory by Playwright and never shipped in the web image.
let source: Promise<string> | undefined;
function componentScript() {
  return (source ??= build({
    write: false,
    bundle: true,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
      import {createRoot} from "react-dom/client";
      import {HostedVerificationDialog} from "./src/components/auth/HostedVerification";
      import {session} from "@/integrations/supabase/client";
      if (location.origin !== "http://127.0.0.1:8081") throw Error("Invalid fixture origin");
      createRoot(document.getElementById("root")).render(
        <HostedVerificationDialog open={true} session={session}
          onVerified={()=>document.documentElement.dataset.verified="true"}
          onCancel={()=>document.documentElement.dataset.cancelled="true"}/>
      );
    `,
    },
    plugins: [
      {
        name: "isolated-session",
        setup(builder) {
          builder.onResolve({ filter: /^@\/integrations\/supabase\/(client|config)$/ }, (args) => ({
            path: args.path,
            namespace: "local-auth",
          }));
          builder.onLoad({ filter: /.*/, namespace: "local-auth" }, () => ({
            contents: `
        export const session={user:{id:"local-user"},access_token:"local-visual-only"};
        export const SUPABASE_BROWSER_CONFIG={url:"https://oztdrjtdglkizlewnulh.supabase.co"};
        export async function resolveLegacyAuthContext(){
          return {assertCurrent:()=>{},auth:{
            getSession:async()=>({data:{session}}),
            onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
          }};
        }
      `,
          }));
        },
      },
    ],
  }).then((result) => result.outputFiles[0].text));
}

export async function openAdditionalCheck(
  page: Page,
  theme: "light" | "dark",
  method: "check" | "verify" | "recover",
) {
  const origin = "http://127.0.0.1:8081";
  const calls: string[] = [];
  const blocked: string[] = [];
  const script = await componentScript();
  let required = true;
  // Use the preview's compiled styles, never a remote CSS or script URL.
  const styles = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) => links.map((el) => (el as HTMLLinkElement).href));
  const paths = styles
    .map((href) => new URL(href))
    .filter((url) => url.origin === origin && /^\/assets\/[\w.-]+\.css$/u.test(url.pathname))
    .map((url) => url.pathname);
  expect(paths.length).toBeGreaterThan(0);
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (request.method() === "GET") {
        if (url.pathname === "/verification-fixture")
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html class="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${paths.map((path) => `<link rel="stylesheet" href="${path}">`).join("")}</head><body><div id="root"></div><script src="/verification-fixture.js"></script></body></html>`,
          });
        if (url.pathname === "/verification-fixture.js")
          return route.fulfill({ contentType: "text/javascript", body: script });
        if (url.pathname.startsWith("/assets/")) return route.fallback();
      }
      if (url.pathname === "/api/auth/mfa/factors" && request.method() === "POST") {
        expect(request.headers().authorization).toBe("Bearer local-visual-only");
        expect(request.headers()["x-kova-owner"]).toBe("local-user");
        const { action, id, code } = request.postDataJSON();
        calls.push(action);
        if (action === "status")
          return route.fulfill({
            json: {
              ok: true,
              enabled: true,
              required,
              sms: true,
              maskedPhone: "••••0123",
              remaining: 0,
            },
          });
        if (action === "request")
          return route.fulfill({ json: { ok: true, code: "436981", id: "local-approval" } });
        if (action === "send") return route.fulfill({ json: { ok: true } });
        const correct =
          action === "recover" ? "b".repeat(32) : action === "check" ? "436981" : "234567";
        if (
          action === method &&
          code === correct &&
          (action !== "check" || id === "local-approval")
        ) {
          required = false;
          return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({ status: 403, json: { ok: false } });
      }
    }
    if (request.method() !== "GET") blocked.push(url.pathname);
    return route.abort("blockedbyclient");
  });
  await page.goto("/verification-fixture");
  return { calls, blocked };
}
