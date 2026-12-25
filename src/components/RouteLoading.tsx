import { useRouterState } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { PanelLeft } from "lucide-react";
import { HomeChatStartup, WorkspaceStartupSidebar } from "@/components/HomeChatStartup";
import { ContactSupportLoading } from "@/components/public/ContactSupportLoading";
import { PublicShell } from "@/components/public/PublicShell";
import { DestinationLoadingBody } from "@/components/DestinationLoading";
import { useUser } from "@/components/auth/ClerkSafe";
import { normalizeAppAccessPathname, requiresAppAccount } from "@/lib/app-access-policy.mjs";
import { publicLoadingLayout } from "@/lib/public-loading-policy.mjs";

const AppShell = lazy(() =>
  import("@/components/AppShell").then((module) => ({ default: module.AppShell })),
);

const destinationTitles: Record<string, string> = {
  library: "Library",
  projects: "Projects",
  apps: "Connections",
  "scheduled-tasks": "Scheduled tasks",
  memory: "Memory",
  notifications: "Notifications",
  maps: "Maps",
  settings: "Settings",
  files: "Files",
  goals: "Goals",
  work: "Work",
  sites: "Sites",
  organization: "Organization",
  "prompt-studio": "Prompt Studio",
  "audit-log": "Activity",
  study: "Study",
  brain: "Kova Brain",
  translate: "Translate",
  writing: "Writing",
  write: "Writing editor",
  inbox: "Inbox",
  finances: "Finances",
  summary: "Summary",
};

export function RouteLoading({
  pathname: requestedPath,
  search: requestedSearch,
}: {
  pathname?: string;
  search?: string;
}) {
  const routerPath = useRouterState({ select: (state) => state.location.pathname });
  const routerSearch = useRouterState({ select: (state) => state.location.searchStr });
  const pathname = requestedPath ?? routerPath;
  const search = requestedSearch ?? (pathname === routerPath ? routerSearch : "");
  const destinationPath = normalizeAppAccessPathname(pathname) ?? pathname;
  const { isLoaded, isSignedIn } = useUser();
  if (destinationPath === "/" || destinationPath === "/images") {
    return (
      <main id="main-content" aria-busy="true" data-kova-home-route-loading>
        <p role="status" className="sr-only">
          Loading KovaGPT…
        </p>
        <HomeChatStartup />
      </main>
    );
  }
  if (destinationPath === "/contact-support") return <ContactSupportLoading />;
  const section = destinationPath.split("/")[1];
  const title = destinationTitles[section] ?? "KovaGPT";
  const privateDestination =
    requiresAppAccount(pathname) || destinationPath === "/inbox" || destinationPath === "/finances";
  const body = (
    <div
      className="kova-destination-loading"
      data-kova-loading-destination={pathname}
      aria-busy="true"
    >
      <p role="status" className="sr-only">
        Loading {title}…
      </p>
      <div inert aria-hidden="true">
        <DestinationLoadingBody pathname={destinationPath} search={search} />
      </div>
    </div>
  );
  if (!privateDestination) {
    const publicLayout = publicLoadingLayout(pathname);
    if (publicLayout) {
      return (
        <div
          data-kova-loading-destination={pathname}
          data-kova-public-loading-layout={publicLayout}
          aria-busy="true"
        >
          <p role="status" className="sr-only">
            Loading page…
          </p>
          <div inert aria-hidden="true">
            <PublicShell decorativeMotion={false}>
              <main
                id="main-content"
                className={`${publicLayout === "overview" ? "public-overview " : ""}min-h-[calc(100dvh-4rem)] flex-1`}
              >
                <DestinationLoadingBody pathname={destinationPath} search={search} />
              </main>
            </PublicShell>
          </div>
        </div>
      );
    }
    return body;
  }
  const pendingShell = (
    <div
      className="kova-app-shell kova-phone-workspace kova-startup-shell relative flex h-[100dvh] w-full overflow-hidden bg-[var(--surface-workspace)] text-foreground"
      data-ui="modern"
    >
      <div inert aria-hidden="true" className="contents">
        <WorkspaceStartupSidebar privateWorkspace />
      </div>
      <div className="kova-app-content kova-startup-workspace flex-1 min-w-0 flex flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        <header
          className="kova-topbar sticky top-0 z-30 shrink-0 lg:hidden"
          inert
          aria-hidden="true"
        >
          <div className="kova-topbar-inner grid min-h-14 grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-1 px-2 pb-1">
            <span className="grid size-11 place-items-center">
              <PanelLeft className="size-5" />
            </span>
            <div className="flex min-w-0 items-center justify-start gap-1 pl-1">
              <span className="spec400-mobile-page-title min-w-0 truncate text-sm font-medium">
                KovaGPT
              </span>
            </div>
            <div className="kova-mobile-home-actions flex items-center justify-end gap-0.5" />
          </div>
        </header>
        {body}
      </div>
    </div>
  );
  if (isLoaded && isSignedIn)
    return (
      <Suspense fallback={pendingShell}>
        <AppShell hideUtilities utilitiesInHeader>
          {body}
        </AppShell>
      </Suspense>
    );
  return pendingShell;
}
