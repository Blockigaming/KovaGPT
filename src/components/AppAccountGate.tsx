import { lazy, Suspense, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useUser } from "@/components/auth/ClerkSafe";
import { requiresAppAccount } from "@/lib/app-access-policy.mjs";
import { RouteLoading } from "@/components/RouteLoading";

const AccountWelcome = lazy(() => import("./AccountWelcome"));
export function AppAccountGate({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { isLoaded, isSignedIn } = useUser();
  if (!requiresAppAccount(pathname) || (isLoaded && isSignedIn)) return children;
  // The account dialog already renders the destination while authentication is pending.
  if (!isLoaded) return <div aria-busy="true" className="min-h-dvh bg-background" />;
  const fallback = <RouteLoading pathname={pathname} />;
  return (
    <Suspense fallback={fallback}>
      <AccountWelcome pending={false} />
    </Suspense>
  );
}
