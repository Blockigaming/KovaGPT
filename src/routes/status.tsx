import "./status.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { useEffect, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import { checkApplicationHealth, type ApplicationHealth } from "@/lib/public-status.mjs";

export const Route = createFileRoute("/status")({
  head: () => ({
    meta: [
      { title: "KovaGPT Service Status" },
      {
        name: "description",
        content: "Check KovaGPT's current application health and find support for service issues.",
      },
      { property: "og:title", content: "KovaGPT Service Status" },
      { property: "og:url", content: "https://kovagpt.com/status" },
    ],
    links: [
      { rel: "canonical", href: "https://kovagpt.com/status" },
      {
        rel: "preload",
        href: "/fonts/dm-sans-variable.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
    ],
  }),
  component: ServiceStatusPage,
});

function ServiceStatusPage() {
  const [request, setRequest] = useState(0);
  const [health, setHealth] = useState<ApplicationHealth | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void checkApplicationHealth(fetch, controller.signal).then((result) => {
      if (!controller.signal.aborted) setHealth(result);
    });
    return () => controller.abort();
  }, [request]);

  const checking = health === null;
  const responding = health?.state === "responding";
  const summary = checking
    ? "Checking application health"
    : responding
      ? "Application server responding"
      : "Unable to verify application health";
  const detail = checking
    ? "Waiting for a response from the KovaGPT health endpoint."
    : responding
      ? "The application server returned a valid health response."
      : (health?.detail ?? "Try checking again or contact support.");
  const Icon = checking ? Activity : responding ? CheckCircle2 : CircleAlert;

  return (
    <PublicShell fullWidthHeader decorativeMotion={false}>
      <main
        id="main-content"
        tabIndex={-1}
        className="kova-service-status mx-auto w-full max-w-4xl flex-1 px-5 pb-20 pt-6 sm:px-8 sm:pt-10"
      >
        <nav aria-label="Breadcrumb" className="flex items-center justify-between gap-3 text-sm">
          <Link to="/help" className="kova-status-link">
            <ArrowLeft aria-hidden="true" className="size-4" /> Help Center
          </Link>
          <Link to="/contact-support" className="kova-status-link">
            Contact support <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </nav>
        <header className="mx-auto mb-10 mt-10 max-w-2xl text-center sm:mb-12 sm:mt-16">
          <h1 className="kova-status-heading mb-4">KovaGPT Service Status</h1>
          <p className="text-muted-foreground">
            Check the current application response and find help with service issues.
          </p>
        </header>
        <section aria-label="Current application status" className="kova-status-panel">
          <div className="kova-status-summary" data-state={health?.state ?? "checking"}>
            <div className="kova-status-indicator" aria-hidden="true">
              <Icon className="size-6" />
            </div>
            <div className="min-w-0 flex-1" role="status" aria-live="polite">
              <h2 className="text-lg font-semibold sm:text-xl">{summary}</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{detail}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {health ? (
                  <>
                    Last checked{" "}
                    <time dateTime={health.checkedAt}>
                      {new Date(health.checkedAt).toLocaleString()}
                    </time>
                  </>
                ) : (
                  "Checking now..."
                )}
              </p>
            </div>
            <button
              type="button"
              className="kova-status-action kova-status-primary"
              disabled={checking}
              onClick={() => {
                setHealth(null);
                setRequest((value) => value + 1);
              }}
            >
              <RefreshCw aria-hidden="true" className="size-4" /> Check again
            </button>
          </div>
          <div className="kova-status-service">
            <div className="min-w-0">
              <h3 className="font-medium">KovaGPT web application</h3>
              <p className="mt-1 text-sm text-muted-foreground">Live application health endpoint</p>
            </div>
            <span className="kova-status-service-label" data-state={health?.state ?? "checking"}>
              <span aria-hidden="true" className="kova-status-dot" />
              {checking ? "Checking" : responding ? "Responding" : "Not verified"}
            </span>
          </div>
          <div className="kova-status-service">
            <div className="min-w-0">
              <h3 className="font-medium">AI providers and connected services</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Independent availability is not measured by this check.
              </p>
            </div>
            <span className="kova-status-service-label">
              <span aria-hidden="true" className="kova-status-dot" /> Not monitored
            </span>
          </div>
          <div className="border-t border-border px-5 py-4 sm:px-6">
            <a href="/api/health" className="kova-status-link">
              Open health endpoint <ExternalLink aria-hidden="true" className="size-4" />
            </a>
          </div>
        </section>
        <section aria-labelledby="incidents-heading" className="mt-10">
          <h2 id="incidents-heading" className="mb-4 text-xl font-semibold">
            Incident history
          </h2>
          <div className="kova-status-panel p-5 sm:p-6">
            <h3 className="font-medium">Incident monitoring is not connected</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Historical uptime and incident records are not available on this page. A successful
              application check does not rule out an issue with an individual feature or provider.
            </p>
          </div>
        </section>
        <section
          aria-labelledby="support-heading"
          className="kova-status-panel mt-8 flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
        >
          <div className="min-w-0">
            <h2 id="support-heading" className="text-lg font-semibold">
              Still experiencing an issue?
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Include the affected page, time and action you were attempting when contacting
              support.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link to="/help" className="kova-status-action">
              Help Center
            </Link>
            <Link to="/contact-support" className="kova-status-action kova-status-primary">
              Contact support <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
