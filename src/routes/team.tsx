import { createFileRoute } from "@tanstack/react-router";
import { TeamPage } from "@/components/TeamWorkspacePage";

export const Route = createFileRoute("/team")({
  head: () => ({ meta: [{ title: "KovaGPT Business" }, { name: "robots", content: "noindex" }] }),
  component: TeamPage,
});
