import type { ConsumerModelId } from "./consumer-model-selection.mjs";
import type { ModeId, Tier } from "./modes";
export type PublicModelLaunch = {
  prompt: string;
  modelId: ConsumerModelId;
  modeId: ModeId;
  tool?: "web_search";
};
export const PUBLIC_MODEL_LAUNCH_KEY: "kova-public-model-launch";
export const PUBLIC_MODEL_PROMPT_LIMIT: number;
export const PUBLIC_MODEL_LAUNCH_MAX_AGE_MS: number;
export function parsePublicModelLaunch(value: unknown): PublicModelLaunch | null;
export function publicModelLaunchAllowed(value: unknown, tier: Tier): boolean;
export function writePublicModelLaunch(
  storage: Pick<Storage, "setItem"> | null,
  owner: string | null | undefined,
  value: unknown,
  tier: Tier,
): { ok: boolean; reason?: string };
export function consumePublicModelLaunch(
  storage: Pick<Storage, "getItem" | "removeItem"> | null,
  owner: string | null | undefined,
  options?: { now?: number },
): { value: PublicModelLaunch; createdAt: number } | null;

export const PUBLIC_THINKING_AUTH_KEY: "kova-public-thinking-auth";
export const PUBLIC_THINKING_AUTH_MAX_AGE_MS: number;
export function isPublicThinkingAuthReturn(value: unknown): value is string;
export function preparePublicThinkingAuthLaunch(
  storage: Storage | null,
  value: unknown,
  nonce: string,
  now?: number,
): string | null;
export function consumePublicThinkingAuthLaunch(
  storage: Storage | null,
  returnTo: string,
  owner: string | null | undefined,
  now?: number,
): PublicModelLaunch | null;
