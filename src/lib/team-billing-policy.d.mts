export type TeamSelection = { standard: number; premium: number; interval: "month" | "year" };
export type TeamPriceDefinition = { key: string; amount: number; interval: string };
export const TEAM_PRICES: Record<string, TeamPriceDefinition>;
export const TEAM_SUBSCRIPTION_PRICES: Record<string, TeamPriceDefinition>;
export function findTeamSubscriptionPrice(
  lookupKey: string | null | undefined,
): { kind: "standard" | "premium"; definition: TeamPriceDefinition } | null;
export function validateTeamSubscriptionPrice(
  price: unknown,
  definition: TeamPriceDefinition,
  live?: boolean,
): string;
export function validateTeamSelection(value: unknown): TeamSelection;
export function validateTeamPrice(
  price: unknown,
  definition: { key: string; amount: number; interval: string },
  live?: boolean,
): string;
export function teamCheckoutUrl(value: string): string;
