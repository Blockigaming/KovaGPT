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
  // The auth authority dialog already owns the visible home startup shell.
  // Keep the protected subtree neutral until that dialog resolves; otherwise
  // two copies of the startup composer are mounted during initial auth.
  if (!isLoaded && pathname === "/")
    return <div aria-busy="true" className="min-h-dvh bg-background" />;
  const fallback = <RouteLoading pathname={pathname} />;
  if (!isLoaded) return fallback;
  return (
    <Suspense fallback={fallback}>
      <AccountWelcome pending={false} />
    </Suspense>
  );
}
