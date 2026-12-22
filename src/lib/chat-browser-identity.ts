import { cloudBrowserOrigin } from "./cloud-browser-rules.mjs";
import { matchesSamlPost, samlPostTarget } from "./chat-browser-saml.ts";

export type PendingIdentityRedirect = {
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

/** Capture only an authorization-code return advertised by the
 * original relying party before the owner approves navigation to its IdP. */
function authorizationCodeReturn(originalOrigin: string, redirect: PendingIdentityRedirect) {
  if (redirect.sourceOrigin !== originalOrigin || redirect.target.origin === originalOrigin) return;
  const params = redirect.target.searchParams;
  const get = (name: string) => (params.getAll(name).length === 1 ? params.get(name) : null);
  const target = get("redirect_uri");
  const state = get("state");
  const mode = params.has("response_mode") ? get("response_mode") : "query";
  if (
    get("response_type") !== "code" ||
    !mode ||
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
      return {
        callback: callback.href,
        identityOrigin: redirect.target.origin,
        state,
        mode,
        authorization: redirect.target.href,
      };
  } catch {
    /* Incompatible authorization requests retain the normal redirect path. */
  }
}

function expectedFormPost(originalOrigin: string, redirect: PendingIdentityRedirect) {
  if (redirect.sourceOrigin !== originalOrigin || redirect.target.origin === originalOrigin) return;
  if (redirect.target.searchParams.has("SAMLRequest")) {
    const saml = samlPostTarget(originalOrigin, redirect.target);
    return (
      saml && {
        kind: "saml" as const,
        callback: saml.callback,
        identityOrigin: redirect.target.origin,
        authorization: redirect.target.href,
        saml,
      }
    );
  }
  const callback = authorizationCodeReturn(originalOrigin, redirect);
  return callback?.mode === "form_post" ? { kind: "oidc" as const, ...callback } : undefined;
}

/** Inspect the owner click or focused link without running page-owned handlers. */
export function browserIdentityLink(point: { x: number; y: number } | null) {
  const target = point ? document.elementFromPoint(point.x, point.y) : document.activeElement;
  const link = target?.closest("a[href]");
  return link instanceof HTMLAnchorElement && link.target.toLowerCase() === "_blank"
    ? link.href
    : null;
}

/** New origin authority exists only in this browser session and only after an
 * explicit approval bound to a server-created redirect ID. */
export function createBrowserIdentityScope(originalOrigin: string) {
  const origin = cloudBrowserOrigin(originalOrigin);
  const approved = new Set([origin]);
  let pending: PendingIdentityRedirect | undefined;
  let deviceReview: { id: string; origin: string; page: object; expiresAt: number } | undefined;
  let formPost:
    | (NonNullable<ReturnType<typeof expectedFormPost>> & { page: object; expiresAt: number })
    | undefined;
  return {
    get pending() {
      return pending;
    },
    allows: (origin: string) => approved.has(origin),
    origins: () => [...approved],
    deviceReviewId(page: object, siteOrigin: string) {
      if (
        pending ||
        !deviceReview ||
        deviceReview.page !== page ||
        deviceReview.origin !== siteOrigin ||
        deviceReview.expiresAt <= Date.now()
      )
        return;
      return deviceReview.id;
    },
    requiresFormPostReview(sourceOrigin: string, target: URL, page: object) {
      const callback = expectedFormPost(origin, { id: "", sourceOrigin, target });
      return Boolean(
        callback &&
        (!formPost ||
          formPost.page !== page ||
          formPost.authorization !== callback.authorization ||
          formPost.expiresAt <= Date.now()),
      );
    },
    canStagePopupLink(sourceOrigin: string, target: URL) {
      if (
        pending ||
        !approved.has(sourceOrigin) ||
        (!approved.has(target.origin) && approved.size >= 20) ||
        !reviewBrowserRedirect({
          source: sourceOrigin,
          location: target.href,
          status: 302,
          method: "GET",
          ownerAuth: true,
        })
      )
        return false;
      const redirect = { id: "", sourceOrigin, target };
      if (target.searchParams.has("SAMLRequest"))
        return expectedFormPost(origin, redirect)?.kind === "saml";
      const callback = authorizationCodeReturn(origin, redirect);
      return Boolean(
        callback &&
        ["query", "form_post"].includes(callback.mode) &&
        target.searchParams.getAll("client_id").length === 1 &&
        target.searchParams.get("client_id"),
      );
    },
    stage(value: PendingIdentityRedirect) {
      if (
        pending ||
        !approved.has(value.sourceOrigin) ||
        (!approved.has(value.target.origin) && approved.size >= 20) ||
        value.target.protocol !== "https:" ||
        value.target.port ||
        value.target.href.length > 4096 ||
        value.target.username ||
        value.target.password
      )
        throw new Error("cloud_browser_identity_unavailable");
      cloudBrowserOrigin(value.target.origin);
      formPost = undefined;
      deviceReview = undefined;
      pending = { ...value, target: new URL(value.target.href) };
    },
    summary() {
      return pending ? { id: pending.id, origin: pending.target.origin } : undefined;
    },
    approve(id: string, page?: object, embedded = false) {
      if (
        !pending ||
        pending.id !== id ||
        (!approved.has(pending.target.origin) && approved.size >= 20)
      )
        throw new Error("cloud_browser_identity_changed");
      const callback = page && expectedFormPost(origin, pending);
      formPost =
        callback && page ? { ...callback, page, expiresAt: Date.now() + 5 * 60_000 } : undefined;
      // A reviewed iframe never grants a top-level device handoff to its host.
      deviceReview =
        page && !embedded && pending.target.origin !== origin
          ? { id, origin: pending.target.origin, page, expiresAt: Date.now() + 5 * 60_000 }
          : undefined;
      approved.add(pending.target.origin);
      pending = undefined;
    },
    takeFormPost(page: object, sourceOrigin: string, destination: string, fields: URLSearchParams) {
      if (
        !formPost ||
        formPost.page !== page ||
        formPost.expiresAt <= Date.now() ||
        formPost.identityOrigin !== sourceOrigin ||
        formPost.callback !== destination
      )
        return false;
      if (
        formPost.kind === "saml"
          ? !matchesSamlPost(formPost.saml, fields)
          : fields.has("SAMLResponse") || fields.get("state") !== formPost.state
      )
        return false;
      formPost = undefined;
      return true;
    },
    clear() {
      deviceReview = undefined;
      pending = undefined;
      formPost = undefined;
    },
  };
}
