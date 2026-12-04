import { cloudBrowserOrigin } from "./cloud-browser-rules.mjs";

type PendingIdentityRedirect = {
  id: string;
  sourceOrigin: string;
  target: URL;
};

/** Inspect a redirect, never forward a method or body to its target. */
export function reviewBrowserRedirect(input: {
  source: string;
  location?: string;
  status: number;
  method: string;
  ownerAuth: boolean;
}): URL | null {
  if (
    !input.location ||
    ![301, 302, 303, 307, 308].includes(input.status) ||
    !(
      input.method === "GET" ||
      input.method === "HEAD" ||
      (input.method === "POST" && input.ownerAuth && [301, 302, 303].includes(input.status))
    )
  )
    return null;
  try {
    const url = new URL(input.location, input.source);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.href.length > 4096
    )
      return null;
    cloudBrowserOrigin(url.origin);
    return url;
  } catch {
    return null;
  }
}

/** New origin authority exists only in this browser session and only after an
 * explicit approval bound to a server-created redirect ID. */
export function createBrowserIdentityScope(originalOrigin: string) {
  const approved = new Set([cloudBrowserOrigin(originalOrigin)]);
  let pending: PendingIdentityRedirect | undefined;
  return {
    get pending() {
      return pending;
    },
    allows: (origin: string) => approved.has(origin),
    origins: () => [...approved],
    stage(value: PendingIdentityRedirect) {
      if (
        pending ||
        !approved.has(value.sourceOrigin) ||
        approved.has(value.target.origin) ||
        approved.size >= 20 ||
        value.target.protocol !== "https:" ||
        value.target.port ||
        value.target.href.length > 4096 ||
        value.target.username ||
        value.target.password
      )
        throw new Error("cloud_browser_identity_unavailable");
      cloudBrowserOrigin(value.target.origin);
      pending = { ...value, target: new URL(value.target.href) };
    },
    summary() {
      return pending ? { id: pending.id, origin: pending.target.origin } : undefined;
    },
    approve(id: string) {
      if (!pending || pending.id !== id || approved.size >= 20)
        throw new Error("cloud_browser_identity_changed");
      approved.add(pending.target.origin);
      pending = undefined;
    },
    clear() {
      pending = undefined;
    },
  };
}
