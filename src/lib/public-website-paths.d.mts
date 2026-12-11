import type { WebsitePage } from "./public-website-catalog.mjs";

export const PUBLIC_WEBSITE_INDEXABLE_PATHS: readonly string[];
export const PUBLIC_WEBSITE_NOINDEX_PATHS: readonly string[];
export function loadPublicWebsitePage(path: string): Promise<WebsitePage | undefined>;
