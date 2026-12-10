import drafts from "./editorial-drafts.json";

export { EDITORIAL_CATEGORIES, editorialCategory, editorialPage } from "./editorial-search";
export type { EditorialCategory } from "./editorial-search";

export type EditorialDraft = (typeof drafts)[number];

export const EDITORIAL_DRAFTS: readonly EditorialDraft[] = drafts;
export const EDITORIAL_PAGE_SIZE = 9;
export const EDITORIAL_DRAFT_BY_SLUG = new Map(EDITORIAL_DRAFTS.map((item) => [item.slug, item]));
