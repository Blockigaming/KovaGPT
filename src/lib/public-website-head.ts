import type { WebsitePage } from "./public-website-catalog.mjs";

export function websitePageHead(item: WebsitePage) {
  return {
    meta: [
      { title: `${item.title} | KovaGPT` },
      { name: "description", content: item.description },
      { name: "robots", content: item.indexable ? "index, follow" : "noindex, follow" },
      { property: "og:title", content: `${item.title} | KovaGPT` },
      { property: "og:description", content: item.description },
      { property: "og:url", content: `https://kovagpt.com${item.path}` },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://kovagpt.com/og/home.jpg" },
    ],
    links: [{ rel: "canonical", href: `https://kovagpt.com${item.path}` }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: item.title,
          description: item.description,
          url: `https://kovagpt.com${item.path}`,
        }),
      },
    ],
  };
}
