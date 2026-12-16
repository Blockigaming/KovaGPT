export type ResponseStarter = { readonly id: string; readonly text: string };
export const RESPONSE_STARTERS: readonly ResponseStarter[];
export function matchResponseStarter(
  text: unknown,
): { entry: ResponseStarter; remainder: string } | null;
