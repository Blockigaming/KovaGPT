import { AudioLines, Mail, Mic, PanelLeft, Plus } from "lucide-react";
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
import { ChatLoadingIndicator } from "@/components/StreamingStatus";
import { HomeChatFrame } from "@/components/HomeChatFrame";
import { TemporaryChatIcon } from "./TemporaryChatIcon";

function HomeChatPlaceholder({ desktop = false }: { desktop?: boolean }) {
  return (
    <HomeChatFrame heading="Welcome back!">
      <div
        className="spec400-chat-input kova-home-composer-placeholder"
        data-composer-surface="empty"
      >
        <div className="spec400-composer">
          <div className="spec400-input-region">
            <div className="spec400-composer-input">
              {desktop ? (
                <span className="text-muted-foreground">Work with KovaGPT</span>
              ) : (
                <span className="h-2 w-28 rounded-full bg-muted-foreground/20" />
              )}
            </div>
          </div>
          <div className="spec400-composer-toolbar">
            <div className="spec400-composer-tools">
              <span className="spec400-toolbar-button spec400-toolbar-icon">
                <Plus />
              </span>
            </div>
            <div className="spec400-composer-trailing">
              <span className="kova-home-model-placeholder flex items-center">
                <span className="h-7 w-20 rounded-full bg-muted" />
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
      </div>
    </HomeChatFrame>
  );
}

// Paint the public geometry while account authority is unresolved. This shell
// has no account data, inputs, or active controls.
function PhoneHomeChatStartup() {
  return (
    <div
      className="kova-assistant kova-home-startup kova-startup-phone flex h-dvh w-full overflow-hidden bg-background"
      data-ui="modern"
      data-kova-home-startup=""
      data-compact-chat-home="true"
      aria-hidden="true"
      inert
    >
      <div className="kova-chat-main flex min-w-0 flex-1 flex-col bg-background">
        <div className="kova-topbar shrink-0 lg:hidden">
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
        <div className="pointer-events-none absolute inset-x-0 top-14 z-10">
          <ChatLoadingIndicator transcript />
        </div>
        <HomeChatPlaceholder />
      </div>
    </div>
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

function DesktopHomeChatStartup() {
  return (
    <div
      className="kova-assistant kova-startup-desktop"
      data-ui="modern"
      data-kova-desktop-startup=""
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
      <div className="kova-chat-main kova-startup-workspace">
        <div className="kova-startup-header">
          <span className="kova-startup-compact-brand">
            <PanelLeft className="size-5" />
            KovaGPT
          </span>
          <TemporaryChatIcon className="size-5" />
        </div>
        <HomeChatPlaceholder desktop />
      </div>
    </div>
  );
}

// Use a public, inert preview of the destination, never account data or a
// transcript skeleton on an empty desktop home screen.
export function HomeChatStartup() {
  return (
    <>
      <DesktopHomeChatStartup />
      <PhoneHomeChatStartup />
    </>
  );
}
