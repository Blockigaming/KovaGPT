import { consumerModel } from "./consumer-model-selection.mjs";
import { isModeAllowedForTier } from "./mode-entitlements.mjs";
import {
  writePrincipalHandoff,
  consumePrincipalHandoff,
  principalScopedStorageKey,
  parsePrincipalHandoffEnvelope,
} from "./principal-browser-storage.mjs";

export const PUBLIC_MODEL_LAUNCH_KEY = "kova-public-model-launch";
export const PUBLIC_MODEL_PROMPT_LIMIT = 8000;
export const PUBLIC_MODEL_LAUNCH_MAX_AGE_MS = 5 * 60 * 1000;

export function parsePublicModelLaunch(value) {
  if (!value || typeof value !== "object" || typeof value.prompt !== "string") return null;
  const prompt = value.prompt.trim();
  const model = consumerModel(value.modelId);
  if (
    !prompt ||
    prompt.length > PUBLIC_MODEL_PROMPT_LIMIT ||
    !model ||
    !isModeAllowedForTier("pro", value.modeId)
  )
    return null;
  if (value.tool !== undefined && value.tool !== "web_search") return null;
  return {
    prompt,
    modelId: model.id,
    modeId: value.modeId,
    ...(value.tool ? { tool: value.tool } : {}),
  };
}

export function publicModelLaunchAllowed(launch, tier) {
  const valid = parsePublicModelLaunch(launch);
  return Boolean(
    valid &&
    consumerModel(valid.modelId)?.tiers.includes(tier) &&
    isModeAllowedForTier(tier, valid.modeId),
  );
}

export function writePublicModelLaunch(storage, owner, value, tier) {
  const launch = parsePublicModelLaunch(value);
  if (typeof owner !== "string" || !owner || !launch || !publicModelLaunchAllowed(launch, tier))
    return { ok: false, reason: "not_allowed" };
  return writePrincipalHandoff(storage, PUBLIC_MODEL_LAUNCH_KEY, owner, launch, {
    maxBytes: 48000,
  });
}

export function consumePublicModelLaunch(storage, owner, options = {}) {
  if (typeof owner !== "string" || !owner) return null;
  const result = consumePrincipalHandoff(storage, PUBLIC_MODEL_LAUNCH_KEY, owner, {
    maxBytes: 48000,
    maxAgeMs: PUBLIC_MODEL_LAUNCH_MAX_AGE_MS,
    ...options,
  });
  if (!result.ok) return null;
  const value = parsePublicModelLaunch(result.value);
  return value ? { value, createdAt: result.createdAt } : null;
}

export const PUBLIC_THINKING_AUTH_KEY = "kova-public-thinking-auth";
export const PUBLIC_THINKING_AUTH_MAX_AGE_MS = 30 * 60 * 1000;
const THINKING_RETURN =
  /^\/features\/reasoning\?public_launch=([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u;

export function isPublicThinkingAuthReturn(value) {
  return typeof value === "string" && THINKING_RETURN.test(value);
}

// This is an explicitly submitted guest prompt, not a transfer of any
// previous account's chat. The return URL carries only a random correlation
// ID, and the prompt remains in the initiating tab's session storage.
export function preparePublicThinkingAuthLaunch(storage, value, nonce, now = Date.now()) {
  const returnTo = `/features/reasoning?public_launch=${nonce}`;
  const launch = parsePublicModelLaunch(value);
  if (!launch || launch.tool || !isPublicThinkingAuthReturn(returnTo)) return null;
  const result = writePrincipalHandoff(
    storage,
    PUBLIC_THINKING_AUTH_KEY,
    null,
    { returnTo, launch },
    { now, maxBytes: 48000 },
  );
  return result.ok ? returnTo : null;
}

export function consumePublicThinkingAuthLaunch(storage, returnTo, owner, now = Date.now()) {
  if (typeof owner !== "string" || !owner || !isPublicThinkingAuthReturn(returnTo)) return null;
  if (!storage) return null;
  const key = principalScopedStorageKey(PUBLIC_THINKING_AUTH_KEY, null);
  let raw;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  const options = { now, maxBytes: 48000, maxAgeMs: PUBLIC_THINKING_AUTH_MAX_AGE_MS };
  const pending = parsePrincipalHandoffEnvelope(raw, null, options);
  // A return from another flow must not consume the current intent.
  if (pending.ok && pending.value?.returnTo !== returnTo) return null;
  const result = consumePrincipalHandoff(storage, PUBLIC_THINKING_AUTH_KEY, null, options);
  if (!result.ok || result.value?.returnTo !== returnTo) return null;
  const launch = parsePublicModelLaunch(result.value.launch);
  return launch && !launch.tool ? launch : null;
}
