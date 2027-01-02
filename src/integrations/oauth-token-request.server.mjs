import { calendlyUserUri, TANA_MCP_RESOURCE } from "./connection-flows.mjs";

// Calendly requires the client ID in both grant forms, even with HTTP Basic.
// https://developer.calendly.com/api-docs/calendly-o-auth/o-auth/post-oauth-refresh-token
function formClientCredentials(providerId, clientId, clientSecret) {
  if (providerId === "calendly") return { client_id: clientId };
  if (providerId === "canva" || providerId === "figma") return {};
  return { client_id: clientId, client_secret: clientSecret };
}

// Notion's token endpoint uses HTTP Basic client authentication and a JSON
// payload, unlike the form-encoded exchanges used by the other adapters.
// https://developers.notion.com/reference/create-a-token
export function oauthTokenRequest({
  providerId,
  clientId,
  clientSecret,
  code,
  redirectUri,
  verifier,
  tokenClientAuth,
}) {
  if (providerId === "tana") {
    if (!verifier) throw new Error("oauth_pkce_verifier_missing");
    return tanaOAuthForm(clientId, clientSecret, tokenClientAuth, {
      grant_type: "authorization_code",
      resource: TANA_MCP_RESOURCE,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
  }
  if (!clientId || !clientSecret) throw new Error("provider_not_configured");
  if (providerId === "stripe")
    return stripeAppTokenRequest(clientSecret, { grant_type: "authorization_code", code });
  const fields = { grant_type: "authorization_code", code, redirect_uri: redirectUri };
  if (providerId === "notion") {
    return {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Notion-Version": "2022-06-28",
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      },
      body: JSON.stringify(fields),
    };
  }
  const basicClientAuth = ["figma", "canva", "calendly"].includes(providerId);
  const body = new URLSearchParams({
    ...fields,
    ...formClientCredentials(providerId, clientId, clientSecret),
  });
  if (verifier) body.set("code_verifier", verifier);
  return {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      ...(basicClientAuth
        ? {
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
          }
        : {}),
      ...(["oura", "whoop"].includes(providerId) ? { "User-Agent": "KovaGPT/1.0" } : {}),
    },
    body,
  };
}

function tanaOAuthForm(clientId, secret, method, fields) {
  if (!clientId || (method !== "none" && !secret)) throw new Error("provider_not_configured");
  const basic = method === "client_secret_basic";
  const encode = (value) => new URLSearchParams({ _: value }).toString().slice(2);
  return {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      ...(basic
        ? {
            Authorization:
              "Basic " + Buffer.from(encode(clientId) + ":" + encode(secret)).toString("base64"),
          }
        : {}),
    },
    body: new URLSearchParams({
      ...fields,
      ...(basic ? {} : { client_id: clientId }),
      ...(basic || method === "none" ? {} : { client_secret: secret }),
    }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  };
}

export function tanaRevocationRequest({ clientId, clientSecret, tokenClientAuth, token }) {
  return tanaOAuthForm(clientId, clientSecret, tokenClientAuth, { token });
}

// Stripe Apps accepts a restricted key with Connect OAuth Write or a secret
// key. Never infer test mode from an unrecognized credential.
export function stripeOAuthKeyMode(secret) {
  if (typeof secret !== "string") return null;
  return /^(?:rk|sk)_(test|live)_[A-Za-z0-9]+$/u.exec(secret)?.[1] ?? null;
}

const stripeAccountIdPattern = /^acct_[A-Za-z0-9]{1,128}$/u;
export function stripeOAuthAccountMatches(secret, accountId) {
  const mode = stripeOAuthKeyMode(secret);
  return (
    mode !== null &&
    typeof accountId === "string" &&
    accountId.startsWith(`${mode}:`) &&
    stripeAccountIdPattern.test(accountId.slice(mode.length + 1))
  );
}

function stripeAppTokenRequest(secret, fields) {
  if (!stripeOAuthKeyMode(secret)) throw new Error("provider_not_configured");
  return {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${secret}:`).toString("base64")}`,
    },
    body: new URLSearchParams(fields),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  };
}

// Slack returns a bot token at the top level. Message search must use the
// explicitly granted user token under authed_user, never the bot credential.
export function selectOAuthTokens(providerId, payload) {
  if (!payload || typeof payload !== "object" || payload.error || payload.ok === false)
    throw new Error("oauth_token_exchange_failed");
  const tokens = providerId === "slack" ? payload.authed_user : payload;
  if (
    !tokens ||
    typeof tokens.access_token !== "string" ||
    !tokens.access_token ||
    (providerId === "slack" && tokens.token_type !== "user")
  )
    throw new Error("oauth_access_token_missing");
  if (providerId === "stripe") {
    if (
      tokens.scope !== "stripe_apps" ||
      tokens.token_type !== "bearer" ||
      typeof tokens.livemode !== "boolean" ||
      typeof tokens.stripe_user_id !== "string" ||
      !stripeAccountIdPattern.test(tokens.stripe_user_id)
    )
      throw new Error("oauth_scope_verification_failed");
    if (typeof tokens.refresh_token !== "string" || !tokens.refresh_token)
      throw new Error("oauth_refresh_token_missing");
    return {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      // Stripe Apps documents a one-hour lifetime and omits expires_in.
      expires_in: 3600,
      scope: tokens.scope,
      provider_account_id: `${tokens.livemode ? "live" : "test"}:${tokens.stripe_user_id}`,
    };
  }
  if (providerId === "tana" && String(tokens.token_type).toLowerCase() !== "bearer")
    throw new Error("oauth_access_token_missing");
  let declaredScopes = tokens.scope;
  if (providerId === "hubspot") {
    declaredScopes =
      Array.isArray(tokens.scopes) &&
      tokens.scopes.every((value) => typeof value === "string" && /^[\w.:-]+$/u.test(value))
        ? tokens.scopes.join(" ")
        : undefined;
  }
  const hubId = tokens.hub_id;
  const accountId =
    providerId === "hubspot" && Number.isSafeInteger(hubId) && hubId > 0
      ? String(hubId)
      : providerId === "calendly"
        ? calendlyUserUri(tokens.owner)
        : "";
  return {
    access_token: tokens.access_token,
    ...(accountId ? { provider_account_id: accountId } : {}),
    ...(typeof tokens.refresh_token === "string" ? { refresh_token: tokens.refresh_token } : {}),
    ...(Number.isFinite(tokens.expires_in) && tokens.expires_in > 0
      ? { expires_in: tokens.expires_in }
      : {}),
    ...(typeof declaredScopes === "string" ? { scope: declaredScopes } : {}),
  };
}

export function oauthRefreshRequest({
  providerId,
  clientId,
  clientSecret,
  refreshToken,
  tokenClientAuth,
}) {
  if (providerId === "tana") {
    if (!refreshToken) throw new Error("refresh_not_configured");
    return tanaOAuthForm(clientId, clientSecret, tokenClientAuth, {
      grant_type: "refresh_token",
      resource: TANA_MCP_RESOURCE,
      refresh_token: refreshToken,
    });
  }
  if (
    ![
      "microsoft",
      "linear",
      "slack",
      "oura",
      "whoop",
      "salesforce",
      "stripe",
      "notion",
      "box",
      "canva",
      "figma",
      "calendly",
      "gamma",
      "google-bigquery",
      "hubspot",
    ].includes(providerId)
  )
    throw new Error("refresh_not_supported");
  if (!clientId || !clientSecret || !refreshToken) throw new Error("refresh_not_configured");
  if (providerId === "stripe")
    return stripeAppTokenRequest(clientSecret, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
  if (providerId === "notion")
    return {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Notion-Version": "2022-06-28",
        Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
      },
      body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    };
  const basicClientAuth = ["figma", "canva", "calendly"].includes(providerId);
  return {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "KovaGPT/1.0",
      ...(basicClientAuth
        ? {
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
          }
        : {}),
    },
    body: new URLSearchParams({
      ...(providerId === "figma" ? {} : { grant_type: "refresh_token" }),
      ...formClientCredentials(providerId, clientId, clientSecret),
      refresh_token: refreshToken,
      ...(providerId === "whoop" ? { scope: "offline" } : {}),
    }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  };
}

export function selectRefreshTokens(providerId, payload) {
  if (providerId === "slack" && payload?.token_type !== "user")
    throw new Error("oauth_access_token_missing");
  const tokens = selectOAuthTokens(providerId === "slack" ? "refresh" : providerId, payload);
  // Salesforce and Notion may omit expires_in. A rejected API read triggers
  // a claimed refresh instead of inventing a lifetime for those tokens.
  if (!tokens.expires_in && !["salesforce", "notion", "tana"].includes(providerId))
    throw new Error("refresh_expiry_missing");
  if (
    ["notion", "box", "canva", "calendly", "gamma", "slack"].includes(providerId) &&
    !tokens.refresh_token
  )
    throw new Error("refresh_token_missing");
  return tokens;
}
