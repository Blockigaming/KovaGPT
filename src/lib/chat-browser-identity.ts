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

/** Capture only an authorization-code form_post return advertised by the
 * original relying party before the owner approves navigation to its IdP. */
function expectedFormPost(originalOrigin: string, redirect: PendingIdentityRedirect) {
  if (redirect.sourceOrigin !== originalOrigin) return;
  const params = redirect.target.searchParams;
  const get = (name: string) => (params.getAll(name).length === 1 ? params.get(name) : null);
  const target = get("redirect_uri");
  const state = get("state");
  if (
    get("response_mode") !== "form_post" ||
    get("response_type") !== "code" ||
    !target ||
    !state ||
    !/^[\x21-\x7e]{16,1024}$/.test(state)
  )
    return;
  try {
    const callback = new URL(target);
    if (
      callback.origin === originalOrigin &&
      !callback.username &&
      !callback.password &&
      !callback.hash &&
      callback.href.length <= 4096
    )
      return { callback: callback.href, identityOrigin: redirect.target.origin, state };
  } catch {
    /* Incompatible authorization requests retain the normal redirect path. */
  }
}

/** New origin authority exists only in this browser session and only after an
 * explicit approval bound to a server-created redirect ID. */
export function createBrowserIdentityScope(originalOrigin: string) {
  const origin = cloudBrowserOrigin(originalOrigin);
  const approved = new Set([origin]);
  let pending: PendingIdentityRedirect | undefined;
  let formPost:
    | (NonNullable<ReturnType<typeof expectedFormPost>> & { page: object; expiresAt: number })
    | undefined;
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
    approve(id: string, page?: object) {
      if (!pending || pending.id !== id || approved.size >= 20)
        throw new Error("cloud_browser_identity_changed");
      const callback = page && expectedFormPost(origin, pending);
      formPost =
        callback && page ? { ...callback, page, expiresAt: Date.now() + 5 * 60_000 } : undefined;
      approved.add(pending.target.origin);
      pending = undefined;
    },
    takeFormPost(page: object, sourceOrigin: string, destination: string, fields: URLSearchParams) {
      if (
        !formPost ||
        formPost.page !== page ||
        formPost.expiresAt <= Date.now() ||
        formPost.identityOrigin !== sourceOrigin ||
        formPost.callback !== destination ||
        fields.get("state") !== formPost.state
      )
        return false;
      formPost = undefined;
      return true;
    },
    clear() {
      pending = undefined;
      formPost = undefined;
    },
  };
}
