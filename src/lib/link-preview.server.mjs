import { createBrowserEgress } from "../../work-runner/browser-egress.mjs";
import {
  cleanLinkTitle,
  fallbackLinkTitle,
  normalizeLinkPreviewUrl,
  readPageLinkMetadata,
  productImageUrl,
  productPageUrl,
  siteNameForLink,
} from "./link-preview.mjs";

// This egress pins a publicly routable IPv4 address after DNS validation, rejects
// internal destinations and credentials, and disables automatic redirects.
// No browser cookies, authorization, or account secrets are forwarded.
const publicRead = createBrowserEgress({
  origins: [],
  publicWeb: true,
  assertAuthority: async () => undefined,
});

async function readPublicPage(raw, signal, read = publicRead) {
  let current = normalizeLinkPreviewUrl(raw);
  if (!current) return null;
  const product = productPageUrl(current);
  for (let hop = 0; hop < 3; hop += 1) {
    const result = await read(
      {
        url: current,
        method: "GET",
        headers: {
          accept: "text/html,application/json;q=0.8",
          "user-agent": "KovaGPT-LinkPreview/1.0",
        },
        bodyBase64: "",
      },
      { signal },
    );
    if ([301, 302, 303, 307, 308].includes(result.status)) {
      const location = result.headers?.location;
      if (!location) return null;
      current = normalizeLinkPreviewUrl(new URL(location, current).toString());
      if (!current || (product && productPageUrl(current) !== product)) return null;
      continue;
    }
    if (result.status !== 200) return null;
    const contentType = (result.headers?.["content-type"] ?? "").toLowerCase();
    if (!/^(?:text\/html|application\/json|text\/plain)(?:;|$)/u.test(contentType)) return null;
    return {
      contentType,
      url: current,
      text: Buffer.from(result.bodyBase64, "base64").toString("utf8").slice(0, 350_000),
    };
  }
  return null;
}

// Return only bounded raster bytes, never a remote image URL or active content.
// Use the same DNS-pinned, credential-free egress as the public page. No redirects.
async function thumbnailFor(page, signal, read) {
  const url = productImageUrl(page.text, page.url);
  if (!url) return null;
  try {
    const result = await read(
      {
        url,
        method: "GET",
        headers: { accept: "image/jpeg,image/png,image/webp" },
        bodyBase64: "",
      },
      { signal },
    );
    if (result.status !== 200 || !result.bodyBase64 || result.bodyBase64.length > 524288)
      return null;
    const type = result.headers?.["content-type"]?.split(";")[0].toLowerCase().trim();
    const data = Buffer.from(result.bodyBase64, "base64");
    const signature = data.subarray(0, 12).toString("hex");
    if (!(
      (type === "image/jpeg" && signature.startsWith("ffd8ff")) ||
      (type === "image/png" && signature.startsWith("89504e470d0a1a0a")) ||
      (type === "image/webp" && /^52494646.{8}57454250$/u.test(signature))
    ))
      return null;
    return "data:" + type + ";base64," + data.toString("base64");
  } catch {
    return null;
  }
}

export async function resolveLinkPreview(raw, signal, read = publicRead) {
  const url = normalizeLinkPreviewUrl(raw);
  if (!url) return null;
  const siteName = siteNameForLink(url);
  const fallback = {
    url,
    title: fallbackLinkTitle(url),
    siteName,
    iconUrl: null,
  };

  if (siteName === "YouTube" && new URL(url).pathname !== "/") {
    try {
      const oembed = new URL("https://www.youtube.com/oembed");
      oembed.searchParams.set("format", "json");
      oembed.searchParams.set("url", url);
      const page = await readPublicPage(oembed.toString(), signal, read);
      if (page?.contentType.startsWith("application/json")) {
        const record = JSON.parse(page.text);
        const title = cleanLinkTitle(record?.title);
        if (title) {
          return {
            ...fallback,
            title,
            iconUrl: "https://www.youtube.com/favicon.ico",
          };
        }
      }
    } catch {
      // Private, unavailable, and embed-disabled videos keep a safe fallback.
    }
  }

  try {
    const page = await readPublicPage(url, signal, read);
    if (!page?.contentType.startsWith("text/html")) return fallback;
    const metadata = readPageLinkMetadata(page.text, page.url);
    const thumbnail = productPageUrl(url) ? await thumbnailFor(page, signal, read) : null;
    return {
      url,
      ...(thumbnail ? { thumbnail } : {}),
      title: metadata.title || fallback.title,
      siteName: metadata.siteName || siteName,
      iconUrl: metadata.iconUrl || new URL("/favicon.ico", page.url).toString(),
    };
  } catch {
    return fallback;
  }
}
