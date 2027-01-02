import { lazy, Suspense, useEffect, useState } from "react";
import { afterFirstPaint } from "@/lib/after-first-paint.mjs";
import { useUser } from "@/components/auth/ClerkSafe";
import { useLocation } from "@tanstack/react-router";
import type { createOperationalAnalytics } from "@/lib/operational-analytics";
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
    if (!analyticsOwner) return;
    // Keep the lazy import and its pending batch scoped to this subscription.
    let active = true;
    let batch: ReturnType<typeof createOperationalAnalytics> | undefined;
    const unsubscribe = platformEvents.subscribe((event) => {
      void import("@/lib/operational-analytics")
        .then(({ createOperationalAnalytics }) => {
          if (!active) return;
          batch ??= createOperationalAnalytics(analyticsOwner);
          batch.queueOperationalEvent(event);
        })
        .catch(() => {
          // Optional telemetry must not interrupt the application.
        });
    });
    return () => {
      active = false;
      unsubscribe();
      batch?.dispose();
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
