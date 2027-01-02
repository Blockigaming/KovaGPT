import { PagePlaceholder } from "@/components/PagePlaceholder";
import {
  Folder,
  FolderKanban,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
  ArrowRight,
  CheckCheck,
  Star,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Heart,
  Link2,
  MessageCircle,
  Settings,
  ChevronRight,
  FileText,
  Plug,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useUser } from "@/components/auth/ClerkSafe";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { MemoryPageLayout, MemorySummaryLoading } from "@/components/MemoryPageLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DirectoryViewToggle } from "@/components/DirectoryViewToggle";
import { SkeletonLine } from "@/components/states";
import { safeBrowserStorage, principalScopedStorageKey } from "@/lib/principal-browser-storage.mjs";
import {
  PROJECT_LIST_STORAGE_BASE,
  parseProjectDirectoryPreferences,
  PLUGIN_LIST_STORAGE_BASE,
  parsePluginListPreferences,
} from "@/lib/management-list-preferences.mjs";
import { MASTER_PLUGIN_REVIEW_CATALOG, getPluginReview } from "@/lib/plugin-review-catalog";
import { getConnectionColors } from "@/lib/connection-colors";
import { getConnectorPageProfile } from "@/lib/connector-page-profiles";
import "@/styles/file-directories.css";
import "@/styles/spec400-management.css";
import "@/styles/project-directory.css";
import "@/styles/spec400-plugins.css";
import "@/styles/images-collection.css";
import "@/styles/destination-loading.css";

type View = "list" | "grid";
export function ProjectDirectoryLoadingRows({ view }: { view: View }) {
  return (
    <section
      role="status"
      aria-labelledby="projects-loading-title"
      className="kova-file-collection kova-project-directory-collection"
    >
      <h2 id="projects-loading-title" className="sr-only">
        Loading projects
      </h2>
      <div className="kova-file-section-heading" aria-hidden="true">
        <SkeletonLine className="w-24" />
        <span>
          <SkeletonLine className="w-16" />
        </span>
      </div>
      {view === "list" && (
        <div
          className="kova-project-list-heading kova-project-directory-columns"
          aria-hidden="true"
        >
          <span>Name</span>
          <span>Access</span>
          <span>Last modified</span>
        </div>
      )}
      <div
        className={
          view === "list" ? "kova-list kova-project-file-list" : "kova-grid kova-file-grid"
        }
        aria-hidden="true"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className={
              view === "list"
                ? "kova-row kova-directory-row kova-project-file kova-project-file-row spec400-project-skeleton-row"
                : "kova-card kova-project-file"
            }
          >
            <div className="kova-project-file-link spec400-project-skeleton-content">
              <span className="kova-project-folder-icon" aria-hidden="true">
                <Folder />
              </span>
              <div className="kova-project-file-summary">
                <SkeletonLine className="w-1/2" />
                <SkeletonLine className="mt-2 w-4/5" />
              </div>
              <div className="kova-project-file-stats">
                <SkeletonLine className="w-2/3" />
              </div>
              <div className="kova-project-file-date">
                <SkeletonLine className="w-1/3" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
export function LibraryLoadingRows({ view }: { view: View }) {
  return (
    <section role="status" aria-labelledby="library-loading-title" className="kova-file-collection">
      <h2 id="library-loading-title" className="sr-only">
        Loading Library
      </h2>
      <div className="kova-file-section-heading" aria-hidden="true">
        <h2>Saved items</h2>
        <span>
          <SkeletonLine className="w-16" />
        </span>
      </div>
      <ul
        className={view === "list" ? "kova-list kova-file-list" : "kova-grid kova-file-grid"}
        aria-hidden="true"
      >
        {Array.from({ length: 6 }).map((_, index) => (
          <li
            key={index}
            className={view === "list" ? "kova-row kova-file-row" : "kova-card kova-file-card"}
          >
            {view === "list" ? (
              <>
                <span className="kova-file-type-icon">
                  <SkeletonLine className="size-6" />
                </span>
                <div className="kova-file-row-name py-2">
                  <SkeletonLine className="w-2/5" />
                  <SkeletonLine className="mt-2 w-3/5" />
                </div>
                <span className="kova-loading-bar size-5 rounded-md" />
              </>
            ) : (
              <>
                <div className="kova-file-open">
                  <span className="kova-file-preview">
                    <SkeletonLine className="h-full w-full" />
                  </span>
                  <span className="kova-file-title-line">
                    <SkeletonLine className="w-3/5" />
                  </span>
                </div>
                <div className="kova-file-card-footer">
                  <SkeletonLine className="w-2/3" />
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
function SearchPlaceholder({ label }: { label: string }) {
  return (
    <div className="kova-directory-search kova-directory-search-with-icon relative min-w-0 flex-1">
      <Search
        className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input readOnly tabIndex={-1} placeholder={label} className="h-11 pl-9" />
    </div>
  );
}
function ProjectsLoading({ view }: { view: View }) {
  return (
    <main
      id="main-content"
      className="kova-page kova-secondary-page kova-core-page kova-directory kova-file-directory kova-projects-page kova-project-directory spec400-management spec400-projects pb-24 lg:pb-8"
      data-project-view={view}
    >
      <WorkspacePageHeader
        icon={FolderKanban}
        title="Projects"
        titleId="projects-title"
        description="Keep related chats, files, and instructions together."
        actions={
          <Button className="kova-project-create" tabIndex={-1}>
            <Plus className="h-4 w-4" />
            New project
          </Button>
        }
      />
      <div className="kova-project-file-browser kova-project-directory-tools">
        <div className="kova-toolbar kova-file-toolbar kova-project-directory-search">
          <SearchPlaceholder label="Search projects" />
        </div>
        <div className="kova-project-directory-toolbar">
          <div className="kova-file-filters kova-project-filters">
            {["All projects", "My projects", "Shared with me"].map((label, i) => (
              <button
                key={label}
                type="button"
                tabIndex={-1}
                aria-pressed={i === 0}
                className={
                  "flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium " +
                  (i === 0
                    ? "bg-[var(--surface-selected)] text-foreground"
                    : "text-muted-foreground")
                }
              >
                {label}
              </button>
            ))}
          </div>
          <div className="kova-project-directory-display-options">
            <Select>
              <SelectTrigger tabIndex={-1} className="kova-project-sort">
                <span>Last opened (this device)</span>
              </SelectTrigger>
            </Select>
            <DirectoryViewToggle view={view} label="Projects view" />
          </div>
        </div>
      </div>
      <ProjectDirectoryLoadingRows view={view} />
    </main>
  );
}
function LibraryLoading({ view }: { view: View }) {
  return (
    <main
      id="main-content"
      className="kova-page kova-secondary-page kova-core-page kova-directory kova-file-directory kova-library-page spec400-management spec400-library"
    >
      <WorkspacePageHeader
        title="Library"
        titleId="library-title"
        description="Your uploaded files and saved creations."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              tabIndex={-1}
              className="kova-directory-refresh rounded-full"
            >
              <RefreshCw aria-hidden="true" />
              <span>Refresh</span>
            </Button>
            <Button className="spec400-library-upload" tabIndex={-1}>
              <Upload aria-hidden="true" />
              <span>Upload</span>
            </Button>
          </>
        }
      />
      <section className="kova-toolbar kova-file-toolbar">
        <SearchPlaceholder label="Search Library" />
        <Button variant="outline" className="spec400-library-filter-trigger" tabIndex={-1}>
          <SlidersHorizontal />
          Filters
        </Button>
        <div className="spec400-library-display-controls">
          <Button variant="outline" size="icon" className="shrink-0 rounded-full" tabIndex={-1}>
            <Star className="h-4 w-4" />
          </Button>
          <Select>
            <SelectTrigger className="kova-library-sort min-h-11" tabIndex={-1}>
              <span>Date saved, newest first</span>
            </SelectTrigger>
          </Select>
          <DirectoryViewToggle view={view} label="Library view" gridFirst />
        </div>
      </section>
      <div className="kova-file-filters">
        {["All", "Uploads", "Documents", "Images", "Code"].map((label, i) => (
          <button
            key={label}
            type="button"
            tabIndex={-1}
            aria-pressed={i === 0}
            className={
              "flex min-h-11 items-center shrink-0 rounded-full px-4 text-sm font-medium " +
              (i === 0 ? "bg-[var(--surface-selected)] text-foreground" : "text-muted-foreground")
            }
          >
            {label}
          </button>
        ))}
      </div>
      <LibraryLoadingRows view={view} />
    </main>
  );
}
const connectionCategories = [
  ...new Set(MASTER_PLUGIN_REVIEW_CATALOG.map(({ connector }) => connector.category)),
].sort();
const pendingControl = "disabled:opacity-100";

function ConnectionLoadingRows({
  count,
  singleColumn = false,
}: {
  count: number;
  singleColumn?: boolean;
}) {
  return (
    <ul
      className="spec400-plugin-grid kova-directory-rows"
      data-single-column={singleColumn || undefined}
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="spec400-plugin-card">
          <div className="spec400-plugin-card-heading">
            <span className="spec400-plugin-logo" style={{ background: "var(--muted)" }} />
            <div className="min-w-0 flex-1">
              <h3>
                <span className="kova-skeleton inline-block h-3 w-28 max-w-full rounded bg-muted" />
              </h3>
              <p className="spec400-plugin-purpose">
                <span className="kova-skeleton block h-3 w-4/5 rounded bg-muted" />
              </p>
            </div>
          </div>
          <div className="spec400-plugin-card-footer">
            <Button
              variant="outline"
              disabled
              className={`spec400-plugin-card-action ${pendingControl}`}
              data-connection-action="checking"
            >
              Checking…
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ConnectionGroupLoading({ group }: { group: "health" | "finances" }) {
  const health = group === "health";
  const Container = health ? "section" : "div";
  return (
    <Container
      className={
        health
          ? "kova-health-dashboard mx-auto w-full max-w-[680px] space-y-10 py-8 sm:space-y-14 sm:py-14"
          : "kova-finance-preview mx-auto w-full max-w-[680px] space-y-14 py-8 sm:py-14"
      }
      aria-label={`Loading ${group}`}
    >
      <header className="flex flex-col items-center gap-4 text-center">
        <span className="grid size-14 place-items-center rounded-full border border-border bg-card">
          {health ? (
            <Heart className="size-6 text-rose-500" aria-hidden="true" />
          ) : (
            <span aria-hidden="true" className="text-2xl font-semibold text-emerald-500">
              $
            </span>
          )}
        </span>
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
          A new way to manage your {health ? "health" : "finances"}
        </h2>
        <p
          className={`max-w-lg text-sm text-muted-foreground sm:text-base${health ? "" : " leading-relaxed"}`}
        >
          {health
            ? "See your activity, sleep, and heart trends in one place."
            : "See how Kova can help you make sense of spending, subscriptions, balances, and investments."}
        </p>
        {health && (
          <Button disabled className={`rounded-full ${pendingControl}`}>
            Connect Health
          </Button>
        )}
      </header>
      <section className="space-y-4" aria-label={health ? "Health trends" : "Spending"}>
        <div className="border-b border-border pb-3">
          <h3 className="font-semibold">{health ? "Health trends" : "Spending"}</h3>
          <p className="text-xs text-muted-foreground">
            Loading {health ? "health trends" : "bank connections"}…
          </p>
        </div>
        {health ? (
          <div className="min-w-0 space-y-4 sm:space-y-6" aria-hidden="true">
            <Tabs value="Activity">
              <TabsList
                className="spec400-plugin-tabs kova-health-selector"
                aria-label="Metric categories"
              >
                {["Activity", "Sleep", "Vitals"].map((label) => (
                  <TabsTrigger key={label} value={label} disabled className={pendingControl}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <div className="rounded-2xl bg-card px-4 py-3 sm:px-5">
              <SkeletonLine className="w-24" />
              <div className="my-4 h-2 rounded bg-muted" />
              <SkeletonLine className="w-16" />
            </div>
            <div className="h-64 rounded-2xl bg-card p-4">
              <SkeletonLine className="w-32" />
            </div>
          </div>
        ) : (
          <div aria-hidden="true">
            <div className="my-4 h-10 rounded bg-muted" />
            <div className="space-y-4">
              {Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="flex min-h-11 items-center justify-between gap-3">
                  <SkeletonLine className="w-2/5" />
                  <SkeletonLine className="w-16" />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </Container>
  );
}

export function ConnectionsLoadingDirectory({ search = "" }: { search?: string }) {
  const { isLoaded, user } = useUser();
  // Read only the validated owner's display preferences, never cached account/provider records.
  const key =
    isLoaded && user?.id ? principalScopedStorageKey(PLUGIN_LIST_STORAGE_BASE, user.id) : null;
  let savedPreferences: string | null = null;
  if (key) {
    try {
      savedPreferences = safeBrowserStorage("sessionStorage")?.getItem(key) ?? null;
    } catch {
      // Optional display preferences must never prevent the pending page from rendering.
    }
  }
  const preferences = parsePluginListPreferences(savedPreferences, connectionCategories);
  const params = new URLSearchParams(search);
  const group =
    params.has("oauth_state_id") || params.get("connection_view") === "finances"
      ? "finances"
      : params.get("connection_view") === "health" ||
          ["oura", "whoop"].includes(params.get("integration_connected") ?? "")
        ? "health"
        : null;
  const selected = group ?? preferences.connectionFilter;
  const browsing =
    selected === "all" && !preferences.query.trim() && preferences.category === "all";
  return (
    <Tabs
      value={selected}
      className="spec400-plugin-directory"
      data-kova-connections-pending-view={selected}
    >
      <TabsList className="spec400-plugin-tabs" aria-label="Connections">
        {["All", "Connected", "Health", "Finances"].map((label) => (
          <TabsTrigger key={label} value={label.toLowerCase()} disabled className={pendingControl}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {!group && (
        <div className="spec400-plugin-filters">
          <label className="spec400-plugin-search">
            <span className="sr-only">Search connections</span>
            <Search aria-hidden="true" />
            <Input
              readOnly
              tabIndex={-1}
              value={preferences.query}
              placeholder="Search connections"
            />
          </label>
          {preferences.category !== "all" && (
            <Button variant="outline" disabled className={pendingControl}>
              {preferences.category} · Clear category
            </Button>
          )}
        </div>
      )}
      <TabsContent
        value={selected}
        className={group ? "spec400-connection-group" : "spec400-plugin-results"}
      >
        {group ? (
          <ConnectionGroupLoading group={group} />
        ) : (
          <>
            {browsing && (
              <section className="spec400-plugin-status-group" data-kova-pending-section="featured">
                <h2>Featured connections</h2>
                <ConnectionLoadingRows count={4} />
              </section>
            )}
            <section
              className="spec400-plugin-status-group"
              aria-label="Checking connection availability"
            >
              {selected === "all" && (
                <div className="kova-directory-section-head">
                  <h2 aria-label="Loading connection group">
                    <span className="kova-skeleton inline-block h-4 w-24 rounded bg-muted" />
                  </h2>
                </div>
              )}
              <ConnectionLoadingRows
                count={browsing ? Math.max(1, MASTER_PLUGIN_REVIEW_CATALOG.length - 4) : 6}
                singleColumn={selected === "connected"}
              />
            </section>
            {selected === "all" && (
              <>
                <section className="kova-directory-categories" aria-label="Browse categories">
                  <div className="kova-directory-section-head">
                    <h2>Browse categories</h2>
                  </div>
                  <div className="kova-directory-category-grid">
                    {connectionCategories.map((category) => (
                      <Button key={category} variant="outline" disabled className={pendingControl}>
                        <span className="size-4 rounded bg-muted" aria-hidden="true" />
                        {category}
                      </Button>
                    ))}
                  </div>
                </section>
                <section className="kova-directory-build" aria-label="Build for KovaGPT">
                  <div className="kova-directory-build-icon">
                    <Plug aria-hidden="true" />
                  </div>
                  <div>
                    <h2>Build for KovaGPT</h2>
                    <p>Submit a plugin bundle or a remote connector for directory review.</p>
                  </div>
                  <div className="spec400-plugin-actions">
                    <Button
                      variant="outline"
                      disabled
                      className={pendingControl}
                      style={{ borderRadius: "var(--kova-radius-button)" }}
                    >
                      <BookOpen aria-hidden="true" />
                      Developer guide
                    </Button>
                    <Button
                      disabled
                      className={pendingControl}
                      style={{ borderRadius: "var(--kova-radius-button)" }}
                    >
                      Submissions <ArrowUpRight aria-hidden="true" />
                    </Button>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}

function ConnectionDetailLoading({ id, settings }: { id: string; settings: boolean }) {
  const review = getPluginReview(id)!;
  const profile = getConnectorPageProfile(id)!;
  const { background, accentDark } = getConnectionColors(id);
  return (
    <article
      className="kova-connection-page"
      data-panel={settings ? "settings" : "details"}
      style={
        {
          "--connection-accent": review.brandAsset.accent,
          "--connection-example-bg": background,
          "--connection-mention": accentDark,
        } as CSSProperties
      }
      data-kova-connections-pending-view="detail"
    >
      <nav className="kova-connection-crumbs" aria-label="Breadcrumb">
        <Button variant="ghost" disabled className={`kova-connection-back ${pendingControl}`}>
          {settings ? "Connection settings" : "Connections"}
        </Button>
        <ChevronRight aria-hidden="true" />
        <span aria-current="page">{review.connector.label}</span>
      </nav>
      <header className="kova-connection-hero">
        <span className="spec400-plugin-logo" data-logo={id} aria-hidden="true">
          {review.brandAsset.src ? <img src={review.brandAsset.src} alt="" /> : <FileText />}
        </span>
        <h1 id="connection-title">{review.connector.label}</h1>
        <p className="kova-connection-meta">
          {!settings && <>By {profile.publisher ?? review.connector.label} · </>}
          {id === "google-drive" ? "Drive, Docs, Sheets or Slides" : review.connector.description}
        </p>
        <div className="kova-connection-header-actions">
          {settings ? (
            <Button variant="secondary" disabled className={pendingControl}>
              View details
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon"
                disabled
                className={pendingControl}
                aria-label="Copy connection link"
              >
                <Link2 aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                disabled
                className={`kova-connection-settings ${pendingControl}`}
              >
                <Settings aria-hidden="true" /> Settings
              </Button>
              <Button disabled className={`kova-connection-try ${pendingControl}`}>
                <MessageCircle aria-hidden="true" /> Try in chat
              </Button>
            </>
          )}
        </div>
        <div className="kova-connection-state">
          <span className="spec400-plugin-status">Checking…</span>
        </div>
      </header>
      {settings ? (
        <section className="kova-connection-account" aria-label="Loading connection settings">
          <h2>Connected accounts</h2>
          <SkeletonLine className="my-5 w-3/5" />
          <SkeletonLine className="my-5 w-1/2" />
          <h2>Skills</h2>
          <SkeletonLine className="my-5 w-2/3" />
        </section>
      ) : (
        <section className="kova-connection-intro" aria-label="Overview">
          <div className="kova-connection-examples" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div key={index} className="kova-example-card">
                <div className="flex w-full flex-col gap-2">
                  <SkeletonLine className="w-11/12" />
                  <SkeletonLine className="w-2/3" />
                </div>
                <span className="kova-example-arrow">
                  <ArrowRight />
                </span>
              </div>
            ))}
          </div>
          <p className="kova-connection-overview">{profile.overview}</p>
        </section>
      )}
    </article>
  );
}

function ConnectionDeveloperLoading({ guide }: { guide: boolean }) {
  return (
    <div
      className="kova-directory-workspace"
      data-kova-connections-pending-view={guide ? "guide" : "submissions"}
    >
      <Button variant="outline" disabled className={pendingControl}>
        <ArrowLeft aria-hidden="true" />
        {guide ? "Submissions" : "Connections"}
      </Button>
      {guide ? (
        <>
          <h1>Build for KovaGPT</h1>
          {["Plugin bundles", "Remote MCP connectors", "Reviews and resubmissions"].map((title) => (
            <section key={title} className="kova-directory-panel">
              <h2>{title}</h2>
              <SkeletonLine className="w-full" />
              <SkeletonLine className="w-4/5" />
            </section>
          ))}
        </>
      ) : (
        <>
          <header className="kova-directory-section-head">
            <div>
              <h1>Submissions</h1>
              <p>Manage drafts and track directory review.</p>
            </div>
            <div className="spec400-plugin-actions">
              <Button variant="outline" disabled className={pendingControl}>
                Developer guide
              </Button>
              <Button disabled className={pendingControl}>
                <Plus aria-hidden="true" />
                New submission
              </Button>
            </div>
          </header>
          <p role="status">Loading submissions…</p>
        </>
      )}
    </div>
  );
}

export function ConnectionsLoading({ search = "" }: { search?: string }) {
  const params = new URLSearchParams(search);
  const directory = params.get("directory");
  const plugin = params.get("plugin");
  const developer = directory === "submissions" || directory === "guide";
  const detail = !developer && plugin && getPluginReview(plugin) ? plugin : null;
  return (
    <main
      id="main-content"
      className="kova-page kova-secondary-page spec400-plugins"
      aria-busy="true"
      data-kova-connections-loading
    >
      <p role="status" className="sr-only">
        Loading connections…
      </p>
      {developer ? (
        <ConnectionDeveloperLoading guide={directory === "guide"} />
      ) : detail ? (
        <ConnectionDetailLoading id={detail} settings={params.get("panel") === "settings"} />
      ) : (
        <>
          <WorkspacePageHeader
            title="Connections"
            titleId="apps-title"
            description="Browse and manage the tools you use with KovaGPT."
            actions={
              <Button variant="outline" disabled className={pendingControl}>
                Submissions <ArrowRight aria-hidden="true" />
              </Button>
            }
          />
          <ConnectionsLoadingDirectory search={search} />
        </>
      )}
    </main>
  );
}
export function ScheduledTaskLoadingRows() {
  return (
    <ul className="flex flex-col gap-2" aria-label="Loading scheduled tasks" role="status">
      {Array.from({ length: 3 }, (_, i) => (
        <li
          key={i}
          aria-hidden="true"
          className="kova-row flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4"
        >
          <div className="flex-1 min-w-0">
            <SkeletonLine className="h-4 w-1/3" />
            <SkeletonLine className="mt-2 w-2/3" />
            <SkeletonLine className="mt-3 w-full" />
            <SkeletonLine className="mt-2 w-3/5" />
          </div>
          <span className="kova-loading-bar h-9 w-9 rounded-full" />
        </li>
      ))}
    </ul>
  );
}
export function ScheduledTaskQuotaPlaceholder() {
  return (
    <p aria-hidden="true" className="relative text-xs text-muted-foreground">
      <span className="invisible">0 of 5 task slots used, paused tasks included · Plus plan</span>
      <span className="kova-skeleton absolute left-0 top-0 h-4 w-72 max-w-full rounded bg-muted" />
    </p>
  );
}
export function ScheduledTaskLoadingContent() {
  return (
    <div data-kova-task-loading-content>
      <div inert aria-hidden="true">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <p className="text-xs leading-4 text-muted-foreground">
            <span className="kova-skeleton block h-4 w-56 max-w-full rounded bg-muted" />
          </p>
        </div>
        <Tabs value="active">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                readOnly
                tabIndex={-1}
                placeholder="Search tasks"
                className="h-11 min-h-11 w-full rounded-full border border-border bg-background pl-9 pr-3 text-sm"
              />
            </label>
            <TabsList aria-label="Task filters" className="kova-task-filters rounded-full">
              {["active", "paused", "all"].map((value) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  tabIndex={-1}
                  className="shrink-0 rounded-full capitalize"
                >
                  {value} <span className="spec400-count">—</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
      </div>
      <ScheduledTaskLoadingRows />
    </div>
  );
}
function ScheduledTasksLoading() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main
        id="main-content"
        className="kova-page kova-secondary-page spec400-management spec400-schedules"
      >
        <header className="spec400-page-header">
          <div>
            <h1 id="scheduled-tasks-title" tabIndex={-1}>
              Scheduled tasks
            </h1>
            <p>Run a prompt automatically on a schedule</p>
            <ScheduledTaskQuotaPlaceholder />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" className="spec400-primary" tabIndex={-1}>
              <Plus /> New scheduled task
            </Button>
            <Button
              variant="outline"
              tabIndex={-1}
              className="inline-flex items-center gap-2 border border-border text-sm hover:bg-accent aria-disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
          </div>
        </header>
        <ScheduledTaskLoadingContent />
      </main>
    </div>
  );
}
function ImagesLoading() {
  return (
    <main
      id="main-content"
      className="kova-images-content w-full max-w-6xl mx-auto px-4 sm:px-6 pt-2 pb-24"
    >
      <h1 className="kova-page-title text-[30px] leading-tight font-normal sm:text-[36px]">
        Images
      </h1>
      <div className="mt-5 kova-composer spec400-image-prompt flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2">
        <SkeletonLine className="h-10 flex-1" />
        <span className="kova-loading-bar size-9 rounded-full" />
      </div>
      <div className="mt-3 flex items-center gap-3 text-sm">
        Output shape <span className="kova-loading-bar h-9 w-32 rounded-full" />
      </div>
      <section className="mt-10">
        <h2 className="text-xl leading-7 font-semibold tracking-normal">Create an image</h2>
        <div className="mt-4 flex gap-3 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="w-[160px] shrink-0">
              <div className="aspect-square rounded-xl bg-muted ring-1 ring-border/60" />
              <SkeletonLine className="mt-2 w-20" />
            </div>
          ))}
        </div>
      </section>
      <section className="mt-10">
        <h2 className="text-xl font-semibold">My images</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="aspect-square rounded-xl bg-muted ring-1 ring-border" />
          ))}
        </div>
      </section>
    </main>
  );
}
export function NotificationLoadingRows() {
  return (
    <ul
      role="status"
      aria-label="Loading notifications"
      className="kova-tool-list divide-y divide-border rounded-3xl border border-border bg-card"
    >
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} aria-hidden="true" className="p-4 sm:p-5">
          <div className="flex gap-3">
            <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-muted" />
            <div className="min-w-0 flex-1">
              <div className="flex justify-between gap-2">
                <SkeletonLine className="w-2/5" />
                <SkeletonLine className="w-16" />
              </div>
              <SkeletonLine className="mt-2 w-3/5" />
              <div className="mt-3 flex gap-2">
                <span className="kova-loading-bar h-9 w-20 rounded-full" />
                <span className="kova-loading-bar h-9 w-16 rounded-full" />
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
function NotificationsLoading() {
  return (
    <main
      id="main-content"
      className="kova-tool-page mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6"
    >
      <section className="kova-tool-panel rounded-xl border border-border bg-card/40 p-4 sm:p-5">
        <WorkspacePageHeader
          title="Notifications"
          titleId="notifications-title"
          description="Updates from scheduled tasks, shared workspaces, and account activity."
          meta={<SkeletonLine className="w-28" />}
          actions={
            <Button variant="outline" tabIndex={-1}>
              <CheckCheck className="h-4 w-4" /> Mark all read
            </Button>
          }
        />
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <SearchPlaceholder label="Search notifications" />
          <Button variant="outline" tabIndex={-1} className="sm:min-w-40">
            All
          </Button>
        </div>
      </section>
      <NotificationLoadingRows />
    </main>
  );
}
export function ProjectWorkspaceLoading() {
  return (
    <main
      id="main-content"
      className="spec400-management spec400-project-detail kova-project-workspace"
    >
      <header className="kova-project-header">
        <div className="kova-project-breadcrumb">
          Projects / <SkeletonLine className="inline-block w-24" />
        </div>
        <div className="kova-project-heading">
          <div className="min-w-0">
            <div className="kova-project-title-line">
              <Folder className="size-6" />
              <SkeletonLine className="h-7 w-48" />
            </div>
            <SkeletonLine className="mt-3 w-64 max-w-full" />
            <SkeletonLine className="mt-3 w-24" />
          </div>
        </div>
        <div className="kova-project-sharing-note">
          <SkeletonLine className="w-2/3" />
        </div>
        <div className="kova-project-actions">
          <span className="kova-loading-bar h-10 w-28 rounded-full" />
          <span className="kova-loading-bar h-10 w-10 rounded-full" />
        </div>
      </header>
      <div className="kova-project-content">
        <div className="spec400-project-navigation">
          <div className="flex gap-2 rounded-full bg-muted p-1">
            {["Chats", "Files", "Context"].map((label) => (
              <span key={label} className="rounded-full px-4 py-2 text-sm">
                {label}
              </span>
            ))}
          </div>
          <span className="kova-loading-bar h-9 w-20 rounded-full" />
        </div>
        <div className="mt-4" role="status" aria-label="Loading project chats">
          <div className="kova-destination-rows">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="kova-destination-row">
                <div className="min-w-0 flex-1">
                  <SkeletonLine className="w-2/5" />
                  <SkeletonLine className="mt-2 w-1/4" />
                </div>
                <span className="kova-loading-bar h-8 w-8 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
export function DestinationLoadingBody({
  pathname,
  search = "",
}: {
  pathname: string;
  search?: string;
}) {
  const { user } = useUser();
  const path = pathname.replace(/\/$/, "") || "/";
  if (path === "/memory")
    return (
      <MemoryPageLayout loading reserveUtilities>
        <MemorySummaryLoading />
      </MemoryPageLayout>
    );
  if (path === "/library")
    return (
      <LibraryLoading
        view={
          safeBrowserStorage("localStorage")?.getItem("kova-library-view") === "grid"
            ? "grid"
            : "list"
        }
      />
    );
  if (path === "/projects") {
    const key = user?.id ? principalScopedStorageKey(PROJECT_LIST_STORAGE_BASE, user.id) : null;
    return (
      <ProjectsLoading
        view={
          parseProjectDirectoryPreferences(
            key ? safeBrowserStorage("sessionStorage")?.getItem(key) : null,
          ).view
        }
      />
    );
  }
  if (/^\/projects\/[^/]+$/.test(path)) return <ProjectWorkspaceLoading />;
  if (path === "/apps") return <ConnectionsLoading search={search} />;
  if (path === "/images") return <ImagesLoading />;
  if (path === "/scheduled-tasks") return <ScheduledTasksLoading />;
  if (path === "/notifications") return <NotificationsLoading />;
  return (
    <div aria-hidden="true">
      <PagePlaceholder path={path} />
    </div>
  );
}
