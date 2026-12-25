import { KOVA_NATIVE_BACK, nativeKovaPlatform, sendNativeKovaMessage } from "@/lib/kova-native";
import { SIDEBAR_DRAWER_QUERY } from "@/lib/sidebar-viewport";
import { afterFirstPaint } from "@/lib/after-first-paint.mjs";
import { startLocalization, t, useLocalization } from "@/lib/localization";
import { readChatDeleteIntents, subscribeChatDeleteIntents } from "@/lib/chat-delete-undo";
import { resumePendingChatDeletions } from "@/lib/permanent-chat-delete";
import {
  NewChatGlyph,
  LibraryGlyph,
  ProjectsGlyph,
  ImagesGlyph,
  TasksGlyph,
  PluginsGlyph,
  SearchGlyph,
  SettingsGlyph,
  MoreGlyph,
  CustomizeGlyph,
  type SidebarGlyph,
} from "@/components/SidebarIcons";
import {
  Archive,
  Brain,
  Bell,
  PanelLeft,
  ArrowLeft,
  MessageSquare,
  ChevronDown,
  LogOut,
  Map,
  CircleHelp,
  Bug,
  Download,
  FileText,
  Info,
  Keyboard,
  ListChecks,
  ShieldCheck,
  Copy as CopyIcon,
  Ellipsis,
  Pin,
  PinOff,
  Pencil,
  Settings as SettingsIcon,
  Share2,
  Sparkles,
  Trash2,
  X,
  UserRound,
  Users,
} from "lucide-react";
import { createPortal } from "react-dom";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useAccountProfile } from "@/lib/use-account-profile";
import { SignInButton, useClerkSafe, useUser } from "@/components/auth/ClerkSafe";
import { LogoutConfirmDialog } from "@/components/LogoutConfirmDialog";
import type { AvailableWorkspace } from "@/lib/workspace-join.functions";
import { NovaLogo } from "@/components/NovaLogo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChatProjectSubmenu } from "@/components/ChatProjectSubmenu";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useChatReplyActivity } from "@/hooks/useChatReplyActivity";
import { useTier } from "@/hooks/useTier";
import { archiveConversation, type Conversation } from "@/lib/chat-store";
import { chatHistoryView } from "@/lib/chat-history-bridge";
import { useOnline } from "@/hooks/use-online";
import { MobileBottomSheet } from "@/components/MobileBottomSheet";
import { toast } from "sonner";
import { searchConversations } from "@/lib/conversation-search";
import {
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
  safeBrowserStorage,
} from "@/lib/principal-browser-storage.mjs";
import { type SidebarShortcutId } from "@/lib/sidebar-shortcuts.mjs";
import {
  DEFAULT_SIDEBAR_LAYOUT,
  SIDEBAR_ITEMS,
  readSidebarLayout,
  saveSidebarLayout,
  sidebarLayoutKey,
  clampSidebarWidth,
  sidebarColors,
  type SidebarLayout,
} from "@/lib/sidebar-layout.mjs";
import "@/styles/sidebar-personalization.css";
import { requestDrawerNavigationFocus } from "@/lib/drawer-navigation-focus";
import { focusReopenedSidebar } from "@/lib/sidebar-keyboard-focus";
import { isClearSidebarSwipe } from "@/lib/sidebar-swipe.mjs";

const SHORTCUT_ICONS: Record<SidebarShortcutId, SidebarGlyph> = {
  images: ImagesGlyph,
  library: LibraryGlyph,
  projects: ProjectsGlyph,
  "scheduled-tasks": TasksGlyph,
  apps: PluginsGlyph,
  maps: Map,
  memory: Brain,
  settings: SettingsGlyph,
  notifications: Bell,
};
const FreeOfferButton = lazy(() =>
  import("@/components/FreeOfferButton").then((module) => ({
    default: module.FreeOfferButton,
  })),
);
const ChatProjectDialog = lazy(() =>
  import("@/components/ChatProjectDialog").then((module) => ({
    default: module.ChatProjectDialog,
  })),
);
const WorkspaceJoinDialog = lazy(() =>
  import("@/components/WorkspaceJoinDialog").then((module) => ({
    default: module.WorkspaceJoinDialog,
  })),
);

function HeldChatPreview({ conversation }: { conversation: Conversation }) {
  const message = conversation.messages
    .slice()
    .reverse()
    .find((entry) => entry.content.trim() || entry.attachments?.length);
  return (
    <div className="kova-held-chat-preview">
      <strong>{conversation.title}</strong>
      {message?.content && <p>{message.content.slice(0, 1200)}</p>}
      {message?.attachments?.slice(0, 2).map((attachment, index) => (
        <span key={index}>
          <FileText size={16} />
          {attachment.kind === "image" ? "Image" : attachment.name}
        </span>
      ))}
    </div>
  );
}

function isMobileViewport() {
  return typeof window !== "undefined" && window.matchMedia(SIDEBAR_DRAWER_QUERY).matches;
}

function RailTooltip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

export function Sidebar({
  conversations,
  trackBackgroundReplies = false,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onArchived,
  onMoved,
  deleteReady = true,
  onRename,
  onShare,
  onDuplicate,
  onTogglePin,
  open,
  workspaceSearchOpen = false,
  onToggle,
  onExpand,
  onOpenSettings,
  onOpenHelp,
  hideGuestLogin = false,
  mapsReleaseApproved = false,
  compactOnly = false,
}: {
  conversations: Conversation[];
  trackBackgroundReplies?: boolean;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onArchived?: (id: string) => void;
  onMoved?: (source: Conversation) => void;
  deleteReady?: boolean;
  onRename?: (id: string, title: string) => void | boolean | Promise<void | boolean>;
  onShare?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onTogglePin?: (id: string) => void;
  open: boolean;
  workspaceSearchOpen?: boolean;
  onToggle: () => void;
  onExpand?: () => void;
  onOpenSettings: (tab?: string) => void;
  onOpenHelp: () => void;
  hideGuestLogin?: boolean;
  mapsReleaseApproved?: boolean;
  compactOnly?: boolean;
}) {
  useLocalization();
  useEffect(startLocalization, []);
  const { user, isSignedIn, isLoaded } = useUser();
  const unreadReplyIds = useChatReplyActivity(
    trackBackgroundReplies && isLoaded && isSignedIn ? user?.id : undefined,
    conversations,
    activeId,
    onSelect,
  );
  const deleteOwner = isLoaded ? (isSignedIn ? user?.id : null) : undefined;
  const deleteOwnerRef = useRef(deleteOwner);
  deleteOwnerRef.current = deleteOwner;
  const [pendingDeleteState, setPendingDeleteState] = useState<{
    owner: string | null | undefined;
    ids: Set<string>;
  }>({ owner: undefined, ids: new Set() });
  const pendingDeleteIds =
    pendingDeleteState.owner === deleteOwner ? pendingDeleteState.ids : new Set<string>();
  useEffect(() => {
    if (!isLoaded) return;
    const owner = isSignedIn ? (user?.id ?? null) : null;
    let mounted = true;
    const update = () => {
      if (mounted) {
        const next = new Set(readChatDeleteIntents(owner).map((item) => item.id));
        setPendingDeleteState((previous) =>
          previous.owner === owner &&
          previous.ids.size === next.size &&
          [...previous.ids].every((id) => next.has(id))
            ? previous
            : { owner, ids: next },
        );
      }
    };
    const resume = () => {
      resumePendingChatDeletions(owner, () => mounted && deleteOwnerRef.current === owner);
      update();
    };
    const unsubscribe = subscribeChatDeleteIntents(update);
    update();
    resume();
    const timer = window.setInterval(() => {
      if (readChatDeleteIntents(owner).length) resume();
    }, 2000);
    const storage = (event: StorageEvent) => {
      if (event.key?.startsWith("kova-chat-delete-intents-v1:")) {
        update();
        resume();
      }
    };
    window.addEventListener("online", resume);
    window.addEventListener("storage", storage);
    return () => {
      mounted = false;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("storage", storage);
    };
  }, [isLoaded, isSignedIn, user?.id]);
  const clerk = useClerkSafe();
  const { tier, status: tierStatus } = useTier();
  const drawerRef = useRef<HTMLElement | null>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const railKeyboardTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const navigationOwnsFocusRef = useRef(false);
  const renameDialogRef = useRef<HTMLDialogElement | null>(null);
  const chatOptionsRefs = useRef(new globalThis.Map<string, HTMLButtonElement>());
  const chatPinRefs = useRef(new globalThis.Map<string, HTMLButtonElement>());
  const renameReturnFocusRef = useRef<{ target: HTMLButtonElement | null; context: string } | null>(
    null,
  );
  const archiveReturnFocusRef = useRef<{ id: string; context: string } | null>(null);
  const pinReturnFocusRef = useRef<{
    id: string;
    context: string;
    url: string;
    group: "sidebar-pinned-heading" | "sidebar-chats-heading";
    trigger: HTMLElement | null;
    menu: HTMLElement | null;
    frame: number | null;
  } | null>(null);
  const selectTimerRef = useRef<number | null>(null);
  const [mobileChatMenuId, setMobileChatMenuId] = useState<string | null>(null);
  const chatHoldRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const heldChatRef = useRef<string | null>(null);
  const cancelChatHold = useCallback(() => {
    if (chatHoldRef.current) window.clearTimeout(chatHoldRef.current.timer);
    chatHoldRef.current = null;
  }, []);
  useEffect(() => cancelChatHold, [cancelChatHold]);
  useEffect(() => {
    if (open) return;
    cancelChatHold();
    setMobileChatMenuId(null);
  }, [open, cancelChatHold]);
  const selectionPointerTypeRef = useRef<string | null>(null);
  const renameOperationRef = useRef<object | null>(null);
  const accountRef = useRef(user?.id);
  accountRef.current = user?.id;
  const [searchOpen, setSearchOpen] = useState(false);
  const navigationCovered = searchOpen || workspaceSearchOpen;
  const online = useOnline();
  const [confirmDelete, setConfirmDelete] = useState<Conversation | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchDialogRef = useRef<HTMLDialogElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchReturnFocusRef = useRef<HTMLElement | null>(null);
  const searchOwnerRef = useRef(user?.id);
  const closeChatSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery("");
  }, []);
  useLayoutEffect(() => {
    if (searchOwnerRef.current === user?.id) return;
    searchOwnerRef.current = user?.id;
    closeChatSearch();
    setConfirmDelete(null);
  }, [user?.id, closeChatSearch]);
  useLayoutEffect(() => {
    const dialog = searchDialogRef.current;
    if (!searchOpen || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    searchInputRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      const target = searchReturnFocusRef.current;
      queueMicrotask(() => {
        if (target?.isConnected && target.offsetParent !== null && !target.closest("[inert]"))
          target.focus({ preventScroll: true });
      });
    };
  }, [searchOpen]);
  const [renameChat, setRenameChat] = useState<Conversation | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [projectChat, setProjectChat] = useState<Conversation | null>(null);
  const [projectChoice, setProjectChoice] = useState("");
  const [renamePending, setRenamePending] = useState(false);
  const [renameError, setRenameError] = useState("");
  const [renameDiscard, setRenameDiscard] = useState(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const keepRenameRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (renameDiscard) keepRenameRef.current?.focus();
  }, [renameDiscard]);
  const [mobileViewport, setMobileViewport] = useState(false);
  const [isIOSApp, setIsIOSApp] = useState(false);
  useLayoutEffect(() => {
    setIsIOSApp(nativeKovaPlatform() === "ios");
  }, []);
  const railDialogRef = useRef<HTMLDialogElement | null>(null);
  const railReturnFocusRef = useRef<HTMLElement | null>(null);
  const [railDialogOwner, setRailDialogOwner] = useState<string | null>(null);
  const [railPreferences, setRailPreferences] = useState<{
    owner: string | undefined;
    layout: SidebarLayout;
  }>({ owner: undefined, layout: { ...DEFAULT_SIDEBAR_LAYOUT } });
  const [railSaveError, setRailSaveError] = useState("");
  const resizeRef = useRef<{
    owner: string;
    x: number;
    width: number;
    draft: number;
    layout: SidebarLayout;
  } | null>(null);
  const [resizing, setResizing] = useState(false);
  const signedIn = isLoaded && isSignedIn;
  const verifiedWorkspaceEmail = user?.primaryEmailAddress?.verification?.status === "verified";
  const workspaceOwner = signedIn && verifiedWorkspaceEmail ? (user?.id ?? null) : null;
  const [workspaceMatches, setWorkspaceMatches] = useState<{
    owner: string;
    items: AvailableWorkspace[];
  } | null>(null);
  const [workspaceJoinOwner, setWorkspaceJoinOwner] = useState<string | null>(null);
  const availableWorkspaces =
    workspaceMatches?.owner === workspaceOwner ? workspaceMatches.items : [];
  const workspaceJoinOpen = workspaceOwner !== null && workspaceJoinOwner === workspaceOwner;
  useEffect(() => {
    let cancelled = false;
    setWorkspaceMatches(null);
    setWorkspaceJoinOwner(null);
    if (!workspaceOwner) return;
    const accountId = workspaceOwner;
    void import("@/lib/workspace-join.functions")
      .then(({ findAvailableWorkspaces }) =>
        cancelled ? [] : findAvailableWorkspaces({ data: { expectedUserId: accountId } }),
      )
      .then((results) => {
        if (cancelled) return;
        setWorkspaceMatches({ owner: accountId, items: results });
        if (!results.length) return;
        // One introductory prompt per account and browser. The server is still
        // the sole authority for matching domain and available workspaces.
        const key = "kova:workspace-join-intro:" + accountId;
        try {
          if (window.localStorage.getItem(key)) return;
          window.localStorage.setItem(key, "shown");
        } catch {
          /* A blocked storage API should not prevent a useful prompt. */
        }
        setWorkspaceJoinOwner(accountId);
      })
      .catch(() => {
        if (!cancelled) setWorkspaceMatches(null);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceOwner]);
  // Saved chats arrive from the server after sign-in, so an empty list can mean they are still on the way.
  const chatsSyncing = signedIn && chatHistoryView(user?.id ?? null)?.ready !== true;
  const railOwner = signedIn ? user?.id : undefined;
  const layout =
    railPreferences.owner === railOwner ? railPreferences.layout : { ...DEFAULT_SIDEBAR_LAYOUT };
  const railShortcuts = layout.shortcuts;
  const railDialogOpen = Boolean(railOwner && railDialogOwner === railOwner);
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  // Keep the composer and navigation shell on the first paint. Once the
  // current account's history arrives, render the expensive row tree at
  // transition priority after a paint opportunity. Search still uses the
  // complete, current-account history immediately when explicitly opened.
  const historyOwner = signedIn ? (user?.id ?? null) : null;
  const hasHistory = conversations.length > 0;
  const [historyPaintOwner, setHistoryPaintOwner] = useState<string | null>(null);
  const historyDeferred =
    pathname === "/" && historyOwner !== null && hasHistory && historyPaintOwner !== historyOwner;
  useEffect(() => {
    if (!historyDeferred) return;
    return afterFirstPaint(window, () => {
      startTransition(() => setHistoryPaintOwner(historyOwner));
    });
  }, [historyDeferred, historyOwner]);
  const availableShortcuts = SIDEBAR_ITEMS.filter(
    (shortcut) => shortcut.id !== "maps" || mapsReleaseApproved,
  );
  const sidebarStyle = {
    ...sidebarColors(layout.color),
    "--sidebar-expanded": `${layout.width}px`,
  } as React.CSSProperties;
  const collapsed = !open;
  useLayoutEffect(() => {
    const trigger = railKeyboardTriggerRef.current;
    railKeyboardTriggerRef.current = null;
    if (!open || !trigger || navigationCovered || compactOnly || isMobileViewport()) return;
    return focusReopenedSidebar(
      trigger,
      () =>
        drawerRef.current?.querySelector<HTMLElement>('[aria-label="Collapse sidebar"]') ?? null,
    );
  }, [open, navigationCovered, compactOnly, pathname]);
  const chatActionContext = `${user?.id ?? ""}:${isLoaded}:${isSignedIn}:${pathname}:${open}`;
  const chatActionContextRef = useRef(chatActionContext);
  chatActionContextRef.current = chatActionContext;
  useEffect(() => {
    renameReturnFocusRef.current = null;
    archiveReturnFocusRef.current = null;
  }, [chatActionContext]);
  useEffect(() => {
    const cancelPinFocus = () => {
      const pending = pinReturnFocusRef.current;
      if (pending?.frame !== null && pending?.frame !== undefined)
        window.cancelAnimationFrame(pending.frame);
      pinReturnFocusRef.current = null;
    };
    const relinquishPinFocus = (event: Event) => {
      const pending = pinReturnFocusRef.current;
      if (!pending || !(event.target instanceof Node)) return;
      if (event.type === "focusin" && event.target === document.body) return;
      if (pending.menu?.contains(event.target) || pending.trigger?.contains(event.target)) return;
      cancelPinFocus();
    };
    document.addEventListener("focusin", relinquishPinFocus, true);
    document.addEventListener("pointerdown", relinquishPinFocus, true);
    return () => {
      cancelPinFocus();
      document.removeEventListener("focusin", relinquishPinFocus, true);
      document.removeEventListener("pointerdown", relinquishPinFocus, true);
    };
  }, [chatActionContext]);

  const quickTogglePin = (conversation: Conversation) => {
    if (!onTogglePin) return;
    const context = chatActionContextRef.current;
    onTogglePin(conversation.id);
    // Moving between Recent and Pinned can remount the row. Restore keyboard
    // focus to the same chat's new quick-pin button only in the same sidebar.
    window.requestAnimationFrame(() => {
      if (context !== chatActionContextRef.current) return;
      const next = chatPinRefs.current.get(conversation.id);
      if (next?.isConnected) next.focus({ preventScroll: true });
    });
  };

  const beginPin = (conversation: Conversation, item: HTMLElement) => {
    if (!onTogglePin || chatActionContextRef.current !== chatActionContext) return;
    pinReturnFocusRef.current = {
      id: conversation.id,
      context: chatActionContext,
      url: window.location.href,
      group: conversation.pinned ? "sidebar-chats-heading" : "sidebar-pinned-heading",
      trigger: chatOptionsRefs.current.get(conversation.id) ?? null,
      menu: item.closest<HTMLElement>('[role="menu"]'),
      frame: null,
    };
    onTogglePin(conversation.id);
  };
  const closePinMenu = (id: string, event: Event) => {
    const pending = pinReturnFocusRef.current;
    if (!pending || pending.id !== id) return false;
    event.preventDefault();
    if (pending.frame !== null) window.cancelAnimationFrame(pending.frame);
    // The row can remount in another group. Resolve its new Actions trigger only after
    // the closing menu's focus scope has finished; never retain the detached old node.
    pending.frame = window.requestAnimationFrame(() => {
      if (pinReturnFocusRef.current !== pending) return;
      pinReturnFocusRef.current = null;
      if (pending.context !== chatActionContextRef.current || pending.url !== window.location.href)
        return;
      const target = chatOptionsRefs.current.get(pending.id);
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        active !== pending.trigger &&
        active !== target &&
        !pending.menu?.contains(active)
      )
        return;
      const heading =
        drawerRef.current?.querySelector<HTMLElement>(`#${pending.group}`) ??
        drawerRef.current?.querySelector<HTMLElement>(
          "#sidebar-chats-heading, #sidebar-pinned-heading",
        );
      const next = [target, heading].find(
        (element) =>
          element?.isConnected &&
          element.offsetParent !== null &&
          !element.closest('[inert], [aria-hidden="true"]') &&
          !element.matches(":disabled"),
      );
      next?.focus({ preventScroll: true });
    });
    return true;
  };

  const connectionView = useRouterState({
    select: (state) => new URLSearchParams(state.location.searchStr).get("connection_view"),
  });
  const isOn = (path: string) => {
    const [base, query] = path.split("?");
    if (base === "/apps")
      return (
        pathname === base && connectionView === new URLSearchParams(query).get("connection_view")
      );
    return pathname === base || pathname.startsWith(`${base}/`);
  };

  useEffect(() => {
    const refresh = () => {
      setRailPreferences({
        owner: railOwner,
        layout: readSidebarLayout(safeBrowserStorage("localStorage"), railOwner),
      });
      setRailSaveError("");
    };
    refresh();
    setRailDialogOwner(null);
    resizeRef.current = null;
    setResizing(false);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === sidebarLayoutKey(railOwner)) refresh();
    };
    const onCleared = (event: Event) => {
      if (isPrincipalBrowserStorageClearedEvent(event, railOwner)) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, onCleared);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, onCleared);
    };
  }, [railOwner]);

  useEffect(() => {
    const dialog = railDialogRef.current;
    if (railDialogOpen && dialog && !dialog.open) dialog.showModal();
    else if (!railDialogOpen && dialog?.open) dialog.close();
  }, [railDialogOpen]);

  const openRailPersonalization = (trigger: HTMLElement) => {
    if (!railOwner) return;
    railReturnFocusRef.current = trigger;
    setRailSaveError("");
    setRailDialogOwner(railOwner);
  };
  const closeRailPersonalization = () => {
    railDialogRef.current?.close();
    setRailDialogOwner(null);
    const trigger = railReturnFocusRef.current;
    if (trigger?.isConnected && trigger.offsetParent !== null && !trigger.closest("[inert]"))
      trigger.focus({ preventScroll: true });
  };
  const changeLayout = (patch: Partial<SidebarLayout>) => {
    if (!railOwner) return;
    const next = { ...layout, ...patch };
    setRailPreferences({ owner: railOwner, layout: next });
    setRailSaveError(
      saveSidebarLayout(safeBrowserStorage("localStorage"), railOwner, next)
        ? ""
        : "Your choices apply now, but this browser could not save them. Try again to keep them after reload.",
    );
  };
  const changeRailShortcuts = (shortcuts: readonly SidebarShortcutId[]) =>
    changeLayout({ shortcuts: [...shortcuts] });
  const openChatSearch = (event?: { currentTarget: HTMLElement }) => {
    cancelPendingSelection();
    if (event?.currentTarget) searchReturnFocusRef.current = event.currentTarget;
    setSearchOpen(true);
  };
  const searchButton = (rail = false) => {
    const button = (
      <button
        type="button"
        className={
          rail ? "kova-rail-button kova-header-search" : "kova-header-button kova-header-search"
        }
        aria-label="Search chats"
        aria-haspopup="dialog"
        aria-expanded={searchOpen}
        onClick={openChatSearch}
      >
        <SearchGlyph aria-hidden="true" />
      </button>
    );
    return rail ? <RailTooltip label="Search chats">{button}</RailTooltip> : button;
  };

  const cancelPendingSelection = useCallback(() => {
    if (selectTimerRef.current !== null) window.clearTimeout(selectTimerRef.current);
    selectTimerRef.current = null;
  }, []);
  useEffect(() => cancelPendingSelection, [cancelPendingSelection]);
  useEffect(() => {
    if (!open) cancelPendingSelection();
  }, [open, cancelPendingSelection]);
  useEffect(() => {
    cancelPendingSelection();
    renameOperationRef.current = null;
    setRenameChat(null);
    setProjectChat(null);
    setRenamePending(false);
    setRenameError("");
    setSearchQuery("");
    setSearchOpen(false);
  }, [user?.id, isLoaded, isSignedIn, cancelPendingSelection]);
  useLayoutEffect(() => {
    const media = window.matchMedia(SIDEBAR_DRAWER_QUERY);
    const update = () => setMobileViewport(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const dialog = renameDialogRef.current;
    if (renameChat && dialog && !dialog.open) dialog.showModal();
    else if (!renameChat && dialog?.open) dialog.close();
  }, [renameChat]);

  const swipeToggleRef = useRef(onToggle);
  useEffect(() => {
    swipeToggleRef.current = onToggle;
  }, [onToggle]);

  useEffect(() => {
    if (open) return;
    let gesture: { id: number; x: number; y: number; time: number } | null = null;
    const reset = () => {
      gesture = null;
    };
    const start = (event: TouchEvent) => {
      reset();
      const target = event.target;
      if (
        !isMobileViewport() ||
        event.touches.length !== 1 ||
        !(target instanceof Element) ||
        !target.closest(".kova-assistant, .kova-app-shell") ||
        target.closest(
          'button, a, input, textarea, select, [role="button"], [role="link"], [role="slider"], [contenteditable]:not([contenteditable="false"])',
        ) ||
        document.querySelector('[aria-modal="true"], dialog[open]') ||
        !window.getSelection()?.isCollapsed
      )
        return;
      // Native horizontal scrollers (code, tables, carousels) retain their gesture.
      for (let element: Element | null = target; element; element = element.parentElement) {
        if (
          element.scrollWidth > element.clientWidth + 1 &&
          /^(auto|scroll)$/.test(getComputedStyle(element).overflowX)
        )
          return;
      }
      const touch = event.touches[0];
      if (touch.clientX > 32) return;
      gesture = {
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        time: event.timeStamp,
      };
    };
    const move = (event: TouchEvent) => {
      if (!gesture) return;
      const touch = event.touches[0];
      if (
        event.touches.length !== 1 ||
        touch.identifier !== gesture.id ||
        !isMobileViewport() ||
        !window.getSelection()?.isCollapsed ||
        document.querySelector('[aria-modal="true"], dialog[open]')
      ) {
        reset();
        return;
      }
      const dx = touch.clientX - gesture.x;
      const dy = Math.abs(touch.clientY - gesture.y);
      if (event.timeStamp - gesture.time > 750 || dx < -24 || (dy > 24 && dy > Math.abs(dx))) {
        reset();
        return;
      }
      // Open only from the leading edge so ordinary horizontal gestures stay native.
      if (isClearSidebarSwipe({ dx, dy, elapsedMs: event.timeStamp - gesture.time })) {
        reset();
        swipeToggleRef.current();
      }
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", reset);
    document.addEventListener("touchcancel", reset);
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", reset);
      document.removeEventListener("touchcancel", reset);
    };
  }, [open]);

  // Close the mobile drawer with a deliberate left swipe, without stealing
  // vertical scrolling or horizontal gestures from nested scrollable controls.
  useEffect(() => {
    if (!open) return;
    const drawer = drawerRef.current;
    if (!drawer) return;
    let start: { id: number; x: number; y: number; time: number } | null = null;
    const onStart = (event: TouchEvent) => {
      start = null;
      if (
        !isMobileViewport() ||
        drawer.inert ||
        event.touches.length !== 1 ||
        !window.getSelection()?.isCollapsed
      )
        return;
      const target = event.target;
      if (
        !(target instanceof Element) ||
        target.closest(
          'button:not(.kova-chat-row-main), a, input, textarea, select, [role="button"], [role="link"], [role="slider"], [contenteditable="true"]',
        )
      )
        return;
      for (let el: Element | null = target; el && el !== drawer; el = el.parentElement) {
        if (
          el.scrollWidth > el.clientWidth + 1 &&
          /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)
        )
          return;
      }
      const t = event.touches[0];
      start = { id: t.identifier, x: t.clientX, y: t.clientY, time: event.timeStamp };
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      if (
        drawer.inert ||
        event.touches.length !== 1 ||
        !window.getSelection()?.isCollapsed ||
        event.timeStamp - start.time > 700
      ) {
        start = null;
        return;
      }
      const t = event.touches[0];
      if (t.identifier !== start.id) {
        start = null;
        return;
      }
      const dx = t.clientX - start.x;
      const dy = Math.abs(t.clientY - start.y);
      if (dy > 32 && dy > Math.abs(dx)) {
        start = null;
        return;
      }
      if (isClearSidebarSwipe({ dx: -dx, dy, elapsedMs: event.timeStamp - start.time })) {
        start = null;
        swipeToggleRef.current();
      }
    };
    const reset = () => {
      start = null;
    };
    drawer.addEventListener("touchstart", onStart, { passive: true });
    drawer.addEventListener("touchmove", onMove, { passive: true });
    drawer.addEventListener("touchend", reset);
    drawer.addEventListener("touchcancel", reset);
    return () => {
      drawer.removeEventListener("touchstart", onStart);
      drawer.removeEventListener("touchmove", onMove);
      drawer.removeEventListener("touchend", reset);
      drawer.removeEventListener("touchcancel", reset);
    };
  }, [open]);

  useEffect(() => {
    const openSearch = () => {
      if (searchDialogRef.current?.open) {
        searchInputRef.current?.focus({ preventScroll: true });
        return;
      }
      if (document.querySelector('[aria-modal="true"]:not(.kova-sidebar), dialog[open]')) return;
      searchReturnFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSearchOpen(true);
    };
    window.addEventListener("kova-open-search", openSearch);
    return () => window.removeEventListener("kova-open-search", openSearch);
  }, []);

  useEffect(() => {
    if (
      !open ||
      !mobileViewport ||
      navigationCovered ||
      confirmDelete ||
      renameChat ||
      projectChat ||
      mobileChatMenuId
    )
      return;
    const { CloseWatcher } = window as Window & {
      CloseWatcher?: new () => EventTarget & { destroy: () => void };
    };
    const closeDrawer = (event?: Event) => {
      if (
        document.querySelector(
          '[aria-modal="true"]:not(.kova-sidebar), [role="menu"][data-state="open"]',
        )
      )
        return;
      event?.preventDefault();
      swipeToggleRef.current();
    };
    if (nativeKovaPlatform() === "android") {
      sendNativeKovaMessage({ action: "watch-back", active: true });
      window.addEventListener(KOVA_NATIVE_BACK, closeDrawer);
      return () => {
        sendNativeKovaMessage({ action: "watch-back", active: false });
        window.removeEventListener(KOVA_NATIVE_BACK, closeDrawer);
      };
    }
    if (!CloseWatcher) return;
    const watcher = new CloseWatcher();
    watcher.addEventListener("close", () => closeDrawer());
    return () => watcher.destroy();
  }, [
    open,
    mobileViewport,
    navigationCovered,
    confirmDelete,
    renameChat,
    projectChat,
    mobileChatMenuId,
  ]);

  useEffect(() => {
    if (!open || !mobileViewport) return;
    navigationOwnsFocusRef.current = false;
    lastFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const content = drawerRef.current
      ?.closest(".kova-assistant, .kova-app-shell")
      ?.querySelector<HTMLElement>(".kova-chat-main, .kova-app-content, .spec400-images");
    const previousInert = content?.inert ?? false;
    if (content) content.inert = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Opening motion can leave the close control unfocusable during this effect.
    // Wait for a visible commit and confirm focus actually moved; a later user
    // action or a closing drawer always cancels this bounded opening request.
    const drawer = drawerRef.current;
    const openingSource = lastFocusedRef.current;
    const focusDeadline = window.performance.now() + 500;
    let openingFocusFrame: number | null = null;
    let openingFocusCancelled = false;
    let openingFocusAttempts = 0;
    const cancelOpeningFocus = () => {
      openingFocusCancelled = true;
      if (openingFocusFrame !== null) window.cancelAnimationFrame(openingFocusFrame);
      openingFocusFrame = null;
    };
    const focusOpeningControl = () => {
      openingFocusFrame = null;
      if (
        openingFocusCancelled ||
        !drawer?.isConnected ||
        drawerRef.current !== drawer ||
        drawer.dataset.state !== "open" ||
        !isMobileViewport()
      )
        return;
      const active = document.activeElement;
      if (
        active !== document.body &&
        active !== document.documentElement &&
        active !== openingSource
      )
        return;
      const close = drawer.querySelector<HTMLButtonElement>('[aria-label="Close sidebar"]');
      openingFocusAttempts += 1;
      if (
        close?.isConnected &&
        !close.disabled &&
        !close.closest("[inert]") &&
        close.offsetParent !== null &&
        getComputedStyle(close).visibility === "visible"
      ) {
        close.focus({ preventScroll: true });
        if (document.activeElement === close) return;
      }
      if (openingFocusAttempts < 60 && window.performance.now() < focusDeadline)
        openingFocusFrame = window.requestAnimationFrame(focusOpeningControl);
    };
    const onOpeningFocusMoved = (event: FocusEvent) => {
      if (event.target === document.body || event.target === document.documentElement) return;
      cancelOpeningFocus();
    };
    document.addEventListener("pointerdown", cancelOpeningFocus, true);
    document.addEventListener("keydown", cancelOpeningFocus, true);
    document.addEventListener("focusin", onOpeningFocusMoved, true);
    openingFocusFrame = window.requestAnimationFrame(focusOpeningControl);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || drawerRef.current?.inert) return;
      const nested =
        event.target instanceof Element
          ? event.target.closest('[role="menu"], [role="dialog"], [role="alertdialog"], dialog')
          : null;
      if (nested && nested !== drawerRef.current) return;
      if (event.key === "Escape") {
        event.preventDefault();
        swipeToggleRef.current();
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const items = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (!items.length) return;
      const [first] = items;
      const last = items[items.length - 1];
      const outsideDrawer = !drawerRef.current.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || outsideDrawer)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || outsideDrawer)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelOpeningFocus();
      document.removeEventListener("pointerdown", cancelOpeningFocus, true);
      document.removeEventListener("keydown", cancelOpeningFocus, true);
      document.removeEventListener("focusin", onOpeningFocusMoved, true);
      document.body.style.overflow = previousOverflow;
      if (content) content.inert = previousInert;
      document.removeEventListener("keydown", onKeyDown);
      if (navigationOwnsFocusRef.current) return;
      requestAnimationFrame(() => {
        // A newly opened account dialog owns focus; do not pull it back underneath.
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        const active = document.activeElement;
        if (
          active &&
          active !== document.body &&
          active !== document.documentElement &&
          !drawer?.contains(active)
        )
          return;
        const previous = lastFocusedRef.current;
        if (previous?.isConnected && previous.offsetParent !== null) previous.focus();
        else
          document
            .querySelector<HTMLElement>(
              '[aria-label="Open menu"], [aria-label="Open sidebar"], [aria-label="Toggle sidebar"]',
            )
            ?.focus();
      });
    };
  }, [open, mobileViewport]);

  useEffect(() => {
    if (!open || mobileViewport) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.key !== "Escape" ||
        (event.target instanceof Element &&
          event.target.closest('[role="menu"], [role="dialog"], dialog'))
      )
        return;
      event.preventDefault();
      swipeToggleRef.current();
      requestAnimationFrame(() => {
        if (signedIn) expandButtonRef.current?.focus();
        else document.querySelector<HTMLElement>('[aria-label="Open sidebar"]')?.focus();
      });
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, mobileViewport, signedIn]);

  const closeAfterMobileNavigation = (destination?: string) => {
    cancelPendingSelection();
    if (!open || !isMobileViewport()) return;
    // Persist before the router can replace this drawer with its loading screen.
    try {
      safeBrowserStorage("localStorage")?.setItem("kova-mobile-sidebar-open", "0");
    } catch {
      // The in-memory drawer still closes when storage is unavailable.
    }
    if (destination)
      navigationOwnsFocusRef.current = requestDrawerNavigationFocus({
        destination,
        source: drawerRef.current,
      });
    swipeToggleRef.current();
  };
  const closeRename = () => {
    const returnFocus = renameReturnFocusRef.current;
    renameReturnFocusRef.current = null;
    renameDialogRef.current?.close();
    setRenameChat(null);
    if (returnFocus?.context === chatActionContextRef.current)
      restoreChatActionFocus(returnFocus.target, drawerRef.current);
  };
  const keepRename = () => {
    setRenameDiscard(false);
    requestAnimationFrame(() => renameInputRef.current?.focus());
  };
  const requestCloseRename = () => {
    if (renamePending) return;
    if (renameTitle !== renameChat?.title) setRenameDiscard(true);
    else closeRename();
  };
  const beginRename = (conversation: Conversation, trigger?: HTMLButtonElement) => {
    if (renamePending) return;
    cancelPendingSelection();
    renameReturnFocusRef.current = {
      target: trigger ?? chatOptionsRefs.current.get(conversation.id) ?? null,
      context: chatActionContextRef.current,
    };
    setRenameChat(conversation);
    setRenameDiscard(false);
    setRenameTitle(conversation.title);
    setRenameError("");
  };
  const navRow = (active = false) => `kova-nav-row ${active ? "is-active" : ""}`;
  const icon = (Icon: SidebarGlyph) => (
    <span className="kova-sidebar-icon" aria-hidden="true">
      <Icon />
    </span>
  );
  const navLink = (to: string, english: string, Icon: SidebarGlyph, badge?: string) => {
    const label = t(english);
    return (
      <Link
        key={to}
        to={to.split("?")[0] as never}
        search={
          to.includes("?")
            ? (Object.fromEntries(new URLSearchParams(to.split("?")[1])) as never)
            : undefined
        }
        className={navRow(isOn(to))}
        aria-current={isOn(to) ? "page" : undefined}
        aria-label={collapsed ? label : undefined}
        title={collapsed ? label : undefined}
        onClick={(event) => {
          if (
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          closeAfterMobileNavigation(to);
        }}
      >
        {icon(Icon)}
        <span className="kova-sidebar-label">{label}</span>
        {badge ? <span className="kova-sidebar-badge">{badge}</span> : null}
      </Link>
    );
  };
  const railLink = (to: string, english: string, Icon: SidebarGlyph) => {
    const label = t(english);
    return (
      <RailTooltip key={to} label={label}>
        <Link
          to={to.split("?")[0] as never}
          search={
            to.includes("?")
              ? (Object.fromEntries(new URLSearchParams(to.split("?")[1])) as never)
              : undefined
          }
          className="kova-rail-button relative"
          aria-label={label}
          aria-current={isOn(to) ? "page" : undefined}
        >
          <Icon aria-hidden="true" />
        </Link>
      </RailTooltip>
    );
  };

  const query = searchOpen ? searchQuery.trim() : "";
  const savedConversations =
    signedIn && (!historyDeferred || searchOpen)
      ? conversations.filter((chat) => !pendingDeleteIds.has(chat.id))
      : [];
  const searchResults = query
    ? searchConversations(savedConversations, query, { matchAny: true })
    : null;
  const searchClose = (
    <button type="button" aria-label="Close chat search" onClick={closeChatSearch}>
      {mobileViewport ? <ArrowLeft aria-hidden="true" /> : <X aria-hidden="true" />}
    </button>
  );
  const pinned = historyDeferred
    ? []
    : savedConversations
        .filter((conversation) => conversation.pinned)
        .sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0));
  const recents = historyDeferred
    ? []
    : savedConversations
        .filter((conversation) => !conversation.pinned)
        .sort((a, b) => b.updatedAt - a.updatedAt);

  const heldMenu =
    mobileViewport && mobileChatMenuId !== null && heldChatRef.current === mobileChatMenuId;
  const chatRow = (conversation: Conversation) => (
    <div
      key={conversation.id}
      className={`kova-chat-row group ${activeId === conversation.id ? "is-active" : ""} ${mobileChatMenuId === conversation.id ? "is-mobile-menu-open" : ""}`}
    >
      <button
        type="button"
        className="kova-chat-row-main"
        onPointerDown={(event) => {
          selectionPointerTypeRef.current = event.pointerType;
          heldChatRef.current = null;
          cancelChatHold();
          if (event.pointerType !== "touch" || !event.isPrimary || !isMobileViewport()) return;
          const { clientX: x, clientY: y } = event;
          chatHoldRef.current = {
            x,
            y,
            timer: window.setTimeout(() => {
              chatHoldRef.current = null;
              heldChatRef.current = conversation.id;
              try {
                if (!sendNativeKovaMessage({ action: "haptic" })) navigator.vibrate?.(12);
              } catch {
                // Haptics are optional and unavailable on some devices.
              }
              setMobileChatMenuId(conversation.id);
            }, 400),
          };
        }}
        onPointerMove={(event) => {
          const hold = chatHoldRef.current;
          if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10)
            cancelChatHold();
        }}
        onTouchEnd={(event) => {
          // Suppress the synthetic tap that can land on the newly mounted overlay.
          if (heldChatRef.current === conversation.id && event.cancelable) event.preventDefault();
        }}
        onPointerUp={cancelChatHold}
        onPointerLeave={cancelChatHold}
        onPointerCancel={cancelChatHold}
        onContextMenu={(event) => {
          if (selectionPointerTypeRef.current === "touch" && isMobileViewport())
            event.preventDefault();
        }}
        onClick={(event) => {
          if (heldChatRef.current === conversation.id && event.detail > 0) {
            event.preventDefault();
            return;
          }
          const pointerType = selectionPointerTypeRef.current;
          const fineMouse =
            pointerType === "mouse" ||
            (pointerType === null &&
              window.matchMedia("(hover: hover) and (pointer: fine)").matches);
          cancelPendingSelection();
          const select = () => {
            selectTimerRef.current = null;
            closeAfterMobileNavigation("/");
            onSelect(conversation.id);
          };
          // Keep double-click rename on the current page; keyboard and touch stay immediate.
          if (onRename && event.detail > 0 && fineMouse && !isMobileViewport())
            selectTimerRef.current = window.setTimeout(select, 350);
          else select();
        }}
        onDoubleClick={(event) => {
          if (
            !onRename ||
            renamePending ||
            selectionPointerTypeRef.current === "touch" ||
            selectionPointerTypeRef.current === "pen" ||
            (selectionPointerTypeRef.current === null &&
              !window.matchMedia("(hover: hover) and (pointer: fine)").matches)
          )
            return;
          event.preventDefault();
          beginRename(conversation, event.currentTarget);
        }}
        aria-label={`${t("Open chat")} ${conversation.title}`}
        aria-current={activeId === conversation.id ? "page" : undefined}
        aria-description={
          unreadReplyIds?.has(conversation.id) && activeId !== conversation.id
            ? "Unread reply"
            : undefined
        }
      >
        <span className="truncate">{conversation.title}</span>
        {unreadReplyIds?.has(conversation.id) && activeId !== conversation.id && (
          <span className="kova-chat-unread-dot" data-testid="chat-unread-dot" aria-hidden="true" />
        )}
      </button>
      {onTogglePin ? (
        <button
          type="button"
          className={`kova-chat-quick-pin${conversation.pinned ? " is-pinned" : ""}`}
          ref={(element) => {
            if (element) chatPinRefs.current.set(conversation.id, element);
            else chatPinRefs.current.delete(conversation.id);
          }}
          title={conversation.pinned ? "Unpin chat" : "Pin chat"}
          aria-label={`${conversation.pinned ? "Unpin" : "Pin"} ${conversation.title}`}
          aria-pressed={Boolean(conversation.pinned)}
          data-pinned={conversation.pinned ? "true" : "false"}
          onClick={(event) => {
            event.stopPropagation();
            quickTogglePin(conversation);
          }}
        >
          <Pin aria-hidden="true" fill={conversation.pinned ? "currentColor" : "none"} />
        </button>
      ) : null}
      {heldMenu &&
        mobileChatMenuId === conversation.id &&
        createPortal(<div aria-hidden="true" className="kova-held-chat-backdrop" />, document.body)}
      <DropdownMenu
        modal={false}
        open={mobileViewport ? mobileChatMenuId === conversation.id : undefined}
        onOpenChange={
          mobileViewport
            ? (isOpen) =>
                setMobileChatMenuId((current) =>
                  isOpen ? conversation.id : current === conversation.id ? null : current,
                )
            : undefined
        }
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="kova-chat-options"
            onPointerDown={(event) => {
              // In a narrow drawer the menu can cover its trigger. Wait for click so
              // releasing the opening press cannot select an action underneath it.
              if (mobileViewport && event.button === 0 && !event.ctrlKey) event.preventDefault();
            }}
            onClick={(event) => {
              if (!mobileViewport || event.ctrlKey || event.button !== 0) return;
              heldChatRef.current = null;
              setMobileChatMenuId((current) =>
                current === conversation.id ? null : conversation.id,
              );
            }}
            ref={(element) => {
              if (element) chatOptionsRefs.current.set(conversation.id, element);
              else chatOptionsRefs.current.delete(conversation.id);
            }}
            aria-label={`Options for ${conversation.title}`}
          >
            <Ellipsis aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={mobileViewport ? "bottom" : "right"}
          align={mobileViewport ? "end" : "center"}
          sideOffset={mobileViewport ? 10 : 14}
          collisionPadding={12}
          className="kova-sidebar-chat-menu"
          data-held-chat={(heldMenu && mobileChatMenuId === conversation.id) || undefined}
          data-sidebar-menu-placement="floating"
          onInteractOutside={(event) => {
            // Releasing a touch can focus the held row after the menu opens.
            const target = event.target;
            if (
              heldChatRef.current === conversation.id &&
              target instanceof Element &&
              target.closest(".kova-chat-row-main")
            )
              event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            if (closePinMenu(conversation.id, event)) return;
            const pending = archiveReturnFocusRef.current;
            if (pending?.id !== conversation.id) return;
            archiveReturnFocusRef.current = null;
            event.preventDefault();
            if (pending.context === chatActionContextRef.current)
              restoreChatActionFocus(
                chatOptionsRefs.current.get(conversation.id) ?? null,
                drawerRef.current,
              );
          }}
        >
          {heldMenu && mobileChatMenuId === conversation.id && (
            <HeldChatPreview conversation={conversation} />
          )}
          {onRename ? (
            <DropdownMenuItem onClick={() => beginRename(conversation)}>
              <Pencil aria-hidden="true" />
              Rename
            </DropdownMenuItem>
          ) : null}
          {onTogglePin ? (
            <DropdownMenuItem onClick={(event) => beginPin(conversation, event.currentTarget)}>
              {conversation.pinned ? <PinOff /> : <Pin />}
              {conversation.pinned ? "Unpin" : "Pin"}
            </DropdownMenuItem>
          ) : null}
          {(onShare || onDuplicate) && <DropdownMenuSeparator />}
          {onShare ? (
            <DropdownMenuItem onClick={() => onShare(conversation.id)}>
              <Share2 />
              Share
            </DropdownMenuItem>
          ) : null}
          {onDuplicate ? (
            <DropdownMenuItem onClick={() => onDuplicate(conversation.id)}>
              <CopyIcon />
              Duplicate
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          {mobileViewport && onArchived && railOwner ? (
            <DropdownMenuItem
              disabled={!deleteReady}
              onSelect={() => {
                const owner = railOwner;
                const context = chatActionContextRef.current;
                archiveReturnFocusRef.current = { id: conversation.id, context };
                void Promise.resolve(archiveConversation(owner, conversation))
                  .then((saved) => {
                    if (accountRef.current !== owner) return;
                    if (!saved) throw new Error("archive_failed");
                    onArchived(conversation.id);
                    toast.success("Chat archived");
                  })
                  .catch(() => {
                    if (accountRef.current === owner)
                      toast.error("Could not archive this chat. Try again.");
                  });
              }}
            >
              <Archive aria-hidden="true" />
              Archive
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            className="text-destructive"
            disabled={!deleteReady}
            title={!deleteReady ? "Chat history is not ready to save changes yet." : undefined}
            onClick={() =>
              mobileViewport ? setConfirmDelete(conversation) : onDelete(conversation.id)
            }
          >
            <Trash2 />
            Delete
          </DropdownMenuItem>
          {signedIn && user?.id ? (
            <>
              <DropdownMenuSeparator />
              <ChatProjectSubmenu
                ownerId={user.id}
                onSelect={(projectId) => {
                  cancelPendingSelection();
                  setProjectChoice(projectId);
                  setProjectChat(conversation);
                }}
              />
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const { profile: accountProfile } = useAccountProfile(isLoaded ? (user?.id ?? null) : null);
  const accountName =
    accountProfile?.name || user?.fullName || user?.firstName || user?.username || null;
  const accountEmail = user?.email || null;
  const displayName = !isLoaded
    ? "Loading account…"
    : accountName || accountEmail || "Account details unavailable";
  const avatarUrl = isLoaded
    ? accountProfile?.photo === undefined
      ? user?.imageUrl
      : accountProfile.photo
    : null;
  const accountInitial = isLoaded && accountName ? accountName.charAt(0).toUpperCase() : null;
  const planLabel =
    tierStatus === "loading"
      ? "Loading plan…"
      : tierStatus === "ready"
        ? tier === "pro"
          ? "Pro"
          : tier === "plus"
            ? "Plus"
            : "Free"
        : "Plan unavailable";

  const [helpMenuGeometry, setHelpMenuGeometry] = useState({ height: 0, alignOffset: 0 });
  const matchAccountMenuHeight = useCallback((submenu: HTMLDivElement | null) => {
    if (!submenu) return;
    const triggerId = submenu.getAttribute("aria-labelledby");
    const trigger = triggerId ? document.getElementById(triggerId) : null;
    const accountMenu = trigger?.closest<HTMLElement>(".kova-profile-menu");
    if (!trigger || !accountMenu) return;
    const syncHeight = () => {
      const height = accountMenu.offsetHeight;
      const alignOffset = (trigger.offsetHeight - height) / 2;
      setHelpMenuGeometry((current) =>
        current.height === height && current.alignOffset === alignOffset
          ? current
          : { height, alignOffset },
      );
    };
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(accountMenu);
    observer.observe(trigger);
    return () => observer.disconnect();
  }, []);

  const renderHelpSubmenu = () => (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <CircleHelp aria-hidden="true" />
        Help
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          alignOffset={helpMenuGeometry.alignOffset}
          sideOffset={24}
          style={{ height: helpMenuGeometry.height || undefined }}
          className="kova-profile-help-menu"
          ref={matchAccountMenuHeight}
        >
          <DropdownMenuItem onSelect={onOpenHelp}>
            <CircleHelp aria-hidden="true" /> Help center
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onOpenSettings("data")}>
            <ShieldCheck aria-hidden="true" /> Privacy center
          </DropdownMenuItem>
          {!isIOSApp && (
            <>
              <DropdownMenuItem asChild>
                <Link to="/changelog">
                  <ListChecks aria-hidden="true" /> Release notes
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/download">
                  <Download aria-hidden="true" /> Download apps
                </Link>
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem onSelect={() => onOpenSettings("shortcuts")}>
            <Keyboard aria-hidden="true" /> Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/terms">
              <FileText aria-hidden="true" /> Terms of Service
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/privacy">
              <Info aria-hidden="true" /> Privacy Policy
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/contact-support">
              <Bug aria-hidden="true" /> Report a bug
            </Link>
          </DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );

  const renderAccountMenu = (rail = false) => (
    <DropdownMenuContent
      side={rail ? "right" : "top"}
      align={rail ? "end" : "start"}
      className="kova-profile-menu"
      data-rail={rail}
    >
      <DropdownMenuLabel className="kova-profile-menu-account">
        <span className="kova-profile-menu-avatar" aria-hidden="true">
          {avatarUrl ? <img src={avatarUrl} alt="" /> : accountInitial || <UserRound size={20} />}
        </span>
        <span className="min-w-0">
          <strong className="block truncate">{displayName}</strong>
          <small className="block truncate text-foreground">{planLabel}</small>
          <small className="block truncate text-foreground">
            {accountEmail || "Email unavailable"}
          </small>
        </span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      {!isIOSApp && (
        <DropdownMenuItem asChild>
          <Link to="/pricing" onClick={() => cancelPendingSelection()}>
            <Sparkles aria-hidden="true" />
            {tierStatus === "ready" && tier === "pro" ? "View plans" : "Upgrade plan"}
          </Link>
        </DropdownMenuItem>
      )}
      {availableWorkspaces.length > 0 && (
        <DropdownMenuItem
          onSelect={() => {
            cancelPendingSelection();
            setWorkspaceJoinOwner(workspaceOwner);
          }}
        >
          <Users aria-hidden="true" />
          Find workspaces
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        onSelect={() => {
          cancelPendingSelection();
          onOpenSettings("memory");
        }}
      >
        <CustomizeGlyph aria-hidden="true" />
        Personalization
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          cancelPendingSelection();
          onOpenSettings("personalization");
        }}
      >
        <UserRound aria-hidden="true" />
        Profile
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          cancelPendingSelection();
          onOpenSettings();
        }}
      >
        <SettingsIcon aria-hidden="true" />
        Settings
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {mobileViewport ? (
        <DropdownMenuItem
          onSelect={() => {
            cancelPendingSelection();
            onOpenHelp();
          }}
        >
          <CircleHelp aria-hidden="true" />
          Help
        </DropdownMenuItem>
      ) : (
        renderHelpSubmenu()
      )}
      <DropdownMenuItem
        onSelect={() => {
          cancelPendingSelection();
          setLogoutConfirmOpen(true);
        }}
      >
        <LogOut aria-hidden="true" />
        Log out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );

  return (
    <>
      {workspaceOwner && availableWorkspaces.length > 0 && (
        <Suspense fallback={null}>
          <WorkspaceJoinDialog
            key={workspaceOwner}
            ownerId={workspaceOwner}
            open={workspaceJoinOpen}
            workspaces={availableWorkspaces}
            onClose={() => setWorkspaceJoinOwner(null)}
            onRequested={(teamId, status) => {
              setWorkspaceMatches((current) =>
                current?.owner === workspaceOwner
                  ? {
                      ...current,
                      items: current.items.map((item) =>
                        item.team_id === teamId ? { ...item, request_status: status } : item,
                      ),
                    }
                  : current,
              );
            }}
          />
        </Suspense>
      )}
      {signedIn && (
        <LogoutConfirmDialog
          open={logoutConfirmOpen}
          onOpenChange={setLogoutConfirmOpen}
          onConfirm={() => clerk.signOut()}
        />
      )}
      {railDialogOpen ? (
        <dialog
          ref={railDialogRef}
          className="kova-sidebar-personalization"
          data-ui-reference="chatgpt-settings-dialog"
          aria-labelledby="sidebar-personalization-title"
          aria-describedby="sidebar-personalization-description"
          aria-modal="true"
          onCancel={(event) => {
            event.preventDefault();
            closeRailPersonalization();
          }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < bounds.left ||
              event.clientX > bounds.right ||
              event.clientY < bounds.top ||
              event.clientY > bounds.bottom
            )
              closeRailPersonalization();
          }}
        >
          <div className="kova-sidebar-personalization-heading">
            <h2 id="sidebar-personalization-title">Customize sidebar</h2>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label="Close sidebar customization"
              onClick={closeRailPersonalization}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
          <p id="sidebar-personalization-description">
            Make this space yours. Show the tools you use, choose a color, and adjust the width.
          </p>
          <fieldset>
            <legend>Navigation items</legend>
            {availableShortcuts.map((shortcut) => {
              const Icon = SHORTCUT_ICONS[shortcut.id];
              return (
                <label key={shortcut.id} className="kova-sidebar-shortcut-choice">
                  <Icon aria-hidden="true" />
                  <span>{shortcut.label}</span>
                  <Switch
                    aria-label={shortcut.label}
                    checked={railShortcuts.includes(shortcut.id)}
                    onCheckedChange={(checked) =>
                      changeRailShortcuts(
                        checked
                          ? [...railShortcuts, shortcut.id]
                          : railShortcuts.filter((id) => id !== shortcut.id),
                      )
                    }
                  />
                </label>
              );
            })}
          </fieldset>
          <fieldset className="kova-sidebar-order">
            <legend>Item order</legend>
            {railShortcuts.map((id, index) => {
              const item = availableShortcuts.find((entry) => entry.id === id);
              if (!item) return null;
              return (
                <div key={id}>
                  <span>{item.label}</span>
                  <button
                    type="button"
                    aria-label={`Move ${item.label} up`}
                    disabled={index === 0}
                    onClick={() => {
                      const next = [...railShortcuts];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      changeRailShortcuts(next);
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.label} down`}
                    disabled={index === railShortcuts.length - 1}
                    onClick={() => {
                      const next = [...railShortcuts];
                      [next[index + 1], next[index]] = [next[index], next[index + 1]];
                      changeRailShortcuts(next);
                    }}
                  >
                    ↓
                  </button>
                </div>
              );
            })}
          </fieldset>
          <fieldset className="kova-sidebar-layout-controls">
            <legend>Layout & appearance</legend>
            <label>
              {t("Search chats")}
              <select
                aria-label="Search position"
                value={layout.searchPosition}
                onChange={(event) =>
                  changeLayout({
                    searchPosition: event.target.value as SidebarLayout["searchPosition"],
                  })
                }
              >
                <option value="header">Header icon</option>
                <option value="navigation">Navigation item</option>
              </select>
            </label>
            <label>
              Sidebar width <span>{layout.width}px</span>
              <input
                aria-label="Sidebar width"
                type="range"
                min={240}
                max={420}
                step={1}
                value={layout.width}
                onChange={(event) => changeLayout({ width: Number(event.target.value) })}
              />
            </label>
            <label>
              Sidebar color{" "}
              <input
                aria-label="Sidebar color"
                type="color"
                value={layout.color === "default" ? "#171717" : layout.color}
                onChange={(event) => changeLayout({ color: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="kova-sidebar-color-reset"
              onClick={() => changeLayout({ color: "default" })}
            >
              Use theme color
            </button>
            <label className="kova-sidebar-shortcut-choice">
              <span>{t("New chat")}</span>
              <Switch
                aria-label="Show New chat"
                checked={layout.newChat}
                onCheckedChange={(newChat) => changeLayout({ newChat })}
              />
            </label>
            <label className="kova-sidebar-shortcut-choice">
              <span>{t("Recent chats")}</span>
              <Switch
                aria-label="Show recent chats"
                checked={layout.recentChats}
                onCheckedChange={(recentChats) => changeLayout({ recentChats })}
              />
            </label>
          </fieldset>
          <p className="kova-sidebar-personalization-note">
            Saved for this account in this browser.
          </p>
          {railSaveError ? (
            <p role="alert" className="kova-sidebar-personalization-error">
              {railSaveError}
            </p>
          ) : null}
          <div className="kova-sidebar-personalization-actions">
            <Button
              variant="outline"
              type="button"
              onClick={() => changeLayout({ ...DEFAULT_SIDEBAR_LAYOUT })}
            >
              Reset to default
            </Button>
            <Button type="button" onClick={closeRailPersonalization}>
              Done
            </Button>
          </div>
        </dialog>
      ) : null}
      {projectChat ? (
        <Suspense fallback={null}>
          <ChatProjectDialog
            open
            conversation={projectChat}
            onMoved={onMoved}
            initialProjectId={projectChoice}
            onOpenChange={(value) => {
              if (!value) setProjectChat(null);
            }}
          />
        </Suspense>
      ) : null}
      {renameChat ? (
        <dialog
          ref={renameDialogRef}
          data-kova-dialog-surface
          data-ui-reference="chatgpt-rename-dialog"
          aria-labelledby="rename-chat-title"
          aria-modal="true"
          className="kova-rename-dialog"
          onCancel={(event) => {
            event.preventDefault();
            if (renameDiscard) keepRename();
            else requestCloseRename();
          }}
          onClick={(event) => {
            if (event.target !== event.currentTarget || renamePending) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < bounds.left ||
              event.clientX > bounds.right ||
              event.clientY < bounds.top ||
              event.clientY > bounds.bottom
            )
              requestCloseRename();
          }}
        >
          {renameDiscard && (
            <section
              role="alertdialog"
              aria-labelledby="rename-discard-title"
              aria-describedby="rename-discard-description"
            >
              <h2 id="rename-discard-title" className="text-lg font-semibold">
                Discard name changes?
              </h2>
              <p id="rename-discard-description" className="mt-3 text-sm">
                The saved name for “{renameChat.title}” will stay unchanged.
              </p>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
                <Button
                  variant="outline"
                  ref={keepRenameRef}
                  type="button"
                  className="min-h-11 px-4"
                  onClick={keepRename}
                >
                  Keep editing
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  className="min-h-11 px-4"
                  onClick={closeRename}
                >
                  Discard changes
                </Button>
              </div>
            </section>
          )}
          <form
            hidden={renameDiscard}
            onSubmit={async (event) => {
              event.preventDefault();
              const title = renameTitle.trim();
              if (!title || renamePending || !onRename) return;
              const account = accountRef.current;
              const operation = {};
              renameOperationRef.current = operation;
              const current = () =>
                accountRef.current === account && renameOperationRef.current === operation;
              setRenamePending(true);
              setRenameError("");
              try {
                const saved = await onRename(renameChat.id, title);
                if (!current()) return;
                if (saved === false)
                  setRenameError("This chat could not be renamed. Please retry.");
                else closeRename();
              } catch {
                if (current()) setRenameError("This chat could not be renamed. Please retry.");
              } finally {
                if (current()) {
                  setRenamePending(false);
                  renameOperationRef.current = null;
                }
              }
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="rename-chat-title" className="text-lg font-semibold">
                Rename chat
              </h2>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Close rename chat"
                disabled={renamePending}
                className="grid size-11 shrink-0 place-items-center"
                onClick={requestCloseRename}
              >
                <X className="size-5" aria-hidden="true" />
              </Button>
            </div>
            <label className="mt-4 block text-sm" htmlFor="rename-chat-name">
              Keep it short and recognizable
            </label>
            <input
              id="rename-chat-name"
              ref={renameInputRef}
              aria-invalid={!!renameError}
              aria-describedby={renameError ? "rename-chat-error" : undefined}
              autoFocus
              value={renameTitle}
              maxLength={160}
              disabled={renamePending}
              onChange={(event) => setRenameTitle(event.target.value)}
              className="mt-4 min-h-11 w-full rounded-xl border border-border bg-background px-3"
            />
            {renameError ? (
              <p id="rename-chat-error" role="alert" className="mt-3 text-sm text-destructive">
                {renameError}
              </p>
            ) : null}
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                type="button"
                disabled={renamePending}
                onClick={requestCloseRename}
                className="min-h-11 rounded-full px-4"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={renamePending || !renameTitle.trim()}
                className="min-h-11 rounded-full bg-foreground px-4 text-background disabled:opacity-50"
              >
                {renamePending ? (
                  <span className="spec400-loading-label">
                    <span className="spec400-loading-spinner" aria-hidden="true" />
                    Saving…
                  </span>
                ) : (
                  "Save"
                )}
              </Button>
            </div>
          </form>
        </dialog>
      ) : null}
      <button
        type="button"
        onClick={onToggle}
        className="kova-sidebar-scrim lg:hidden"
        aria-label="Close navigation menu"
        data-state={open ? "open" : "closed"}
        aria-hidden={!open || !mobileViewport || navigationCovered}
        disabled={!open || navigationCovered}
        tabIndex={-1}
      />

      {signedIn ? (
        <TooltipProvider>
          <nav
            className="kova-sidebar-rail"
            style={sidebarStyle}
            data-ui-reference="chatgpt-collapsed-sidebar"
            aria-label="Collapsed navigation"
            data-kova-core-rail=""
            data-kova-signed-in=""
            data-kova-refined-sidebar=""
            data-state={collapsed ? "open" : "closed"}
            aria-hidden={!collapsed || navigationCovered ? true : undefined}
            inert={!collapsed || navigationCovered ? true : undefined}
          >
            <div className="kova-rail-header">
              {/* Keep the opener independent of tooltip event handling. */}
              <button
                ref={expandButtonRef}
                type="button"
                onPointerUp={(event) => {
                  // WebKit can lose the synthesized click during a concurrent
                  // workspace update. Complete a primary mouse release on the
                  // actual opener using the explicit, idempotent open action.
                  // Touch and keyboard retain their native click activation.
                  if (
                    !compactOnly &&
                    onExpand &&
                    event.pointerType === "mouse" &&
                    event.isPrimary &&
                    event.button === 0 &&
                    event.currentTarget.contains(event.target as Node)
                  ) {
                    onExpand();
                  }
                }}
                onClick={(event) => {
                  railKeyboardTriggerRef.current = event.detail === 0 ? event.currentTarget : null;
                  (onExpand ?? onToggle)();
                }}
                className="kova-rail-button kova-sidebar-toggle"
                aria-label={compactOnly ? "Back to chat" : "Expand sidebar"}
                title={compactOnly ? "Back to chat" : "Expand sidebar"}
                aria-controls="kova-primary-navigation"
                aria-expanded={false}
              >
                {compactOnly ? <ArrowLeft aria-hidden="true" /> : <PanelLeft aria-hidden="true" />}
              </button>
            </div>
            <div className="kova-rail-shortcuts">
              <div
                role="group"
                aria-label="Primary destinations"
                className="flex shrink-0 flex-col items-center gap-2"
              >
                {layout.newChat ? (
                  <RailTooltip label="New chat">
                    <button
                      type="button"
                      onClick={onNew}
                      className="kova-rail-button kova-new-chat"
                      aria-label="New chat"
                    >
                      <NewChatGlyph aria-hidden="true" />
                    </button>
                  </RailTooltip>
                ) : null}
                {railLink("/", "Chat", MessageSquare)}
              </div>
              {railShortcuts.some((id) => availableShortcuts.some((item) => item.id === id)) ? (
                <div
                  role="group"
                  aria-label="Additional shortcuts"
                  className="flex shrink-0 flex-col items-center gap-2 border-t border-border pt-2"
                >
                  {railShortcuts.map((id) => {
                    const shortcut = availableShortcuts.find((item) => item.id === id);
                    if (!shortcut) return null;
                    return railLink(shortcut.to, shortcut.label, SHORTCUT_ICONS[id]);
                  })}
                </div>
              ) : null}
            </div>
            <RailTooltip label="Customize sidebar">
              <button
                type="button"
                className="kova-rail-button kova-rail-customize"
                onClick={(event) => openRailPersonalization(event.currentTarget)}
                aria-label="Customize sidebar"
                aria-haspopup="dialog"
              >
                <CustomizeGlyph aria-hidden="true" />
              </button>
            </RailTooltip>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="kova-rail-account"
                  aria-label="Account menu"
                  title="Account menu"
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" />
                  ) : (
                    <span aria-hidden="true">{accountInitial || <UserRound size={20} />}</span>
                  )}
                </button>
              </DropdownMenuTrigger>
              {renderAccountMenu(true)}
            </DropdownMenu>
          </nav>
        </TooltipProvider>
      ) : null}

      <aside
        ref={drawerRef}
        id="kova-primary-navigation"
        data-kova-core-sidebar=""
        data-kova-signed-in={signedIn ? "" : undefined}
        data-kova-refined-sidebar=""
        style={sidebarStyle}
        data-resizing={resizing || undefined}
        className="kova-sidebar"
        data-ui-reference="chatgpt-sidebar"
        aria-label="Primary navigation"
        data-state={open ? "open" : "closed"}
        aria-modal={open && mobileViewport && !navigationCovered ? true : undefined}
        aria-hidden={collapsed || navigationCovered ? true : undefined}
        inert={collapsed || navigationCovered ? true : undefined}
        role={open && mobileViewport ? "dialog" : "navigation"}
      >
        <div className="kova-sidebar-inner">
          <header className="kova-sidebar-header">
            <span className="kova-sidebar-brand flex items-center gap-2">
              <NovaLogo decorative className="h-6 w-6" />
              KovaGPT
            </span>
            <div className="kova-sidebar-header-actions">
              {layout.searchPosition === "header" ? searchButton() : null}
              <button
                type="button"
                className="kova-header-button kova-sidebar-toggle flex lg:hidden"
                onClick={onToggle}
                aria-label="Close sidebar"
                title="Close sidebar"
              >
                <PanelLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="kova-header-button kova-sidebar-toggle hidden lg:flex"
                onClick={(event) => {
                  const keyboardActivated = event.detail === 0;
                  onToggle();
                  if (!keyboardActivated) return;
                  requestAnimationFrame(() => {
                    if (signedIn) expandButtonRef.current?.focus();
                    else
                      document.querySelector<HTMLElement>('[aria-label="Open sidebar"]')?.focus();
                  });
                }}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
              >
                <PanelLeft aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="kova-sidebar-scroll">
            <nav className="kova-sidebar-primary" aria-label="KovaGPT features">
              {layout.newChat ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelPendingSelection();
                    closeAfterMobileNavigation("/");
                    onNew();
                  }}
                  className="kova-new-chat kova-nav-row"
                  aria-label="New chat"
                >
                  {icon(NewChatGlyph)}
                  <span>{t("New chat")}</span>
                </button>
              ) : null}
              {layout.searchPosition === "navigation" ? (
                <button
                  type="button"
                  className="kova-nav-row"
                  aria-label="Search chats"
                  aria-haspopup="dialog"
                  aria-expanded={searchOpen}
                  onClick={openChatSearch}
                >
                  <span className="kova-sidebar-icon" aria-hidden="true">
                    <SearchGlyph />
                  </span>
                  <span>{t("Search")}</span>
                </button>
              ) : null}
              <div className="kova-sidebar-destinations">
                {mobileViewport && !isOn("/") ? (
                  <div className="kova-phone-destination">
                    {navLink("/", "Chat", MessageSquare)}
                  </div>
                ) : null}
                {railShortcuts
                  .filter((id) => !["discovery", "maps"].includes(id))
                  .map((id) => {
                    const item = availableShortcuts.find((entry) => entry.id === id);
                    return item ? navLink(item.to, item.label, SHORTCUT_ICONS[id]) : null;
                  })}
              </div>
              <details
                className="kova-sidebar-more-disclosure"
                data-ui-reference="gemini-sidebar-disclosure"
                open={isOn("/maps") || undefined}
              >
                <summary className="kova-nav-row cursor-pointer">
                  {icon(MoreGlyph)}
                  <span>{t("More")}</span>
                </summary>
                {mapsReleaseApproved && railShortcuts.includes("maps")
                  ? navLink("/maps", "Maps", Map)
                  : null}
                {mobileViewport
                  ? availableShortcuts
                      .filter((item) => item.id !== "maps" && !railShortcuts.includes(item.id))
                      .map((item) => (
                        <div key={item.id} className="kova-phone-destination">
                          {navLink(item.to, item.label, SHORTCUT_ICONS[item.id])}
                        </div>
                      ))
                  : null}
                {signedIn ? (
                  <button
                    type="button"
                    className="kova-nav-row"
                    aria-haspopup="dialog"
                    onClick={(event) => openRailPersonalization(event.currentTarget)}
                  >
                    {icon(CustomizeGlyph)}
                    <span>Customize sidebar</span>
                  </button>
                ) : null}
              </details>
            </nav>
            <section
              className="kova-sidebar-history"
              aria-label="Chats"
              aria-busy={historyDeferred || undefined}
              hidden={!layout.recentChats}
            >
              {pinned.length > 0 ? (
                <div role="group" aria-labelledby="sidebar-pinned-heading">
                  <h2 id="sidebar-pinned-heading" tabIndex={-1}>
                    Pinned
                  </h2>
                  {pinned.map(chatRow)}
                </div>
              ) : null}
              {recents.length > 0 || pinned.length === 0 ? (
                <div role="group" aria-labelledby="sidebar-chats-heading">
                  <h2
                    id="sidebar-chats-heading"
                    tabIndex={-1}
                    className={pinned.length > 0 ? "kova-recents-heading" : undefined}
                  >
                    {t("Recent chats")}
                  </h2>
                  {recents.map(chatRow)}
                </div>
              ) : null}
              {historyDeferred || savedConversations.length === 0 ? (
                <p className="kova-sidebar-empty">
                  {!isLoaded || chatsSyncing || historyDeferred
                    ? "Loading chats…"
                    : signedIn
                      ? t("No saved chats yet.")
                      : "Log in to view saved chats."}
                </p>
              ) : null}
            </section>
          </div>

          <footer className="kova-sidebar-footer">
            {signedIn && availableWorkspaces.length > 0 && (
              <button
                type="button"
                className="mb-2 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-accent"
                onClick={() => setWorkspaceJoinOwner(workspaceOwner)}
              >
                <Users className="h-5 w-5" aria-hidden="true" />
                <span>Find workspaces</span>
              </button>
            )}
            {signedIn ? (
              <>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="kova-account-main" aria-label="Account menu">
                      <span className="kova-account-avatar">
                        {avatarUrl ? (
                          <img src={avatarUrl} alt="" />
                        ) : (
                          accountInitial || <UserRound size={20} aria-hidden="true" />
                        )}
                      </span>
                      <span className="kova-account-copy">
                        <strong>{displayName}</strong>
                        <small>{planLabel}</small>
                      </span>
                      <ChevronDown className="ml-auto h-4 w-4" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  {renderAccountMenu()}
                </DropdownMenu>
                {tierStatus === "ready" && tier === "free" && (
                  <Suspense fallback={null}>
                    <FreeOfferButton variant="sidebar" />
                  </Suspense>
                )}
              </>
            ) : isLoaded ? (
              <div className="w-full">
                <nav className="kova-guest-account-options" aria-label="Account options">
                  <button
                    type="button"
                    className={navRow()}
                    onClick={() => {
                      closeAfterMobileNavigation();
                      onOpenHelp();
                    }}
                  >
                    {icon(CircleHelp)}
                    <span>Help</span>
                  </button>
                  <button
                    type="button"
                    className={navRow()}
                    aria-label="Settings"
                    onClick={() => {
                      closeAfterMobileNavigation();
                      onOpenSettings();
                    }}
                  >
                    {icon(SettingsGlyph)}
                    <span>{t("Settings")}</span>
                  </button>
                </nav>
                {!hideGuestLogin ? (
                  <div className="flex items-center gap-2">
                    <SignInButton mode="modal">
                      <button type="button" className="kova-sign-in min-w-0 flex-1">
                        Log in
                      </button>
                    </SignInButton>
                  </div>
                ) : null}
              </div>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                Loading account…
              </p>
            )}
          </footer>
        </div>
        {!mobileViewport ? (
          <div
            className="kova-sidebar-resize"
            role="separator"
            aria-label="Resize sidebar"
            aria-orientation="vertical"
            aria-valuemin={240}
            aria-valuemax={420}
            aria-valuenow={layout.width}
            tabIndex={open ? 0 : -1}
            title="Drag to resize · Arrow keys to adjust · Double-click to reset"
            onDoubleClick={() => changeLayout({ width: DEFAULT_SIDEBAR_LAYOUT.width })}
            onKeyDown={(event) => {
              const width =
                event.key === "ArrowLeft"
                  ? layout.width - 10
                  : event.key === "ArrowRight"
                    ? layout.width + 10
                    : event.key === "Home"
                      ? 240
                      : event.key === "End"
                        ? 420
                        : null;
              if (width === null) return;
              event.preventDefault();
              changeLayout({ width: clampSidebarWidth(width) });
            }}
            onPointerDown={(event) => {
              if (!railOwner || event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              resizeRef.current = {
                owner: railOwner,
                x: event.clientX,
                width: layout.width,
                draft: layout.width,
                layout,
              };
              setResizing(true);
            }}
            onPointerMove={(event) => {
              const drag = resizeRef.current;
              if (!drag || drag.owner !== accountRef.current) return;
              drag.draft = clampSidebarWidth(drag.width + event.clientX - drag.x);
              setRailPreferences({
                owner: drag.owner,
                layout: { ...drag.layout, width: drag.draft },
              });
            }}
            onLostPointerCapture={() => {
              const drag = resizeRef.current;
              resizeRef.current = null;
              setResizing(false);
              if (!drag || drag.owner !== accountRef.current) return;
              const next = { ...drag.layout, width: drag.draft };
              setRailSaveError(
                saveSidebarLayout(safeBrowserStorage("localStorage"), drag.owner, next)
                  ? ""
                  : "This width could not be saved. Try again in Customize sidebar.",
              );
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
          >
            <span />
          </div>
        ) : null}
      </aside>
      {mobileViewport && confirmDelete && (
        <MobileBottomSheet
          open
          onOpenChange={(open) => {
            if (!open) setConfirmDelete(null);
          }}
          title="Delete chat?"
        >
          <p className="mb-4 break-words">
            “{confirmDelete.title}” will be removed from your chat history.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setConfirmDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              onClick={() => {
                const id = confirmDelete.id;
                setConfirmDelete(null);
                onDelete(id);
              }}
            >
              Delete chat
            </Button>
          </div>
        </MobileBottomSheet>
      )}
      {searchOpen ? (
        <dialog
          ref={searchDialogRef}
          aria-label="Search chats"
          aria-modal="true"
          className="kova-chat-search-dialog"
          onKeyDownCapture={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            closeChatSearch();
          }}
          onCancel={(event) => {
            event.preventDefault();
            closeChatSearch();
          }}
          onClose={closeChatSearch}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const rect = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom
            )
              closeChatSearch();
          }}
        >
          <div className="kova-chat-search-field">
            {mobileViewport && searchClose}
            <SearchGlyph aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search chats"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search chats"
            />
            {mobileViewport && searchQuery && (
              <button
                type="button"
                className="kova-chat-search-clear"
                aria-label="Clear chat search"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus({ preventScroll: true });
                }}
              >
                <X aria-hidden="true" />
              </button>
            )}
            {!mobileViewport && searchClose}
          </div>
          {isLoaded && signedIn && searchResults && (
            <span className="sr-only" role="status">
              {searchResults.length} matching {searchResults.length === 1 ? "chat" : "chats"}
            </span>
          )}
          <div className="kova-chat-search-results">
            {mobileViewport && !online && signedIn && (
              <p role="status">Offline. Searching chats available on this device.</p>
            )}
            {!isLoaded ? (
              <p role="status">Loading chat history…</p>
            ) : !signedIn ? (
              <p role="status">Log in to search saved chats.</p>
            ) : (searchResults ?? savedConversations).length === 0 ? (
              <p role="status">{query ? "No chats found." : "No saved chats yet."}</p>
            ) : (
              <>
                <h2>{query ? "Results" : "Recent chats"}</h2>
                <ul aria-label="Chat search results">
                  {(
                    searchResults ??
                    [...savedConversations]
                      .sort((a, b) => b.updatedAt - a.updatedAt)
                      .map((conversation) => ({ conversation, snippet: "" }))
                  ).map(({ conversation, snippet }) => (
                    <li key={conversation.id}>
                      <button
                        type="button"
                        aria-label={`${t("Open chat")} ${conversation.title}`}
                        onClick={() => {
                          searchReturnFocusRef.current = null;
                          closeChatSearch();
                          cancelPendingSelection();
                          closeAfterMobileNavigation("/");
                          onSelect(conversation.id);
                        }}
                      >
                        <MessageSquare aria-hidden="true" />
                        <span>
                          <strong>{conversation.title}</strong>
                          {snippet ? <small>{snippet}</small> : null}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </dialog>
      ) : null}
    </>
  );
}

// Restore only to a visible control in the current sidebar, never a detached menu item.
function restoreChatActionFocus(target: HTMLElement | null, sidebar: HTMLElement | null) {
  const candidates = [
    target,
    ...(sidebar?.querySelectorAll<HTMLElement>(".kova-chat-row-main") ?? []),
    ...(sidebar?.querySelectorAll<HTMLElement>("[aria-label='New chat']") ?? []),
  ];
  const next = candidates.find(
    (element) =>
      element?.isConnected && element.offsetParent !== null && !element.closest("[inert]"),
  );
  next?.focus();
}
