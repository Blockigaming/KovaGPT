import { normalizeAppAccessPathname, requiresAppAccount } from "./app-access-policy.mjs";
import { isPublicIndexableRoute, PUBLIC_REVIEW_PATHS } from "./seo-policy.mjs";
import { PUBLIC_WEBSITE_NOINDEX_PATHS } from "./public-website-paths.mjs";

// These existing catalog entries all render PublicShell. Search indexing is
// independent of layout. /connect is the dedicated public connection guide.
const additionalPublicShellPaths = new Set([...PUBLIC_WEBSITE_NOINDEX_PATHS, "/connect"]);

export function publicLoadingLayout(pathname) {
  const path = normalizeAppAccessPathname(pathname);
  if (path === null || requiresAppAccount(path)) return null;
  if (path === "/overview") return "overview";
  if (
    isPublicIndexableRoute(path) ||
    PUBLIC_REVIEW_PATHS.includes(path) ||
    additionalPublicShellPaths.has(path)
  )
    return "public-shell";
  // Login, signup, shared content and unknown routes have their own layouts.
  return null;
}
