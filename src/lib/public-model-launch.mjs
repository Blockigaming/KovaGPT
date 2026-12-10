import { consumerModel } from "./consumer-model-selection.mjs";
import { isModeAllowedForTier } from "./mode-entitlements.mjs";
import { writePrincipalHandoff, consumePrincipalHandoff } from "./principal-browser-storage.mjs";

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
