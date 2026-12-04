import { createFileRoute } from "@tanstack/react-router";
import { EditorialArchive } from "@/components/public/EditorialArchive";
import { editorialCategory, editorialPage } from "@/lib/editorial-drafts";

export const Route = createFileRoute("/changelog")({
  validateSearch: (search: Record<string, unknown>) => ({
    category: editorialCategory(search.category),
    page: editorialPage(search.page),
  }),
  head: () => ({
    meta: [
      { title: "What’s new at KovaGPT" },
      {
        name: "description",
        content: "Explore KovaGPT product updates, company stories, and editorial articles.",
      },
      { property: "og:title", content: "What’s new at KovaGPT" },
      { property: "og:url", content: "https://kovagpt.com/changelog" },
    ],
    links: [{ rel: "canonical", href: "https://kovagpt.com/changelog" }],
  }),
  component: ChangelogPage,
});

function ChangelogPage() {
  const { category, page } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <EditorialArchive
      category={category}
      page={page}
      onCategory={(next) => {
        void navigate({ search: { category: next, page: 1 }, resetScroll: false });
      }}
      onPage={(next) => {
        void navigate({ search: { category, page: next } });
      }}
    />
  );
}
