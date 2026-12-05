import drafts from "./editorial-drafts.json";

export const EDITORIAL_CATEGORIES = [
  "All",
  "Company",
  "Product",
  "Models",
  "Privacy",
  "Security",
  "Design",
  "Engineering",
  "Research",
  "Learning",
  "Connections",
  "Safety",
  "Guides",
] as const;

export type EditorialCategory = (typeof EDITORIAL_CATEGORIES)[number];
export type EditorialDraft = (typeof drafts)[number];

export const EDITORIAL_DRAFTS: readonly EditorialDraft[] = drafts;
export const EDITORIAL_PAGE_SIZE = 9;
export const EDITORIAL_DRAFT_BY_SLUG = new Map(EDITORIAL_DRAFTS.map((item) => [item.slug, item]));

export function editorialCategory(value: unknown): EditorialCategory {
  return EDITORIAL_CATEGORIES.find((category) => category === value) ?? "All";
}

export function editorialPage(value: unknown): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}
