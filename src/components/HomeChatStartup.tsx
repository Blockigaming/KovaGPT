import { AudioLines, Folder, LibraryBig, MessageSquare, Mic, PanelLeft, Plus } from "lucide-react";
import { NovaLogo } from "@/components/NovaLogo";
import {
  LibraryGlyph,
  MoreGlyph,
  NewChatGlyph,
  PluginsGlyph,
  ProjectsGlyph,
  SearchGlyph,
  TasksGlyph,
} from "@/components/SidebarIcons";
import { HomeChatFrame } from "@/components/HomeChatFrame";
import { TemporaryChatIcon } from "./TemporaryChatIcon";
import { useSidebarPreference } from "@/hooks/use-sidebar-preference";

function RecentWorkPlaceholder() {
  return (
    <section
      className="spec400-recent-work kova-desktop-recent-work"
      data-kova-recent-work-loading=""
    >
      <h2>Continue working</h2>
      <ul>
        {[0, 1, 2, 3].map((index) => (
          <li key={index}>
            <button type="button" disabled tabIndex={-1}>
              <span className="h-3 w-3/4 rounded-full bg-muted-foreground/20" />
              <span className="h-2 w-12 rounded-full bg-muted-foreground/20" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HomeChatPlaceholder() {
  return (
    <HomeChatFrame heading="Loading KovaGPT…" recentWork={<RecentWorkPlaceholder />}>
      <div
        className="spec400-chat-input kova-home-composer-placeholder"
        data-composer-surface="empty"
        data-signed-in="true"
      >
        <div className="spec400-composer">
          <div className="spec400-input-region">
            <div className="spec400-composer-input">
              <span className="kova-startup-prompt text-muted-foreground">Work with KovaGPT</span>
              <span className="kova-startup-prompt-bar h-2 w-28 rounded-full bg-muted-foreground/20" />
            </div>
          </div>
          <div className="spec400-composer-toolbar">
            <div className="spec400-composer-tools">
              <span className="spec400-toolbar-button spec400-toolbar-icon kova-composer-plus">
                <Plus />
              </span>
            </div>
            <div className="spec400-composer-trailing">
              <span className="kova-thinking-toggle">
                <span className="kova-loading-bar h-2 w-16" />
              </span>
              <div className="spec400-composer-speech-actions">
                <span className="spec400-toolbar-button spec400-toolbar-icon">
                  <Mic />
                </span>
                <span className="spec400-send-button spec400-primary-voice">
                  <AudioLines />
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="kova-composer-tray kova-startup-tray kova-startup-resource-tray">
          <span className="kova-composer-tray-action">
            <Folder />
            <span>Choose project</span>
          </span>
          <span className="kova-composer-tray-action">
            <LibraryBig />
            <span>Files</span>
          </span>
        </div>
      </div>
    </HomeChatFrame>
  );
}

const startupDestinations = [
  { label: "New chat", Icon: NewChatGlyph },
  { label: "Library", Icon: LibraryGlyph },
  { label: "Projects", Icon: ProjectsGlyph },
  { label: "Scheduled tasks", Icon: TasksGlyph },
  { label: "Connections", Icon: PluginsGlyph },
  { label: "More", Icon: MoreGlyph },
];

export function WorkspaceStartupSidebar({
  privateWorkspace = false,
}: {
  privateWorkspace?: boolean;
} = {}) {
  const [open, , ready, drawer] = useSidebarPreference();
  return (
    <>
      {privateWorkspace && (
        <aside
          className="kova-sidebar-rail kova-startup-sidebar-rail"
          data-kova-core-rail=""
          data-kova-signed-in=""
          data-preference-ready={ready ? "true" : undefined}
          data-state={ready && (open || drawer) ? "closed" : "open"}
        >
          <div className="kova-rail-header">
            <span className="kova-rail-button">
              <PanelLeft />
            </span>
          </div>
          <div className="kova-rail-shortcuts">
            <div className="flex shrink-0 flex-col items-center gap-2">
              <span className="kova-rail-button">
                <NewChatGlyph />
              </span>
              <span className="kova-rail-button">
                <MessageSquare />
              </span>
            </div>
            <div className="flex shrink-0 flex-col items-center gap-2 border-t border-border pt-2">
              {startupDestinations.slice(1, -1).map(({ label, Icon }) => (
                <span className="kova-rail-button" key={label}>
                  <Icon />
                </span>
              ))}
            </div>
          </div>
          <span className="kova-loading-bar size-8 shrink-0 rounded-full" />
        </aside>
      )}
      <aside
        className="kova-startup-sidebar"
        data-kova-signed-in={privateWorkspace ? "" : undefined}
        data-preference-ready={ready ? "true" : undefined}
        style={ready && (!open || drawer) ? { display: "none" } : undefined}
      >
        <header className="kova-sidebar-header">
          <span className="kova-sidebar-brand flex items-center gap-2">
            <NovaLogo decorative className="h-6 w-6" />
            KovaGPT
          </span>
          <span className="flex items-center gap-3">
            <SearchGlyph />
            <PanelLeft className="size-5" />
          </span>
        </header>
        <div className="kova-startup-destinations">
          {startupDestinations.map(({ label, Icon }) => (
            <div className="kova-startup-nav-row" key={label}>
              <Icon className="size-5 shrink-0" />
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="kova-startup-history">
          <h2>Workspace</h2>
          {[86, 64, 92, 73].map((width) => (
            <span key={width} className="kova-loading-bar" style={{ width: `${width}%` }} />
          ))}
        </div>
        <div className="kova-startup-account">
          <span className="kova-loading-bar" />
        </div>
      </aside>
    </>
  );
}

// Paint one inert, responsive public shell while account authority resolves.
export function HomeChatStartup() {
  return (
    <div
      className="kova-assistant kova-home-startup kova-startup-shell flex h-dvh w-full overflow-hidden bg-background"
      data-ui="modern"
      data-kova-home-startup=""
      data-compact-chat-home="true"
      aria-hidden="true"
      inert
    >
      <WorkspaceStartupSidebar />
      <div className="kova-chat-main kova-startup-workspace flex min-w-0 flex-1 flex-col bg-background">
        <div className="kova-topbar kova-startup-mobile-header shrink-0 lg:hidden">
          <div className="kova-topbar-inner grid min-h-14 grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-1 px-2 pb-1">
            <span className="grid h-11 w-11 place-items-center">
              <PanelLeft className="size-5" />
            </span>
            <span className="spec400-mobile-page-title min-w-0 truncate pl-1 text-sm font-medium">
              KovaGPT
            </span>
            <div className="kova-mobile-home-actions flex items-center gap-0.5 opacity-45">
              <span className="grid h-11 w-11 place-items-center">
                <TemporaryChatIcon className="size-5" />
              </span>
            </div>
          </div>
        </div>
        <div className="kova-startup-header">
          <span className="kova-startup-compact-brand">
            <PanelLeft className="size-5" />
            KovaGPT
          </span>
          <TemporaryChatIcon className="size-5" />
        </div>
        <HomeChatPlaceholder />
      </div>
    </div>
  );
}
