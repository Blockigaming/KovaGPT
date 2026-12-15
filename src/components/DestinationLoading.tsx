import {
  Folder,
  FolderKanban,
  Grid2X2,
  List,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
  ArrowRight,
  CheckCheck,
  Star,
} from "lucide-react";
import { useUser } from "@/components/auth/ClerkSafe";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { MemoryPageLayout, MemorySummaryLoading } from "@/components/MemoryPageLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SkeletonLine } from "@/components/states";
import { safeBrowserStorage, principalScopedStorageKey } from "@/lib/principal-browser-storage.mjs";
import {
  PROJECT_LIST_STORAGE_BASE,
  parseProjectListPreferences,
} from "@/lib/management-list-preferences.mjs";
import "@/styles/file-directories.css";
import "@/styles/spec400-management.css";
import "@/styles/project-directory.css";
import "@/styles/spec400-plugins.css";
import "@/styles/images-collection.css";
import "@/styles/destination-loading.css";

type View = "list" | "grid";
export function ProjectDirectoryLoadingRows({ view }: { view: View }) {
  return (
    <section role="status" aria-labelledby="projects-loading-title" className="space-y-6">
      <h2 id="projects-loading-title" className="sr-only">
        Loading projects
      </h2>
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
    <section role="status" aria-labelledby="library-loading-title">
      <h2 id="library-loading-title" className="sr-only">
        Loading Library
      </h2>
      <ul
        className={
          view === "list" ? "kova-list kova-file-loading-list" : "kova-grid kova-file-grid"
        }
        aria-hidden="true"
      >
        {Array.from({ length: 6 }).map((_, index) => (
          <li
            key={index}
            className="kova-file-loading-item animate-pulse rounded-lg bg-[var(--skeleton-base)] motion-reduce:animate-none"
          />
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
function ViewPlaceholder({ view }: { view: View }) {
  return (
    <div className="kova-file-view-toggle">
      <span
        className={
          "kova-icon-button min-h-11 " + (view === "list" ? "bg-[var(--surface-selected)]" : "")
        }
      >
        <List className="h-4 w-4" />
      </span>
      <span
        className={
          "kova-icon-button min-h-11 " + (view === "grid" ? "bg-[var(--surface-selected)]" : "")
        }
      >
        <Grid2X2 className="h-4 w-4" />
      </span>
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
              <span
                key={label}
                className={
                  "flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium " +
                  (i === 0
                    ? "bg-[var(--surface-selected)] text-foreground"
                    : "text-muted-foreground")
                }
              >
                {label}
              </span>
            ))}
          </div>
          <div className="kova-project-directory-display-options">
            <Button variant="outline" tabIndex={-1} className="kova-project-sort">
              Last opened (this device)
            </Button>
            <ViewPlaceholder view={view} />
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
          <Button variant="outline" className="kova-library-sort min-h-11" tabIndex={-1}>
            Date saved, newest first
          </Button>
          <ViewPlaceholder view={view} />
        </div>
      </section>
      <div className="kova-file-filters">
        {["All", "Uploads", "Documents", "Images", "Code"].map((label, i) => (
          <span
            key={label}
            className={
              "flex min-h-11 items-center shrink-0 rounded-full px-4 text-sm font-medium " +
              (i === 0 ? "bg-[var(--surface-selected)] text-foreground" : "text-muted-foreground")
            }
          >
            {label}
          </span>
        ))}
      </div>
      <LibraryLoadingRows view={view} />
    </main>
  );
}
export function ConnectionsLoadingDirectory() {
  return (
    <section className="spec400-plugin-directory" role="status" aria-label="Loading connections">
      <div className="spec400-plugin-tabs" role="tablist" aria-label="Connections">
        {["All", "Connected", "Health", "Finances"].map((label, i) => (
          <span
            key={label}
            role="tab"
            data-state={i === 0 ? "active" : "inactive"}
            aria-selected={i === 0}
          >
            {label}
          </span>
        ))}
      </div>
      <div className="spec400-plugin-filters">
        <div className="spec400-plugin-search">
          <Search aria-hidden="true" />
          <Input readOnly tabIndex={-1} placeholder="Search connections" />
        </div>
      </div>
      <ul className="spec400-plugin-grid kova-directory-rows" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="spec400-plugin-card">
            <div className="spec400-plugin-card-heading">
              <span className="spec400-plugin-logo bg-muted" />
              <div className="min-w-0 flex-1">
                <SkeletonLine className="w-2/5" />
                <SkeletonLine className="mt-2 w-4/5" />
              </div>
            </div>
            <div className="spec400-plugin-card-footer">
              <span className="kova-loading-bar h-9 w-24 rounded-full" />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
function ConnectionsLoading() {
  return (
    <main id="main-content" className="kova-page kova-secondary-page spec400-plugins">
      <WorkspacePageHeader
        title="Connections"
        titleId="apps-title"
        description="Browse and manage the tools you use with KovaGPT."
        actions={
          <Button variant="outline" tabIndex={-1}>
            Submissions <ArrowRight />
          </Button>
        }
      />
      <ConnectionsLoadingDirectory />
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
function ScheduledTasksLoading() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main
        id="main-content"
        className="kova-page kova-secondary-page spec400-management spec400-schedules"
      >
        <header className="spec400-page-header">
          <div>
            <h1>Scheduled tasks</h1>
            <p>Run a prompt automatically on a schedule</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" className="spec400-primary" tabIndex={-1}>
              <Plus /> New scheduled task
            </Button>
            <Button variant="outline" tabIndex={-1}>
              <RefreshCw /> Refresh
            </Button>
          </div>
        </header>
        <div className="mb-3">
          <SkeletonLine className="w-48" />
        </div>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <SearchPlaceholder label="Search tasks" />
          <div className="kova-task-filters flex items-center rounded-full bg-muted p-1">
            {["Active", "Paused", "All"].map((label) => (
              <span key={label} className="rounded-full px-3 py-2 text-sm">
                {label}
              </span>
            ))}
          </div>
        </div>
        <ScheduledTaskLoadingRows />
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
export function DestinationLoadingBody({ pathname }: { pathname: string }) {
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
          parseProjectListPreferences(
            key ? safeBrowserStorage("sessionStorage")?.getItem(key) : null,
          ).view
        }
      />
    );
  }
  if (/^\/projects\/[^/]+$/.test(path)) return <ProjectWorkspaceLoading />;
  if (path === "/apps") return <ConnectionsLoading />;
  if (path === "/images") return <ImagesLoading />;
  if (path === "/scheduled-tasks") return <ScheduledTasksLoading />;
  if (path === "/notifications") return <NotificationsLoading />;
  // Never guess another page's content. Uncatalogued routes keep a quiet
  // theme-correct canvas until their own actual layout is available.
  return <main id="main-content" className="min-h-dvh w-full bg-background" />;
}
