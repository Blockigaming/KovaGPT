export type TtsModelId = "eleven_flash_v2_5" | "eleven_multilingual_v2" | "eleven_v4";
export const TTS_MODEL_IDS: readonly TtsModelId[];
export const STREAM_TTS_MODEL_IDS: readonly string[];
export function liveSpeechModel(env: (name: string) => string | undefined): string;
export type VoiceCatalogEntry = {
  id: string;
  label: string;
  providerVoiceId: string;
  modelId: TtsModelId;
  allowedPlans: ("free" | "plus" | "pro")[];
  showWhenLocked: boolean;
  available: boolean;
};
export type VoiceCatalog = {
  valid: boolean;
  entries: VoiceCatalogEntry[];
  defaultVoiceId: string | null;
};
export function readVoiceCatalog(
  env: (name: string) => string | undefined,
  tier: string,
): VoiceCatalog;
export function publicVoiceCatalog(
  catalog: VoiceCatalog,
): { id: string; label: string; available: boolean }[];
export function selectCatalogVoice(
  catalog: VoiceCatalog,
  requestedId?: string,
):
  | { error: string; status: number }
  | { providerVoiceId: string; modelId: TtsModelId; catalogId: string };
export const VOICE_IDS_BY_PLAN: Readonly<Record<"free" | "plus" | "pro", readonly string[] | null>>;
export function planIncludesVoice(tier: string, catalogId: string): boolean;
