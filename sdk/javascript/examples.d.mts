import type { Budget, KovaGPT, Quote } from "./index.mjs";
export function quickstart(
  client: KovaGPT,
  options: {
    model: string;
    input: string;
    budget: Budget;
    approve: (
      quote: Pick<Quote, "currency" | "maximumCharge" | "expiresAt">,
    ) => boolean | Promise<boolean>;
  },
): Promise<{ status: "declined" } | { status: "received"; result: unknown }>;
export function privateDocument(
  client: KovaGPT,
  options: { uploadKey: string; text: string; query: string },
): Promise<{ file: unknown; hits: unknown }>;
export function compactConversation(
  client: KovaGPT,
  options: {
    id: string;
    firstId: string;
    secondId: string;
    summaryId: string;
    first: string;
    second: string;
    summary: string;
  },
): Promise<unknown>;
