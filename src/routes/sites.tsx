import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { RouteLoading } from "@/components/RouteLoading";
const SitesPage = lazy(() => import("@/components/SitesPage"));
export const Route = createFileRoute("/sites")({
  head: () => ({ meta: [{ title: "KovaGPT Sites" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    // The page code loads on demand: show the usual page skeleton, not bare text in the corner.
    <Suspense fallback={<RouteLoading pathname="/sites" />}>
      <SitesPage />
    </Suspense>
  ),
});
