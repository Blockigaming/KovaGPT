import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { PublicDetailPageView, PublicPageView } from "@/components/public/PublicSite";
import { AcademyCover } from "@/components/public/AcademyCover";
import { isPublicIndexableRoute } from "@/lib/seo-policy.mjs";
import { ReviewWorkspace } from "@/components/public/ReviewWorkspace";
import { EditorialArticle } from "@/components/public/EditorialArchive";
import { loadPublicWebsitePage } from "@/lib/public-website-paths.mjs";
import { PublicWebsiteArticle } from "@/components/public/PublicWebsiteArticle";
import { websitePageHead } from "@/lib/public-website-head";
export const Route = createFileRoute("/$section/$articleSlug")({
  loader: async ({ params }) => {
    const key = `${params.section}/${params.articleSlug}`;
    const websitePage = await loadPublicWebsitePage(`/${key}`);
    if (websitePage) return { kind: "website" as const, item: websitePage };
    const { findReviewPage } = await import("@/lib/review-page-content");
    const reviewPage = findReviewPage(key);
    if (reviewPage) return { kind: "review" as const, item: reviewPage };
    const aliases: Record<string, string> = {
      "legal/terms-of-service": "/terms",
      "legal/privacy-policy": "/privacy",
      "legal/acceptable-use-policy": "/acceptable-use",
      "legal/cookie-policy": "/cookie-policy",
      "legal/brand-guidelines": "/brand",
      "bot/marketplace": "/assistants",
      "bot/guides": "/guides",
      "bot/use-cases": "/use-cases",
      "legal/faq": "/help",
      "legal/faq-enterprise": "/business/enterprise",
      "changelog/bot": "/changelog",
      "api/imagine": "/review/api-imagine",
      "api/changelog": "/changelog",
    };
    if (aliases[key]) throw redirect({ to: aliases[key] as never, replace: true });
    if (params.section === "changelog") {
      const { EDITORIAL_DRAFT_BY_SLUG } = await import("@/lib/editorial-drafts");
      const item = EDITORIAL_DRAFT_BY_SLUG.get(params.articleSlug);
      if (item) return { kind: "editorial" as const, item };
    }
    const { PUBLICATION_BY_KEY } = await import("@/lib/publications");
    const publication = PUBLICATION_BY_KEY.get(key);
    if (publication) return { kind: "publication" as const, item: publication };
    if (params.section === "form") {
      const { PUBLIC_FORM_PAGE_BY_KEY } = await import("@/lib/public-form-content");
      const form = PUBLIC_FORM_PAGE_BY_KEY.get(key);
      if (form) return { kind: "detail" as const, item: form };
      throw notFound();
    }
    if (params.section === "global-affairs") {
      const { PUBLIC_GLOBAL_AFFAIRS_PAGE_BY_KEY } =
        await import("@/lib/public-global-affairs-content");
      const globalAffairs = PUBLIC_GLOBAL_AFFAIRS_PAGE_BY_KEY.get(key);
      if (globalAffairs) return { kind: "detail" as const, item: globalAffairs };
      throw notFound();
    }
    if (params.section === "academy") {
      const { PUBLIC_ACADEMY_PAGE_BY_KEY } = await import("@/lib/public-academy-content");
      const academy = PUBLIC_ACADEMY_PAGE_BY_KEY.get(key);
      if (academy) return { kind: "detail" as const, item: academy };
      throw notFound();
    }
    if (params.section === "policies") {
      const { PUBLIC_POLICY_PAGE_BY_KEY } = await import("@/lib/public-policy-content");
      const policy = PUBLIC_POLICY_PAGE_BY_KEY.get(key);
      if (policy) return { kind: "detail" as const, item: policy };
      throw notFound();
    }
    const { PUBLIC_DETAIL_PAGE_BY_KEY } = await import("@/lib/public-detail-content");
    const detail = PUBLIC_DETAIL_PAGE_BY_KEY.get(key);
    if (detail) return { kind: "detail" as const, item: detail };
    if (params.section === "business") {
      if (params.articleSlug === "plugins" || params.articleSlug === "partners") {
        const { PUBLIC_ECOSYSTEM_PAGE_BY_KEY } = await import("@/lib/public-ecosystem-content");
        const ecosystem = PUBLIC_ECOSYSTEM_PAGE_BY_KEY.get(key);
        if (ecosystem) return { kind: "detail" as const, item: ecosystem };
      }
      const { PUBLIC_BUSINESS_PAGE_BY_KEY } = await import("@/lib/public-business-content");
      const business = PUBLIC_BUSINESS_PAGE_BY_KEY.get(key);
      if (business) return { kind: "detail" as const, item: business };
    }
    throw notFound();
  },
  head: ({ loaderData: data }) =>
    data?.kind === "website"
      ? websitePageHead(data.item)
      : data?.kind === "review" || data?.kind === "editorial"
        ? {
            meta: [
              { title: `${data.item.title} | KovaGPT` },
              { name: "robots", content: "noindex, nofollow" },
            ],
          }
        : data
          ? {
              meta: [
                { title: `${data.item.title} | KovaGPT` },
                { name: "description", content: data.item.description },
                {
                  name: "robots",
                  content: isPublicIndexableRoute(`/${data.item.section}/${data.item.slug}`)
                    ? "index, follow"
                    : "noindex, follow",
                },
                { property: "og:title", content: data.item.title },
                { property: "og:description", content: data.item.description },
                {
                  property: "og:type",
                  content: data.kind === "publication" ? "article" : "website",
                },
                { property: "og:image", content: "https://kovagpt.com/og/home.jpg" },
              ],
              links: [
                {
                  rel: "canonical",
                  href: `https://kovagpt.com/${data.item.section}/${data.item.slug}`,
                },
              ],
            }
          : {},
  component: Article,
});
function Article() {
  const data = Route.useLoaderData();
  if (data.kind === "website") return <PublicWebsiteArticle item={data.item} />;
  if (data.kind === "review") return <ReviewWorkspace key={data.item.slug} page={data.item} />;
  if (data.kind === "detail")
    return (
      <PublicDetailPageView
        item={data.item}
        cover={data.item.section === "academy" ? <AcademyCover slug={data.item.slug} /> : undefined}
      />
    );
  if (data.kind === "editorial") return <EditorialArticle item={data.item} />;
  const item = data.item;
  return (
    <PublicPageView
      eyebrow={`${item.section.replaceAll("-", " ")} · ${item.publishedAt}`}
      title={item.title}
      summary={item.description}
    >
      {item.body.map((body: string, index: number) => (
        <section key={body} className="rounded-2xl border bg-background p-6">
          <h2 className="font-semibold">{index ? "What this means" : "Overview"}</h2>
          <p className="mt-3 leading-7 text-muted-foreground">{body}</p>
        </section>
      ))}
    </PublicPageView>
  );
}
