export type BreachCheckResult = Readonly<{
  status: "breached" | "clear" | "unknown";
  count: number;
}>;

export const BREACHED_PASSWORD_MESSAGE: string;
export function sha1Hex(value: string, subtle?: SubtleCrypto): Promise<string>;
export function splitPasswordHash(hash: string): { prefix: string; suffix: string };
export function isValidHashPrefix(prefix: unknown): prefix is string;
export function countSuffixInRange(rangeText: string, suffix: string): number;
export function checkPasswordBreached(
  password: string,
  fetchRange: (prefix: string) => Promise<string | null | undefined>,
  subtle?: SubtleCrypto,
): Promise<BreachCheckResult>;
