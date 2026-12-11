import { createFileRoute } from "@tanstack/react-router";
import { ModelsPage } from "@/components/public/ModelsPage";

export const Route = createFileRoute("/modes")({
  head: () => ({
    meta: [
      { title: "KovaGPT Models and Modes" },
      {
        name: "description",
        content: "Explore all seven KovaGPT models and their response configurations.",
      },
      { property: "og:title", content: "KovaGPT Models and Modes" },
      {
        property: "og:description",
        content: "Explore each model and its response configurations.",
      },
      { property: "og:url", content: "https://kovagpt.com/modes" },
      { property: "og:image", content: "https://kovagpt.com/og/modes.jpg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "KovaGPT Models and Modes" },
      {
        name: "twitter:description",
        content: "Explore each model and its response configurations.",
      },
      { name: "twitter:image", content: "https://kovagpt.com/og/modes.jpg" },
    ],
    links: [{ rel: "canonical", href: "https://kovagpt.com/modes" }],
  }),
  component: ModelsPage,
});
