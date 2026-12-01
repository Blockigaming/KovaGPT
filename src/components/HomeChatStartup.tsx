import {
  AudioLines,
  ChevronDown,
  Folder,
  LibraryBig,
  Mail,
  Mic,
  Monitor,
  PanelLeft,
  Plug,
  Plus,
} from "lucide-react";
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

function HomeChatPlaceholder() {
  return (
    <HomeChatFrame heading="Welcome back!">
      <div
        className="spec400-chat-input kova-home-composer-placeholder"
        data-composer-surface="empty"
      >
        <div className="spec400-composer" data-has-draft="false">
          <div className="contents spec400-composer-content">
            <div className="spec400-input-region">
              <textarea
                className="spec400-composer-input"
                placeholder="Work with KovaGPT"
                rows={1}
                tabIndex={-1}
                readOnly
                data-multiline="false"
                style={{ height: 26, overflowY: "hidden" }}
              />
            </div>
          </div>
          <div className="spec400-composer-toolbar">
            <div className="spec400-composer-tools">
              <span className="spec400-toolbar-button spec400-toolbar-icon kova-composer-plus">
                <Plus aria-hidden="true" />
              </span>
            </div>
            <div className="spec400-composer-trailing">
              <span className="kova-model-trigger kova-consumer-model-trigger">
                <span className="kova-consumer-model-pill">
                  <span className="kova-loading-bar kova-startup-model-label" />
                  <ChevronDown
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </span>
              </span>
              <div className="spec400-composer-speech-actions">
                <span className="spec400-toolbar-button spec400-toolbar-icon kova-dictation-button">
                  <Mic aria-hidden="true" />
                </span>
                <span className="spec400-send-button spec400-primary-voice">
                  <AudioLines />
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="kova-composer-tray" data-has-add-menu="true">
          <span className="kova-composer-tray-action">
            <Folder aria-hidden="true" />
            <span>Choose project</span>
          </span>
          <span className="kova-composer-tray-action">
            <LibraryBig aria-hidden="true" />
            <span>Files</span>
          </span>
          <span className="kova-composer-tray-action">
            <Plug aria-hidden="true" />
            <span>Plugins</span>
          </span>
          <span className="kova-composer-tray-action kova-open-desktop-app kova-startup-desktop-app">
            <Monitor aria-hidden="true" />
            <span>Open desktop app</span>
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
  { label: "Inbox", Icon: Mail },
  { label: "More", Icon: MoreGlyph },
];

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
      <aside className="kova-startup-sidebar">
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
          <h2>Recent chats</h2>
          {[86, 64, 92, 73].map((width) => (
            <span key={width} className="kova-loading-bar" style={{ width: `${width}%` }} />
          ))}
        </div>
        <div className="kova-startup-account">
          <span className="kova-loading-bar" />
        </div>
      </aside>
      <div className="kova-chat-main kova-startup-workspace flex min-w-0 flex-1 flex-col bg-background">
        <div className="kova-topbar kova-startup-mobile-header shrink-0 lg:hidden">
          <div className="kova-topbar-inner grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-1 px-2 pb-1">
            <span className="grid h-11 w-11 place-items-center">
              <PanelLeft className="size-5" />
            </span>
            <span className="spec400-mobile-page-title pl-1">KovaGPT</span>
            <div className="kova-mobile-home-actions flex items-center gap-0.5 opacity-45">
              <span className="grid h-11 w-11 place-items-center">
                <TemporaryChatIcon className="size-5" />
              </span>
            </div>
          </div>
        </div>
        <div className="kova-topbar kova-desktop-topbar kova-startup-header">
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
