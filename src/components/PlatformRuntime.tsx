import { lazy, Suspense, useEffect } from "react";
import { useLocation } from "@tanstack/react-router";
import { platformEvents } from "@/platform/events";
import { watchInstallPrompt } from "@/lib/pwa/install";
import { recordMetric } from "@/platform/observability";
import { optionalLazy } from "@/lib/optional-lazy.mjs";
// Background parts on every page: if one's file fails to load, the page carries on without it.
const WorkSyncRuntime = optionalLazy(() =>
  import("@/components/WorkSyncStatus").then((module) => module.WorkSyncRuntime),
);
const PwaRuntime = optionalLazy(() =>
  import("@/components/PwaRuntime").then((module) => module.PwaRuntime),
);
const ChatHistoryRuntime = optionalLazy(() =>
  import("./ChatHistorySync").then((module) => module.ChatHistorySyncRuntime),
);

const DeveloperConsole = import.meta.env.DEV
  ? lazy(() =>
      import("./DeveloperConsole").then((module) => ({ default: module.DeveloperConsole })),
    )
  : null;

export function PlatformRuntime() {
  const location = useLocation();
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
    const unsubscribe = platformEvents.subscribe((event) => {
      void import("@/lib/operational-analytics").then((module) =>
        module.queueOperationalEvent(event),
      );
    });
    const flush = () => {
      void import("@/lib/operational-analytics").then((module) => module.flushOperationalEvents());
    };
    window.addEventListener("pagehide", flush);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", flush);
      flush();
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
