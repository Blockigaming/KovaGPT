import { useRouterState } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { PanelLeft } from "lucide-react";
import { HomeChatStartup, WorkspaceStartupSidebar } from "@/components/HomeChatStartup";
import { ContactSupportLoading } from "@/components/public/ContactSupportLoading";
import { DestinationLoadingBody } from "@/components/DestinationLoading";
import { useUser } from "@/components/auth/ClerkSafe";
import { requiresAppAccount } from "@/lib/app-access-policy.mjs";

const AppShell = lazy(() =>
  import("@/components/AppShell").then((module) => ({ default: module.AppShell })),
);

const destinationTitles: Record<string, string> = {
  library: "Library",
  projects: "Projects",
  apps: "Connections",
  "scheduled-tasks": "Scheduled tasks",
  memory: "Memory",
  images: "Images",
  notifications: "Notifications",
  maps: "Maps",
  settings: "Settings",
};

export function RouteLoading({ pathname: requestedPath }: { pathname?: string }) {
  const routerPath = useRouterState({ select: (state) => state.location.pathname });
  const pathname = requestedPath ?? routerPath;
  const { isLoaded, isSignedIn } = useUser();
  if (pathname === "/") {
    return (
      <main id="main-content" aria-busy="true" data-kova-home-route-loading>
        <p role="status" className="sr-only">
          Loading KovaGPT…
        </p>
        <HomeChatStartup />
      </main>
    );
  }
  if (pathname === "/contact-support") return <ContactSupportLoading />;
  const section = pathname.split("/")[1];
  const title = destinationTitles[section] ?? "KovaGPT";
  const privateDestination = requiresAppAccount(pathname) || pathname === "/inbox";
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
        <DestinationLoadingBody pathname={pathname} />
      </div>
    </div>
  );
  if (!privateDestination) return body;
  const pendingShell = (
    <div
      className="kova-assistant kova-home-startup kova-startup-shell flex h-dvh w-full overflow-hidden bg-background"
      data-ui="modern"
    >
      <div inert aria-hidden="true" className="contents">
        <WorkspaceStartupSidebar />
      </div>
      <div className="kova-chat-main kova-startup-workspace flex min-w-0 flex-1 flex-col bg-background">
        <div
          className="kova-topbar kova-startup-mobile-header shrink-0 lg:hidden"
          aria-hidden="true"
        >
          <div className="kova-topbar-inner flex items-center gap-2 px-2 pb-1">
            <span className="grid size-11 place-items-center">
              <PanelLeft className="size-5" />
            </span>
            <span className="spec400-mobile-page-title pl-1">{title}</span>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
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
