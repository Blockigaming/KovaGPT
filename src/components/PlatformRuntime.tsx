import { lazy, Suspense, useEffect, useState } from "react";
import { afterFirstPaint } from "@/lib/after-first-paint.mjs";
import { useUser } from "@/components/auth/ClerkSafe";
import { useLocation } from "@tanstack/react-router";
import { platformEvents } from "@/platform/events";
import { watchInstallPrompt } from "@/lib/pwa/install";
import { recordMetric } from "@/platform/observability";
import { optionalLazy } from "@/lib/optional-lazy.mjs";
import { ChatHistoryRuntime, WorkSyncRuntime } from "@/components/SyncRuntimeLoader";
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
  const [secondaryReady, setSecondaryReady] = useState(false);
  useEffect(() => afterFirstPaint(window, () => setSecondaryReady(true)), []);
  const { isLoaded, user } = useUser();
  const analyticsOwner = isLoaded ? user?.id : undefined;
  useEffect(watchInstallPrompt, []);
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
    // The operational event endpoint requires an authenticated owner.
    if (!analyticsOwner) return;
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
  }, [analyticsOwner]);
  return (
    <>
      <Suspense fallback={null}>
        <ChatHistoryRuntime />
      </Suspense>
      <Suspense fallback={null}>
        <WorkSyncRuntime />
        {secondaryReady ? <PwaRuntime /> : null}
      </Suspense>
      {DeveloperConsole ? (
        <Suspense fallback={null}>
          <DeveloperConsole />
        </Suspense>
      ) : null}
    </>
  );
}
