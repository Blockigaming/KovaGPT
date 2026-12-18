import { lazy, Suspense, useEffect } from "react";
import { useLocation } from "@tanstack/react-router";
import { platformEvents } from "@/platform/events";
import { watchInstallPrompt } from "@/lib/pwa/install";
import { recordMetric } from "@/platform/observability";
import { optionalLazy } from "@/lib/optional-lazy.mjs";
import { ChatHistoryRuntime, WorkSyncRuntime } from "@/components/SyncRuntimeLoader";
import { useUser } from "@/components/auth/ClerkSafe";
// PWA user-action paths can initialize independently. Sync runtimes instead
// share explicit recovery with their account-bound controls.
const PwaRuntime = optionalLazy(() =>
  import("@/components/PwaRuntime").then((module) => module.PwaRuntime),
);

const DeveloperConsole = import.meta.env.DEV
  ? lazy(() =>
      import("./DeveloperConsole").then((module) => ({ default: module.DeveloperConsole })),
    )
  : null;

export function PlatformRuntime() {
  const location = useLocation();
  const { isSignedIn, isLoaded } = useUser();
  useEffect(watchInstallPrompt, []);
  useEffect(() => {
    if (!isLoaded) return;
    void import("@/lib/operational-analytics").then((module) =>
      module.setOperationalAccount(isSignedIn ? "signed-in" : "signed-out"),
    );
  }, [isLoaded, isSignedIn]);
  useEffect(() => {
    const started = performance.now();
    const frame = requestAnimationFrame(() => {
      recordMetric({
        name: "route.render",
        durationMs: performance.now() - started,
        timestamp: Date.now(),
        metadata: { path: location.pathname },
      });
      platformEvents.publish("platform", "route.viewed", { path: location.pathname });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);
  useEffect(() => {
    const unsubscribe = platformEvents.subscribe((event) => {
      void import("@/lib/operational-analytics").then((module) =>
        module.queueOperationalEvent(event),
      );
    });
    const flush = (keepalive: boolean) => {
      void import("@/lib/operational-analytics").then((module) =>
        module.flushOperationalEvents({ keepalive }),
      );
    };
    const flushOnPageHide = () => flush(true);
    window.addEventListener("pagehide", flushOnPageHide);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", flushOnPageHide);
      flush(false);
    };
  }, []);
  return (
    <>
      <Suspense fallback={null}>
        <ChatHistoryRuntime />
      </Suspense>
      <Suspense fallback={null}>
        <WorkSyncRuntime />
        <PwaRuntime />
      </Suspense>
      {DeveloperConsole ? (
        <Suspense fallback={null}>
          <DeveloperConsole />
        </Suspense>
      ) : null}
    </>
  );
}
