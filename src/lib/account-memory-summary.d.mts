export const ACCOUNT_MEMORY_CHAT_ID: string;
export const ACCOUNT_MEMORY_TITLE: string;
export const ACCOUNT_MEMORY_MAX_CHARS: number;
export function validAccountMemoryText(value: unknown): value is string;
export function durableMemoryStatements(value: unknown): string[];
export function latestMemoryCandidate(messages: unknown): string[];
export function initialAccountMemory(rows: unknown): string;
export function appendAccountMemory(previous: string, additions: unknown): string;
export function formatAccountMemoryBlock(
  text: unknown,
  enabled: boolean,
  usesExistingContext: boolean,
): string;
