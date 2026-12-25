import { Building2, Files, FlaskConical, Globe, Target } from "lucide-react";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { isPublicIndexableRoute, PUBLIC_REVIEW_PATHS } from "@/lib/seo-policy.mjs";
import { PUBLIC_WEBSITE_NOINDEX_PATHS } from "@/lib/public-website-paths.mjs";

function blocks(count: number, shape: string) {
  return Array.from({ length: count }, (_, index) => (
    <div key={index} className={`min-w-0 bg-muted motion-safe:animate-pulse ${shape}`} />
  ));
}
const narrow = "kova-tool-page mx-auto w-full max-w-3xl px-4 py-8";
const wide = "kova-tool-page mx-auto w-full max-w-6xl px-4 py-7 sm:px-6";
const cards = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";
const rows = "space-y-3";
const panel = "rounded-2xl border border-border h-64";
const form = "h-10 rounded-lg";

export function PagePlaceholder({ path }: { path: string }) {
  function layout(kind: string, frame: string, content: React.ReactNode) {
    return (
      <div data-loading-layout={kind} className={frame} aria-hidden="true">
        {content}
      </div>
    );
  }
  function tools(title: string, frame: string, grid: string, count: number, shape = panel) {
    return layout(
      title,
      frame,
      <>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <div className={`mt-6 ${grid}`}>{blocks(count, shape)}</div>
      </>,
    );
  }
  if (path === "/files")
    return layout(
      "files",
      "kova-page kova-secondary-page kova-core-page kova-file-directory kova-files-page",
      <>
        <WorkspacePageHeader
          icon={Files}
          title="Files"
          description="Find your files and reuse them across chats and projects."
        />
        <section className="mt-6 space-y-3">{blocks(3, "h-16 rounded-xl")}</section>
      </>,
    );
  if (path === "/goals")
    return layout(
      "goals",
      "kova-page kova-secondary-page kova-goals-page",
      <>
        <WorkspacePageHeader
          icon={Target}
          title="Goals"
          description="Turn long-term objectives into durable, factual progress that Kova can use as authorized context."
        />
        <section className="mt-6 rounded-2xl border bg-card/35 p-4">
          <span className="text-sm font-medium">New goal</span>
          <div className="mt-2 flex gap-2">
            {blocks(1, "flex-1 h-10 rounded-lg")}
            {blocks(1, "w-20 h-10 rounded-full")}
          </div>
        </section>
      </>,
    );
  if (path === "/work")
    return layout(
      "work",
      "kova-page mx-auto w-full max-w-5xl px-4 py-6 sm:px-6",
      <>
        <WorkspacePageHeader
          title="Work"
          description="Plan a task, choose a Project and model, and review actions as Kova works."
        />
        <section className="mt-6 space-y-4 rounded-2xl border p-5">
          {blocks(1, "h-28 rounded-xl")}
          <div className="grid gap-3 sm:grid-cols-2">{blocks(2, form)}</div>
        </section>
      </>,
    );
  if (path === "/sites")
    return layout(
      "sites",
      "kova-tool-page mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6",
      <>
        <WorkspacePageHeader
          icon={Globe}
          title="Sites"
          description="Save versioned site files, then publish privately or share them with others."
        />
        <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
          <div className={rows}>{blocks(3, form)}</div>
          {blocks(1, panel)}
        </div>
      </>,
    );
  if (path === "/prompt-studio")
    return layout(
      "prompt-studio",
      wide,
      <>
        <WorkspacePageHeader
          icon={FlaskConical}
          title="Prompt Studio"
          description="Build reusable prompts with variables, Projects, and Context Packs, then test them in chat."
        />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {blocks(4, "rounded-xl h-20")}
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[.85fr_1.15fr]">{blocks(2, panel)}</div>
      </>,
    );
  if (path === "/organization")
    return layout(
      "organization",
      "kova-tool-page mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6",
      <>
        <WorkspacePageHeader
          icon={Building2}
          title="Organization"
          description="Manage organization members and admin settings."
        />
        {blocks(2, "h-32 rounded-2xl")}
      </>,
    );
  if (path === "/audit-log")
    return layout(
      "activity",
      narrow,
      <>
        <WorkspacePageHeader
          title="Activity"
          description="Recent actions KovaGPT performed on your connected accounts."
        />
        <div className="mt-6 space-y-3">{blocks(4, "rounded-xl h-16")}</div>
      </>,
    );
  if (path === "/brain") return tools("Kova Brain", wide, "grid gap-4 lg:grid-cols-2", 2);
  if (path === "/context-packs")
    return tools(
      "Context Packs",
      "kova-tool-page mx-auto w-full max-w-5xl px-4 py-7 sm:px-6",
      "grid gap-6 lg:grid-cols-[1.15fr_.85fr]",
      2,
    );
  if (path === "/knowledge-graph")
    return tools(
      "Knowledge Graph",
      "kova-tool-page mx-auto w-full max-w-7xl px-4 py-7 sm:px-6",
      "grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]",
      2,
      "h-96 rounded-2xl",
    );
  if (path === "/study")
    return tools("Study", "kova-tool-page mx-auto w-full max-w-3xl p-4 md:p-8", rows, 1);
  if (path === "/trusted-contacts")
    return tools("Trusted contacts", narrow, rows, 3, "rounded-xl h-32");
  if (path === "/share-inbox")
    return tools("Review shared text", "mx-auto max-w-3xl space-y-4 p-6", rows, 1);
  if (path === "/finances")
    return tools(
      "Finances",
      "kova-page kova-secondary-page mx-auto w-full max-w-6xl px-5 py-8",
      cards,
      3,
    );
  if (path === "/kovas")
    return tools("Custom Kovas", wide, "grid gap-4 lg:grid-cols-[16rem_1fr]", 2);
  if (path === "/summary")
    return layout(
      "summary",
      wide,
      <>
        {blocks(1, "h-10 w-64 max-w-full rounded-xl")}
        <div className="mt-6 grid gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
          {blocks(3, panel)}
        </div>
      </>,
    );
  if (path === "/translate" || /^\/translate\/[^/]+$/.test(path))
    return layout(
      "translate",
      wide,
      <>
        {blocks(1, "h-8 w-44 rounded-lg")}
        <div className="mt-4 grid overflow-hidden rounded-xl border border-border bg-background shadow-[var(--shadow-composer)] md:grid-cols-2">
          {blocks(2, "h-56 m-3 rounded-lg")}
        </div>
      </>,
    );
  if (path === "/writing")
    return layout(
      "writing",
      wide,
      <>
        {blocks(1, "mx-auto size-12 rounded-xl")}
        {blocks(1, "mx-auto mt-5 h-10 w-1/2 rounded-lg")}
        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {blocks(6, "h-28 rounded-xl")}
        </div>
      </>,
    );
  if (path === "/write" || /^\/writing\/[^/]+$/.test(path))
    return layout(
      "editor",
      "kova-tool-page mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-8 sm:py-10",
      <>
        {blocks(1, form)}
        {blocks(1, "w-1/2 h-8 rounded-lg")}
        {blocks(4, "rounded h-3")}
      </>,
    );
  if (/^\/projects\/[^/]+\/chat\/[^/]+$/.test(path) || /^\/share\/[^/]+$/.test(path))
    return layout(
      "transcript",
      narrow,
      <>
        {blocks(1, "ml-auto w-2/5 rounded-3xl h-12")}
        {blocks(3, "mt-5 w-4/5 h-3 rounded")}
      </>,
    );
  if (path === "/login" || path === "/signup")
    return layout(
      "account-entry",
      "mx-auto grid max-w-7xl items-center gap-10 px-6 py-16 lg:grid-cols-2",
      <>
        <div className="space-y-5">
          {blocks(1, "h-14 rounded-xl")}
          {blocks(1, "h-6 rounded-xl w-2/3")}
          {blocks(3, "h-12 rounded-full max-w-sm")}
        </div>
        {blocks(1, "aspect-[1485/1059] rounded-2xl")}
      </>,
    );
  if (
    path === "/auth" ||
    path === "/reset-password" ||
    path === "/oauth/consent" ||
    path === "/developers/authorize" ||
    path === "/unsubscribe" ||
    path === "/checkout/return" ||
    path === "/subscribe" ||
    path === "/maps"
  )
    return layout(
      "prompt",
      "mx-auto max-w-md space-y-4 px-6 pt-[20vh]",
      <>
        {blocks(1, "h-8 w-2/3 rounded")}
        {blocks(1, form)}
        {blocks(1, "h-10 w-32 rounded-full")}
      </>,
    );
  if (path === "/inbox")
    return layout(
      "inbox",
      "grid gap-3 p-4 lg:grid-cols-[15rem_1fr]",
      <>
        <div className={rows}>{blocks(5, form)}</div>
        <div className={rows}>{blocks(6, "h-14 rounded-lg")}</div>
      </>,
    );
  if (["/omega", "/admin/kovas", "/developers/connections", "/developers/console"].includes(path))
    return layout(
      "management",
      wide,
      <>
        {blocks(1, "h-8 w-52 rounded-lg")}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {blocks(4, "rounded-2xl h-24")}
        </div>
      </>,
    );
  if (path === "/overview")
    return layout(
      "overview",
      "public-overview mx-auto max-w-7xl px-6 pt-16",
      <>
        {blocks(1, "mx-auto w-3/4 h-20 rounded-xl")}
        {blocks(1, "mx-auto my-8 w-44 h-12 rounded-full")}
        {blocks(1, "w-full h-96 rounded-3xl")}
      </>,
    );
  if (
    path === "/privacy" ||
    path === "/terms" ||
    path === "/refund" ||
    (path.startsWith("/policies/") && isPublicIndexableRoute(path))
  )
    return layout(
      "legal",
      "mx-auto max-w-4xl space-y-6 px-6 py-16",
      <>
        {blocks(1, "h-14 w-2/3 rounded-xl")}
        {blocks(1, "w-44 h-4 rounded")}
        {blocks(6, "h-4 rounded")}
      </>,
    );
  if (path === "/pricing")
    return layout(
      "pricing",
      "mx-auto max-w-7xl px-4 py-16",
      <>
        {blocks(1, "mx-auto w-1/2 h-12 rounded-xl")}
        {blocks(1, "mx-auto w-48 h-10 rounded-full my-8")}
        <div className={cards}>{blocks(3, "h-96 rounded-3xl")}</div>
      </>,
    );
  if (path === "/help")
    return layout(
      "help",
      "mx-auto max-w-5xl px-6 py-16",
      <>
        {blocks(1, "mx-auto h-12 w-2/3 rounded-xl")}
        {blocks(1, "mx-auto max-w-xl my-8 h-14 rounded-full")}
        <div className={cards}>{blocks(6, "rounded-xl h-32")}</div>
      </>,
    );
  if (path === "/status")
    return layout(
      "status",
      "mx-auto max-w-4xl space-y-5 px-6 py-16",
      <>
        {blocks(1, "w-1/2 h-10 rounded-xl")}
        {blocks(1, "h-24 rounded-xl")}
        {blocks(4, "h-12 rounded-lg")}
      </>,
    );
  if (
    path === "/connect" ||
    isPublicIndexableRoute(path) ||
    PUBLIC_REVIEW_PATHS.includes(path) ||
    PUBLIC_WEBSITE_NOINDEX_PATHS.includes(path)
  )
    return layout(
      "editorial",
      "public-editorial-intro-inner relative mx-auto max-w-7xl space-y-6 px-4 py-16 sm:px-6 sm:py-24",
      <>
        {blocks(1, "h-5 w-32 rounded")}
        {blocks(1, "h-14 sm:h-20 w-3/4 rounded-xl")}
        {blocks(2, "h-5 w-2/3 rounded")}
      </>,
    );
  return <div aria-hidden="true" className="min-h-dvh w-full bg-background" />;
}
