export function classifyClockQuestion(text: unknown): "time" | "date" | null;
export function voiceClockAnswer(
  text: unknown,
  options?: { timeZone?: unknown; now?: Date },
): string | null;
export function fixedReplySse(content: string): string;
export function voiceNeedsConnectorTools(text: unknown): boolean;
export function voiceShouldResearch(text: unknown, preference?: boolean): boolean;
export const VOICE_AUTO_RESEARCH_TIMEOUT_MS: number;
export const ABOUT_ASSISTANT: RegExp;
export const CLOCK_ELSEWHERE: RegExp;
export function voiceTimeContext(now?: Date): string;
export function voiceNeedsTimeContext(text: unknown): boolean;
