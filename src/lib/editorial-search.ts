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

export function editorialCategory(value: unknown): EditorialCategory {
  return EDITORIAL_CATEGORIES.find((category) => category === value) ?? "All";
}

export function editorialPage(value: unknown): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}
