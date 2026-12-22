import { SettingsFiles } from "@/components/SettingsFiles";
import {
  settingsSearchMatches,
  settingsSearchParts,
  settingsSearchHint,
  VOICE_SETTINGS_SEARCH_TERMS,
} from "@/lib/settings-search.mjs";
import { effectiveDirection, t, useLocalization } from "@/lib/localization";
import { EmailChangeForm } from "@/components/EmailChangeForm";
import { VoiceConnectionStatus } from "@/components/VoiceConnectionStatus";
import { SettingsNavigationResize } from "@/components/SettingsNavigationResize";
import { MemoryOverview } from "@/components/MemoryOverview";
import { PublicShareLinks } from "@/components/PublicShareLinks";
import { GiftCardSettings, UsageCredits } from "@/components/GiftCardSettings";
import { UsageLimitResets } from "@/components/UsageLimitResets";
import { UsageWallet } from "@/components/UsageWallet";
import { PlanUsageBars } from "@/components/PlanUsageBars";
import "@/styles/billing-surfaces.css";
import { BillingWorkspace, BillingSubscriptionFacts } from "@/components/BillingWorkspace";
import { IOSSubscriptionPanel } from "@/components/IOSSubscriptionPanel";
import "@/styles/settings-reference.css";
import "@/styles/settings-page-layout.css";
import { WorkspacePageUtilities } from "@/components/WorkspacePageUtilities";
import { AppearanceSettings } from "@/components/AppearanceSettings";
import { LocalizationSettings } from "@/components/LocalizationSettings";
import { ProfileSettings } from "@/components/ProfileSettings";
import { formatDisplayDateTime } from "@/lib/time-format";
import { restoreDialogFocus } from "@/lib/dialog-return-focus";
import { parseAccountDeletionStatus, requestAccountDeletion } from "@/lib/account-deletion-client";
import { AccountEmailPreferences } from "@/components/AccountEmailPreferences";
import { AccountExportPanel } from "@/components/AccountExportPanel";
import { TRASH_RETENTION_OPTIONS } from "@/lib/chat-trash-policy.mjs";
import { PwaSettings } from "@/components/PwaSettings";
import { useIOSApp } from "@/hooks/use-ios-app";
import { nativeKovaPlatform } from "@/lib/kova-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchablePicker } from "@/components/ui/searchable-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Trash2,
  Archive,
  Mic,
  Palette,
  User2,
  ShieldCheck,
  Sparkles,
  CreditCard,
  ExternalLink,
  Lock,
  Link2,
  Brain,
  Check,
  Mail,
  Bell,
  Baby,
  Database,
  Globe,
  Bug,
  LifeBuoy,
  LogOut,
  RefreshCw,
  Settings as Cog,
  Users,
  Keyboard,
  MapPin,
  Search,
  ArrowLeft,
  X,
  BarChart3,
  PackageOpen,
} from "lucide-react";
import { useTier, tierRank } from "@/hooks/useTier";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { MASTER_PLUGIN_REVIEW_CATALOG } from "@/lib/plugin-review-catalog";
import {
  useEffect,
  useCallback,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
  type MouseEvent as ReactMouseEvent,
  type ComponentProps,
} from "react";
import { LogoutConfirmDialog } from "@/components/LogoutConfirmDialog";
import { getMyPlanUsage, type PlanUsageDto } from "@/utils/usage.functions";
import {
  createPortalSession,
  getSubscriptionSummary,
  type SubscriptionSummary,
} from "@/utils/payments.functions";
import { getStripeEnvironment } from "@/lib/stripe";
import { parseAllowedBillingPortalUrl } from "@/lib/billing-portal-url.mjs";
import { setSharedSendOnEnter, useSharedSendOnEnter } from "@/lib/composer-preferences";
import { PersonalitySliders } from "@/components/PersonalitySliders";
import { StorageDashboard } from "@/components/StorageDashboard";
import { FamilySharingPanel } from "@/components/FamilySharingPanel";
import { MfaPanel } from "@/components/MfaPanel";
import {
  loadArchivedConversations,
  loadConversations,
  saveArchivedConversations,
  saveConversations,
  subscribeToConversationChanges,
} from "@/lib/chat-store";
import {
  loadPrincipalStoredRecord,
  savePrincipalStoredRecord,
  WORKSPACE_DEFAULTS_KEY_BASE,
} from "@/lib/settings-storage";
import {
  browserStoragePrincipal,
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
} from "@/lib/principal-browser-storage.mjs";
import { resetPrincipalDeviceData } from "@/lib/principal-device-reset.mjs";
import {
  allowMemoryWrites,
  blockMemoryWrites,
  configureMemoryWrites,
  deleteSavedMemoryAfterDraining,
} from "@/lib/memory-write-coordinator.mjs";
import {
  DEVICE_EXPORT_VERSION,
  mergeConversations,
  parseDeviceDataExport,
} from "@/lib/device-data-portability";
import { getUsage } from "@/lib/limits";
import { useUser, clerkEnabled } from "@/components/auth/ClerkSafe";
import { useClerkSafe as useClerk } from "@/components/auth/ClerkSafe";
import { applyThemeMode, type ThemeMode } from "@/lib/theme";
import { authFetch } from "@/lib/auth-fetch";
import { CloudBrowserSettings } from "@/components/CloudBrowserSettings";

import {
  DEFAULT_SETTINGS,
  settingsSectionForTab,
  type Mood,
  type Settings,
} from "@/lib/settings-types";
// Preserve the existing component-module API for code that imports this view.
export { DEFAULT_SETTINGS, SETTINGS_SECTIONS, settingsSectionForTab } from "@/lib/settings-types";
export type { Mood, Settings } from "@/lib/settings-types";

const MOODS: { value: Mood; label: string; hint: string }[] = [
  { value: "neutral", label: "Neutral", hint: "Balanced and helpful" },
  { value: "friendly", label: "Friendly", hint: "Warm and approachable" },
  { value: "professional", label: "Professional", hint: "Polished and formal" },
  { value: "concise", label: "Concise", hint: "Short, direct answers" },
];

type TabDef = { v: string; label: string; icon: typeof Cog; keywords?: string[] };
type TabGroup = { title: string; hint?: string; tabs: TabDef[] };

const SETTINGS_SEARCH_STOP_WORDS = new Set([
  "a",
  "an",
  "can",
  "change",
  "do",
  "find",
  "for",
  "get",
  "how",
  "i",
  "is",
  "my",
  "off",
  "on",
  "please",
  "the",
  "to",
  "turn",
  "want",
  "where",
]);

const SETTINGS_SEARCH_TOPICS: Record<string, string> = {
  general:
    "language locale send enter input chat preferences model thinking response tools web search",
  appearance:
    "dark light system theme color font text size layout contrast density animations reduced motion night mode",
  notifications: "alerts push reminders email desktop sound scheduled tasks",
  personalization: "profile name avatar photo picture display name",
  security: "password passkey two factor 2fa mfa recovery devices sessions sign in sign out",
  email: "email address verification change email account",
  parental: "parental controls parent teen child restrictions family safety",
  voice: VOICE_SETTINGS_SEARCH_TERMS,
  storage: "disk cache files attachments library device storage offline",
  data: "history delete clear chats archive download export privacy public shared links training",
  memory: "remember forget saved memories instructions preferences personalization context",
  shortcuts: "keyboard hotkeys commands enter send key bindings",
  usage: "quota limits remaining tokens messages images uploads model allowance credits",
  "gift-cards": "buy send redeem gift card email text balance",
  linked: "plugins apps connectors integrations gmail drive calendar github outlook notion slack",
  "cloud-browser": "browser website allow block approvals automation permissions",
  family: "family invite invitations members shared plan household",
  location: "location city timezone region",
  billing:
    "upgrade downgrade cancel refund receipt credit card pricing plans free plus pro team subscription membership stop paying",
  report: "bug broken error issue feedback",
  help: "support documentation faq contact question",
  about: "version credits legal terms privacy",
  logout: "sign out log off",
};

const SETTINGS_DESCRIPTIONS: Record<string, string> = {
  general: "Messages, response style, and chat defaults.",
  appearance: "Theme, text size, and your reading experience.",
  personalization: "Your profile and account details.",
  memory: "Memories and preferences that make Kova feel like yours.",
  notifications: "Choose what reaches you and when.",
  data: "Manage your privacy, security, and saved data.",
  linked: "Connected apps, browser access, and shared workspaces.",
  billing: "Your plan, payments, and usage in one place.",
  help: "Find answers, get support, or report a problem.",
  security: "Sign-in methods, trusted devices, and account protection.",
  email: "Your account email address.",
  parental: "Where to set up parental controls for now.",
  voice: "Choose how Live Voice looks and responds.",
  storage: "Review and manage your stored files.",
  shortcuts: "Keyboard shortcuts for working faster on desktop.",
  usage: "Your current usage and plan allowances.",
  "gift-cards": "Choose a design and preview a KovaGPT gift card.",
  "cloud-browser": "Browser permissions, websites, and saved rules.",
  family: "Manage family access and shared plan settings.",
  location: "How Kova uses your location.",
  report: "Tell us what went wrong so we can help.",
  about: "App information and important links.",
};

// Settings are grouped into clear sections with headers so it doesn't read as
// one long stack of icons. Each group has a short caption describing what
// lives inside.
const TAB_GROUPS: TabGroup[] = [
  {
    title: "Account",
    hint: "Who you are and what powers your chats",
    tabs: [
      { v: "general", label: "Responses", icon: Sparkles },
      { v: "personalization", label: "Profile", icon: User2 },
      { v: "memory", label: "Memory", icon: Brain },
      {
        v: "billing",
        label: "Subscriptions",
        icon: CreditCard,
        keywords: ["plan", "subscription", "payment", "invoice"],
      },
      {
        v: "usage",
        label: "Usage",
        icon: BarChart3,
        keywords: ["limits", "messages", "images", "uploads"],
      },
      { v: "gift-cards", label: "Gift cards", icon: PackageOpen },
      { v: "email", label: "Email", icon: Mail },
    ],
  },
  {
    title: "Preferences",
    hint: "How KovaGPT looks and reaches you",
    tabs: [
      { v: "appearance", label: "Appearance", icon: Palette },
      { v: "notifications", label: "Notifications", icon: Bell },
      { v: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard },
      { v: "location", label: "Location", icon: MapPin },
      { v: "parental", label: "Parental controls", icon: Baby },
    ],
  },
  {
    title: "Data & security",
    hint: "Your account, storage, and privacy",
    tabs: [
      { v: "security", label: "Safety & security", icon: ShieldCheck },
      {
        v: "cloud-browser",
        label: "Cloud Browser",
        icon: Globe,
        keywords: ["permissions", "websites", "login", "rules"],
      },
      { v: "data", label: "Data control", icon: Database },
      { v: "storage", label: "Storage", icon: Archive },
    ],
  },
  {
    title: "Connections",
    hint: "Apps and people you share KovaGPT with",
    tabs: [
      { v: "linked", label: "Apps", icon: Link2 },
      { v: "family", label: "Family Center", icon: Users },
    ],
  },
  {
    title: "Support",
    tabs: [
      { v: "report", label: "Report an issue", icon: Bug },
      { v: "help", label: "Help center", icon: LifeBuoy },
      { v: "logout", label: "Log out", icon: LogOut },
    ],
  },
];

function SettingsPageContent({ children, className }: ComponentProps<typeof DialogContent>) {
  return (
    <section
      className={`kova-settings-page ${className ?? ""}`}
      aria-label="Settings"
      data-ui-reference="chatgpt.settings"
      data-settings-open="true"
    >
      {children}
    </section>
  );
}

const UsageAnalytics = lazy(() =>
  import("@/components/UsageAnalytics").then((module) => ({ default: module.UsageAnalytics })),
);

export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  onChange,
  onClearAll,
  initialTab,
  returnFocusTarget,
  page = false,
  onSectionChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  settings: Settings;
  onChange: (s: Settings) => void;
  onClearAll: () => void;
  initialTab?: string;
  onOpenHelp?: () => void;
  returnFocusTarget?: HTMLElement | null;
  page?: boolean;
  onSectionChange?: (section: string) => void;
}) {
  useLocalization();
  const Surface = page ? SettingsPageContent : DialogContent;
  const currentSectionHeadingId = useId();
  const pageUtilities = useContext(WorkspacePageUtilities);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const returnFocusContextRef = useRef<{
    url: string;
    ownerId: string | null | undefined;
  } | null>(null);

  const { isLoaded, isSignedIn, user } = useUser();
  const userKey = user?.id ?? null;
  const localUsage = open ? getUsage(userKey ?? undefined) : { images: 0, uploads: 0, date: "" };
  const currentAuthUserKeyRef = useRef<string | null | undefined>(undefined);
  currentAuthUserKeyRef.current = isLoaded ? userKey : undefined;
  const sharedSendOnEnter = useSharedSendOnEnter(user?.id ?? null);
  const clerk = useClerk();
  const loggedIn = !clerkEnabled || isSignedIn;
  const { tier } = useTier();
  const normalizedInitialTab = initialTab === "subscription" ? "billing" : initialTab;
  const [tab, setTab] = useState<string>(normalizedInitialTab ?? "general");
  const [settingsQuery, setSettingsQuery] = useState("");
  const [mobileHome, setMobileHome] = useState(!initialTab);
  const [usage, setUsage] = useState<PlanUsageDto | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageLoaded, setUsageLoaded] = useState(false);
  const [usageRetry, setUsageRetry] = useState(0);
  const usageStatusRef = useRef<HTMLDivElement>(null);
  const settingsSearchRef = useRef<HTMLInputElement>(null);
  const navigationHeadingRef = useRef<HTMLHeadingElement>(null);
  const contentHeadingRef = useRef<HTMLHeadingElement>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const pendingMobileFocusRef = useRef<"content" | "navigation" | null>(null);
  const [mobileFocusRequest, setMobileFocusRequest] = useState(0);
  const isIOSApp = useIOSApp();
  const [subSummary, setSubSummary] = useState<SubscriptionSummary | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  // UI-only lifetime: a closed dialog, changed tab or account cannot receive
  // late billing results or navigate from an abandoned portal request.
  const billingScopeRef = useRef({ open, userKey, tab, loggedIn, epoch: 0, view: 0 });
  const billingPendingRef = useRef(false);
  const portalPendingRef = useRef(false);
  const scope = billingScopeRef.current;
  if (
    scope.open !== open ||
    scope.userKey !== userKey ||
    scope.tab !== tab ||
    scope.loggedIn !== loggedIn
  ) {
    billingScopeRef.current = { open, userKey, tab, loggedIn, epoch: scope.epoch + 1, view: 0 };
    billingPendingRef.current = false;
    portalPendingRef.current = false;
  }
  const billingIsCurrent = (epoch: number) =>
    billingScopeRef.current.open && billingScopeRef.current.epoch === epoch;
  useEffect(
    () => () => {
      billingScopeRef.current.epoch += 1;
    },
    [],
  );
  const usageRetryEpoch = billingScopeRef.current.epoch;
  const usageRetryUrl = typeof window === "undefined" ? "" : window.location.href;
  const retryUsage = (event: React.MouseEvent<HTMLButtonElement>) => {
    const scope = billingScopeRef.current;
    const trigger = event.currentTarget;
    if (
      !billingIsCurrent(usageRetryEpoch) ||
      scope.tab !== "usage" ||
      !scope.loggedIn ||
      currentAuthUserKeyRef.current !== userKey ||
      usageRetryUrl !== window.location.href ||
      !trigger.isConnected ||
      trigger.closest('[inert], [aria-hidden="true"], [hidden]')
    )
      return;
    const status = usageStatusRef.current;
    // Move focus before Retry unmounts. Request completion never moves it again,
    // so a later interaction or navigation remains authoritative.
    if (
      (document.activeElement === trigger || document.activeElement === document.body) &&
      status?.isConnected &&
      status.getClientRects().length > 0 &&
      !status.closest('[inert], [aria-hidden="true"], [hidden]')
    )
      status.focus({ preventScroll: true });
    setUsageRetry((value) => value + 1);
  };
  useEffect(() => {
    setSubSummary(null);
    setSubscriptionError(null);
    setSubscriptionLoading(false);
    setPortalLoading(false);
  }, [open, userKey, tab, loggedIn]);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const deletionOperationRef = useRef(0);
  const [deletionStatus, setDeletionStatus] = useState<{
    ownerId: string;
    state: "active" | "scheduled" | "finalizing" | "deleted" | "unknown";
    scheduledAt?: string | null;
    recoverUntil?: string | null;
  } | null>(null);
  const deletionPending = deletionStatus?.ownerId === userKey && deletionStatus.state !== "active";
  const deletionScheduled =
    deletionStatus?.ownerId === userKey && deletionStatus.state === "scheduled";
  // A fast or slow browser clock must not decide recovery eligibility. The
  // scheduled server state offers the action; PostgreSQL enforces its deadline.
  const deletionRecoverable = deletionScheduled;
  const deletionDeadline =
    deletionStatus?.ownerId === userKey && typeof deletionStatus.recoverUntil === "string"
      ? new Date(deletionStatus.recoverUntil).toLocaleString()
      : null;
  useEffect(() => {
    deletionOperationRef.current++;
    setUsage(null);
    setUsageLoaded(false);
    setDeletionStatus(null);
    setDeleteAccountBusy(false);
    setDeleteAccountOpen(false);
    setDeleteConfirmation("");
  }, [userKey]);
  useEffect(() => {
    if (!open || !isLoaded || !userKey) return;
    const lifetime = new AbortController();
    const operation = deletionOperationRef.current;
    void requestAccountDeletion(userKey, "GET", lifetime.signal)
      .then(async (response) => {
        if (!response.ok) throw new Error("account_deletion_status_unavailable");
        const result = parseAccountDeletionStatus(await response.json());
        if (!result) throw new Error("account_deletion_status_unavailable");
        if (
          !lifetime.signal.aborted &&
          operation === deletionOperationRef.current &&
          currentAuthUserKeyRef.current === userKey
        )
          setDeletionStatus({ ownerId: userKey, ...result });
      })
      .catch(() => {
        /* A failed status read never claims deletion was rolled back. */
      });
    return () => lifetime.abort();
  }, [open, isLoaded, userKey]);

  const deleteAccountReturnRef = useRef<{
    target: HTMLButtonElement;
    url: string;
    ownerId: string | null;
  } | null>(null);
  const deletionDialogCurrent =
    deleteAccountOpen &&
    open &&
    tab === "data" &&
    isLoaded &&
    deleteAccountReturnRef.current?.ownerId === userKey;
  const deletionDialogViewRef = useRef({
    ownerId: userKey,
    recoverable: deletionRecoverable,
    pending: deletionPending,
    deadline: deletionDeadline,
  });
  // Keep the last open presentation through the exit animation. A successful
  // schedule/recovery must not turn the closing confirmation into another action.
  if (deletionDialogCurrent) {
    deletionDialogViewRef.current = {
      ownerId: userKey,
      recoverable: deletionRecoverable,
      pending: deletionPending,
      deadline: deletionDeadline,
    };
  }
  const deletionDialogView =
    deletionDialogViewRef.current.ownerId === userKey
      ? deletionDialogViewRef.current
      : { recoverable: false, pending: false, deadline: null };
  useEffect(() => {
    // Account deletion controls remain bound to the account and section that opened them.
    setDeleteAccountOpen(false);
  }, [open, tab, userKey, isLoaded]);

  const [localResetBusy, setLocalResetBusy] = useState(false);
  const localResetBusyRef = useRef(false);
  const [localResetConfirmOpen, setLocalResetConfirmOpen] = useState(false);
  const localResetCancelRef = useRef<HTMLButtonElement>(null);
  const localResetScopeRef = useRef({
    open,
    tab,
    ownerId: currentAuthUserKeyRef.current,
    generation: 0,
  });
  const localResetConfirmationRef = useRef<{
    ownerId: string | null;
    generation: number;
    target: HTMLButtonElement;
    url: string;
  } | null>(null);
  const localResetReturnRef = useRef<typeof localResetConfirmationRef.current>(null);
  const resetScope = localResetScopeRef.current;
  if (
    resetScope.open !== open ||
    resetScope.tab !== tab ||
    resetScope.ownerId !== currentAuthUserKeyRef.current
  ) {
    localResetScopeRef.current = {
      open,
      tab,
      ownerId: currentAuthUserKeyRef.current,
      generation: resetScope.generation + 1,
    };
    // Returning to the same account or page cannot revive an earlier decision.
    localResetConfirmationRef.current = null;
  }
  const [clearMemoryConfirmOpen, setClearMemoryConfirmOpen] = useState(false);
  const [clearMemoryBusy, setClearMemoryBusy] = useState(false);

  useEffect(() => {
    if (!open || (tab !== "billing" && tab !== "usage") || !loggedIn || !userKey) return;
    let cancelled = false;
    setUsageLoaded(false);
    setUsageLoading(true);
    getMyPlanUsage({ data: { ownerId: userKey } })
      .then((u) => {
        if (!cancelled) setUsage(Array.isArray(u?.windows) && u.windows.length > 0 ? u : null);
      })
      .catch(() => {
        if (!cancelled) setUsage(null);
      })
      .finally(() => {
        if (!cancelled) {
          setUsageLoading(false);
          setUsageLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, loggedIn, userKey, usageRetry]);

  // An already-open Usage/Billing screen must refresh exactly when its current
  // window expires. The server remains authoritative for the next percentage.
  useEffect(() => {
    if (!open || (tab !== "billing" && tab !== "usage") || !loggedIn || !userKey || !usage) return;
    const resets = usage.windows.map(({ resetsAt }) => Date.parse(resetsAt));
    if (resets.length === 0 || resets.some((time) => !Number.isFinite(time))) return;
    const nextReset = Math.min(...resets);
    const delay = Math.min(2_147_483_647, Math.max(1_000, nextReset - Date.now() + 500));
    const timer = window.setTimeout(() => setUsageRetry((value) => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [open, tab, loggedIn, userKey, usage]);

  useEffect(() => {
    if (!open || (tab !== "billing" && tab !== "usage") || !loggedIn) return;
    let cancelled = false;
    setSubSummary(null);
    setSubscriptionError(null);
    setSubscriptionLoading(true);
    const epoch = billingScopeRef.current.epoch;
    billingPendingRef.current = true;
    getSubscriptionSummary({ data: { environment: getStripeEnvironment() } })
      .then((summary) => {
        if (!cancelled && billingIsCurrent(epoch)) setSubSummary(summary);
      })
      .catch(() => {
        if (!cancelled && billingIsCurrent(epoch)) {
          setSubSummary(null);
          setSubscriptionError(
            "Billing details couldn't be verified. Select Refresh billing status to retry.",
          );
        }
      })
      .finally(() => {
        if (!cancelled && billingIsCurrent(epoch)) {
          billingPendingRef.current = false;
          setSubscriptionLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, loggedIn, userKey]);

  useEffect(() => {
    if (!open || !loggedIn || (tab !== "usage" && tab !== "billing")) return;
    const refresh = () => {
      if (document.visibilityState === "visible") setUsageRetry((value) => value + 1);
    };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [open, loggedIn, tab, userKey]);

  const handleManageBilling = async () => {
    if (nativeKovaPlatform() === "ios") return;
    if (
      !open ||
      !loggedIn ||
      portalPendingRef.current ||
      portalLoading ||
      !subSummary?.hasBillingAccount ||
      !subSummary.billingPortalAvailable
    )
      return;
    const epoch = billingScopeRef.current.epoch;
    const view = billingScopeRef.current.view;
    portalPendingRef.current = true;
    setPortalLoading(true);
    try {
      const res = await createPortalSession({ data: {} });
      if (!billingIsCurrent(epoch) || billingScopeRef.current.view !== view) return;
      if ("error" in res) throw new Error("billing_portal_unavailable");
      const portalUrl = parseAllowedBillingPortalUrl(res.url);
      if (!portalUrl) throw new Error("billing_portal_url_rejected");
      window.location.assign(portalUrl);
    } catch {
      if (!billingIsCurrent(epoch) || billingScopeRef.current.view !== view) return;
      toast.error("The billing portal couldn't be opened. Try again.");
    } finally {
      if (billingIsCurrent(epoch)) {
        portalPendingRef.current = false;
        setPortalLoading(false);
      }
    }
  };
  useEffect(() => {
    if (open && initialTab) {
      setTab(initialTab === "subscription" ? "billing" : initialTab);
      if (initialTab === "logout") setLogoutConfirmOpen(true);
      setMobileHome(false);
    }
    if (!open) {
      setSettingsQuery("");
      setMobileHome(true);
    }
  }, [open, initialTab]);

  const setMode = (m: ThemeMode) => {
    applyThemeMode(m);
    onChange({ ...settings, mode: m });
  };

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const handleLogout = async () => {
    try {
      await clerk?.signOut();
      onOpenChange(false);
    } catch (e) {
      toast.error("Couldn't sign out. Try again.");
    }
  };

  const clearLocalBrowserData = async (
    targetUserKey: string | null | undefined = isLoaded ? userKey : undefined,
  ) => {
    const result = await resetPrincipalDeviceData(targetUserKey);
    if (!result.resolved) return result;
    const failureCount =
      result.local.failures.length +
      result.session.failures.length +
      result.imageHistory.failures.length +
      result.chatHistory.failures.length +
      result.pwa.failures.length;
    if (failureCount > 0) {
      console.warn("[local-data] Account-local browser cleanup was incomplete", {
        failureCount,
      });
    }
    return result;
  };

  const openLocalResetConfirmation = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const scope = localResetScopeRef.current;
    const ownerId = currentAuthUserKeyRef.current;
    if (
      localResetBusyRef.current ||
      deleteAccountOpen ||
      ownerId === undefined ||
      !scope.open ||
      scope.tab !== "storage"
    )
      return;
    const request = {
      ownerId,
      generation: scope.generation,
      target: event.currentTarget,
      url: window.location.href,
    };
    localResetConfirmationRef.current = request;
    localResetReturnRef.current = request;
    setLocalResetConfirmOpen(true);
  };

  const confirmLocalReset = async () => {
    const request = localResetConfirmationRef.current;
    const scope = localResetScopeRef.current;
    if (
      !request ||
      localResetBusyRef.current ||
      deleteAccountOpen ||
      !scope.open ||
      scope.tab !== "storage" ||
      request.generation !== scope.generation ||
      request.ownerId !== currentAuthUserKeyRef.current ||
      request.url !== window.location.href
    )
      return;
    // Consume the decision synchronously, before starting any local deletion.
    localResetConfirmationRef.current = null;
    setLocalResetConfirmOpen(false);
    const resetUserKey = request.ownerId;
    localResetBusyRef.current = true;
    setLocalResetBusy(true);
    try {
      const result = await clearLocalBrowserData(resetUserKey);
      if (!result.resolved) {
        toast.error("Account data is still loading. Try again in a moment.");
        return;
      }
      if (currentAuthUserKeyRef.current === resetUserKey) {
        onChange(DEFAULT_SETTINGS);
        onClearAll();
      }
      const failureCount =
        result.local.failures.length +
        result.session.failures.length +
        result.imageHistory.failures.length +
        result.chatHistory.failures.length +
        result.pwa.failures.length;
      if (failureCount > 0) {
        toast.warning("Some local data could not be reset. Reload and try again.");
      } else {
        toast.success("This profile's local browser data was reset.");
      }
    } catch {
      toast.warning("Some local data could not be reset. Reload and try again.");
    } finally {
      localResetBusyRef.current = false;
      setLocalResetBusy(false);
    }
  };

  const handleCheckDeletion = async () => {
    if (deleteAccountBusy || !isLoaded || !userKey) return;
    const deletionUserKey = userKey;
    const operation = ++deletionOperationRef.current;
    const currentDeletion = () =>
      currentAuthUserKeyRef.current === deletionUserKey &&
      deletionOperationRef.current === operation;
    setDeleteAccountBusy(true);
    try {
      const response = await requestAccountDeletion(deletionUserKey, "GET");
      const result = response.ok
        ? parseAccountDeletionStatus(await response.json().catch(() => null))
        : null;
      if (currentDeletion()) {
        setDeletionStatus(
          result
            ? { ownerId: deletionUserKey, ...result }
            : {
                ownerId: deletionUserKey,
                state: "unknown",
              },
        );
        if (!result)
          toast.error("Deletion status could not be verified. No local data was removed.");
      }
    } catch {
      if (currentDeletion()) {
        setDeletionStatus({ ownerId: deletionUserKey, state: "unknown" });
        toast.error("Deletion status could not be verified. No local data was removed.");
      }
    } finally {
      if (currentDeletion()) setDeleteAccountBusy(false);
    }
  };

  const handleRecoverAccount = async () => {
    if (
      deleteAccountBusy ||
      !isLoaded ||
      !userKey ||
      deletionStatus?.ownerId !== userKey ||
      deletionStatus.state !== "scheduled"
    )
      return;
    const deletionUserKey = userKey;
    const operation = ++deletionOperationRef.current;
    const currentDeletion = () =>
      currentAuthUserKeyRef.current === deletionUserKey &&
      deletionOperationRef.current === operation;
    setDeleteAccountBusy(true);
    try {
      const response = await requestAccountDeletion(deletionUserKey, "PATCH");
      const body = await response.json().catch(() => null);
      const result = response.status === 200 ? parseAccountDeletionStatus(body) : null;
      if (!currentDeletion()) return;
      setDeletionStatus(
        result
          ? { ownerId: deletionUserKey, ...result }
          : {
              ownerId: deletionUserKey,
              state: "unknown",
            },
      );
      if (result?.state === "active") {
        setDeleteAccountOpen(false);
        setDeleteConfirmation("");
        toast.success(
          "Your account was recovered. Your data, subscription and discount are unchanged.",
        );
        if (body?.emailNotification === "unconfirmed")
          toast.warning(
            "Your account was recovered, but we couldn’t confirm its email notification.",
          );
      } else {
        toast.error(
          "Account recovery was not confirmed. Check deletion status; billing is unchanged.",
        );
      }
    } catch {
      if (currentDeletion()) {
        setDeletionStatus({ ownerId: deletionUserKey, state: "unknown" });
        toast.error(
          "Account recovery was not confirmed. Check deletion status; no local data was removed.",
        );
      }
    } finally {
      if (currentDeletion()) setDeleteAccountBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmation !== "DELETE" || deleteAccountBusy || !isLoaded || !userKey) return;
    const deletionUserKey = userKey;
    const operation = ++deletionOperationRef.current;
    const currentDeletion = () =>
      currentAuthUserKeyRef.current === deletionUserKey &&
      deletionOperationRef.current === operation;
    setDeleteAccountBusy(true);
    let response: Response;
    try {
      response = await requestAccountDeletion(deletionUserKey, "DELETE");
    } catch (error) {
      console.error("[account-delete] request failed", {
        error: error instanceof Error ? error.name : "unknown_error",
      });
      if (currentDeletion()) {
        setDeletionStatus({ ownerId: deletionUserKey, state: "unknown" });
        toast.error(
          "Your deletion request may have been scheduled. Check its status; no local data was removed.",
        );
        setDeleteAccountBusy(false);
      }
      return;
    }

    if (!response.ok) {
      const result = parseAccountDeletionStatus(await response.json().catch(() => null));
      if (currentDeletion()) {
        setDeletionStatus(
          result
            ? { ownerId: deletionUserKey, ...result }
            : {
                ownerId: deletionUserKey,
                state: "unknown",
              },
        );
        toast.error(
          response.status === 401
            ? "Your sign-in is no longer valid. Deletion may have completed. Sign in again only if the account still exists to check its status; completed cleanup cannot be undone."
            : "Deletion was not confirmed. Check its status; no local data was removed.",
        );
        setDeleteAccountBusy(false);
      }
      return;
    }

    if (response.status !== 204) {
      const body = await response.json().catch(() => null);
      const result = parseAccountDeletionStatus(body);
      if (currentDeletion()) {
        setDeletionStatus(
          result
            ? { ownerId: deletionUserKey, ...result }
            : {
                ownerId: deletionUserKey,
                state: "unknown",
              },
        );
        if (response.status === 202 && result?.state === "scheduled") {
          setDeleteAccountOpen(false);
          setDeleteConfirmation("");
          toast.success(
            "Account deletion is scheduled after 30 days. Recover before the deadline in Data controls. Billing is unchanged; cancel separately in Subscriptions if needed.",
          );
          if (body?.emailNotification === "unconfirmed")
            toast.warning(
              "Deletion is scheduled. We couldn’t confirm its email notification; check the recovery deadline in Data controls.",
            );
        } else {
          toast.error("Deletion is pending or unverified. No local data was removed.");
        }
        setDeleteAccountBusy(false);
      }
      return;
    }

    // Only a verified final 204 means server deletion is complete. Scheduling
    // and recovery never clear data or sign out. Local UI,
    // storage, or sign-out failures may require browser cleanup, but must never
    // be reported as though the account remains active.
    let localCleanupIncomplete: boolean;
    try {
      const cleanupResult = await clearLocalBrowserData(deletionUserKey);
      if (currentAuthUserKeyRef.current === deletionUserKey) {
        onClearAll();
        setDeleteAccountOpen(false);
        onOpenChange(false);
      }
      const cleanupFailureCount =
        cleanupResult.local.failures.length +
        cleanupResult.session.failures.length +
        cleanupResult.imageHistory.failures.length +
        cleanupResult.chatHistory.failures.length +
        cleanupResult.pwa.failures.length;
      localCleanupIncomplete = !cleanupResult.resolved || cleanupFailureCount > 0;
    } catch (error) {
      localCleanupIncomplete = true;
      console.error("[account-delete] local cleanup failed", {
        error: error instanceof Error ? error.name : "unknown_error",
      });
    }

    if (localCleanupIncomplete) {
      toast.warning(
        "Account deletion completed, but some data in this browser could not be removed. Clear KovaGPT site data in your browser settings.",
      );
    } else {
      toast.success("Account deletion completed. Active subscriptions were canceled.");
    }

    try {
      // The auth user no longer exists, so a post-delete sign-out failure must
      // not reclassify the already-completed server deletion as a failure.
      if (currentAuthUserKeyRef.current === deletionUserKey) await clerk?.signOut();
    } catch (error) {
      console.error("[account-delete] post-delete sign-out failed", {
        error: error instanceof Error ? error.name : "unknown_error",
      });
    } finally {
      if (currentDeletion()) setDeleteAccountBusy(false);
    }
  };

  const handleClearSavedMemory = async () => {
    if (clearMemoryBusy) return;
    if (!isSignedIn || !userKey) {
      toast.error("Sign in to delete saved cross-chat memory.");
      return;
    }

    setClearMemoryBusy(true);
    // Block queued writes synchronously and persist the opt-out before waiting
    // for an already-started summary. The serialized delete then runs last, so
    // an in-flight POST cannot recreate memory after deletion succeeds.
    blockMemoryWrites(userKey);
    configureMemoryWrites({ principal: userKey, enabled: false });
    onChange({ ...settings, rememberAcross: false });

    try {
      const result = await deleteSavedMemoryAfterDraining({
        principal: userKey,
        run: async () => {
          const response = await authFetch("/api/memory", { method: "DELETE" });
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { error?: string } | null;
            throw new Error(body?.error || "Saved memory could not be deleted. Please try again.");
          }
        },
      });
      if (result !== "deleted") {
        throw new Error("Your account changed before saved memory could be deleted. Please retry.");
      }
      setClearMemoryConfirmOpen(false);
      toast.success("Saved cross-chat memory deleted. Memory remains off in this browser.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Saved memory could not be deleted. Please retry.";
      toast.error(`${message} Memory remains off in this browser.`);
    } finally {
      setClearMemoryBusy(false);
    }
  };

  const handleRestore = async () => {
    if (
      !open ||
      !loggedIn ||
      billingPendingRef.current ||
      subscriptionLoading ||
      portalPendingRef.current ||
      portalLoading
    )
      return;
    const epoch = billingScopeRef.current.epoch;
    billingPendingRef.current = true;
    setSubscriptionLoading(true);
    setSubscriptionError(null);
    try {
      const summary = await getSubscriptionSummary({
        data: { environment: getStripeEnvironment() },
      });
      if (!billingIsCurrent(epoch)) return;
      setSubSummary(summary);
      if (summary.billingSetupIncomplete) {
        toast.error("Billing setup needs operator review before plan changes.");
      } else if (summary.billingConflict) {
        toast.error("A billing conflict needs support review.");
      } else if (summary.effectiveTier === "free") {
        toast.message("No active subscription found on this account.");
      } else {
        toast.success(`${summary.effectiveTier === "pro" ? "Pro" : "Plus"} plan refreshed.`);
      }
    } catch {
      if (!billingIsCurrent(epoch)) return;
      setSubSummary(null);
      setSubscriptionError(
        "Billing details couldn't be verified. Select Refresh billing status to retry.",
      );
      toast.error("Couldn't check your subscription. Try again.");
    } finally {
      if (billingIsCurrent(epoch)) {
        billingPendingRef.current = false;
        setSubscriptionLoading(false);
      }
    }
  };

  const familyTierUpgrade =
    !!subSummary &&
    !subSummary.billingConflict &&
    tierRank(subSummary.effectiveTier) > tierRank(subSummary.tier);
  const inheritedSubscription = familyTierUpgrade && subSummary.activeSubscriptionCount === 0;
  const ownSubscriptionWithFamilyUpgrade =
    familyTierUpgrade && subSummary.activeSubscriptionCount > 0;
  const displayedSubscriptionTier = subSummary?.effectiveTier;
  let nativePlanStatus = "Plan status is unavailable.";
  if (!loggedIn) {
    nativePlanStatus = "Sign in to view your plan.";
  } else if (subscriptionLoading) {
    nativePlanStatus = "Checking your plan…";
  } else if (!subscriptionError && !subSummary?.billingConflict && displayedSubscriptionTier) {
    const names = { free: "Free", plus: "Plus", pro: "Pro" };
    nativePlanStatus = `KovaGPT ${names[displayedSubscriptionTier]}`;
  }

  // "Saved" indicator: whenever settings change while the dialog is open, show
  // a subtle pill for ~1.5s. Skips the very first render so it doesn't fire on
  // open.
  const [savedPulse, setSavedPulse] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setSavedPulse(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const saved = (event: Event) => {
      if ((event as CustomEvent<{ ownerId: string | null }>).detail?.ownerId !== userKey) return;
      setSavedPulse(true);
      clearTimeout(timer);
      timer = setTimeout(() => setSavedPulse(false), 1500);
    };
    window.addEventListener("kova:settings-saved", saved);
    return () => {
      window.removeEventListener("kova:settings-saved", saved);
      clearTimeout(timer);
    };
  }, [open, userKey]);

  // Full-page Settings uses the same page-first navigation hierarchy as the
  // account Settings reference. Every destination is an existing functional tab.
  const destinationGroups: TabGroup[] = [
    {
      title: "Personal",
      tabs: [
        {
          v: "general",
          label: "General",
          icon: Cog,
          keywords: ["responses", "send", "shortcut"],
        },
        { v: "appearance", label: "Appearance", icon: Palette },
        { v: "notifications", label: "Notifications", icon: Bell },
        { v: "personalization", label: "Profile", icon: User2 },
        { v: "security", label: "Security and login", icon: ShieldCheck },
        { v: "email", label: "Account", icon: Mail, keywords: ["email"] },
        { v: "parental", label: "Parental controls", icon: Baby },
        { v: "voice", label: "Live Voice", icon: Mic, keywords: ["microphone", "audio"] },
        { v: "storage", label: "Storage", icon: Archive },
        {
          v: "data",
          label: "Data controls",
          icon: Database,
          keywords: ["privacy", "export"],
        },
        { v: "memory", label: "Personalization", icon: Brain, keywords: ["memory"] },
        { v: "shortcuts", label: "Keyboard", icon: Keyboard, keywords: ["keyboard shortcuts"] },
        { v: "usage", label: "Usage", icon: BarChart3 },
      ],
    },
    {
      title: "Workspace",
      tabs: [
        { v: "linked", label: "Connections", icon: Link2 },
        {
          v: "cloud-browser",
          label: "Cloud Browser",
          icon: Globe,
          keywords: ["permissions", "websites", "login", "rules"],
        },
        { v: "family", label: "Family Center", icon: Users },
        { v: "location", label: "Location", icon: MapPin },
      ],
    },
    {
      title: "Plan and support",
      tabs: [
        {
          v: "billing",
          label: "Subscriptions",
          icon: CreditCard,
          keywords: ["subscription", "plan", "payment", "invoice"],
        },
        // The iOS app cannot offer card checkout, so gift cards stay on the web.
        ...(isIOSApp
          ? []
          : [{ v: "gift-cards", label: "Gift cards", icon: PackageOpen } satisfies TabDef]),
        { v: "report", label: "Report an issue", icon: Bug },
        { v: "help", label: "Help center", icon: LifeBuoy },
        { v: "logout", label: "Log out", icon: LogOut },
      ],
    },
  ];
  const destinations = destinationGroups.flatMap((group) => group.tabs);
  // Every functional Settings destination belongs in the sidebar, including
  // the entries previously relegated to "Also in..." cards in the content area.
  const groups = destinationGroups;
  const allTabs = destinations;
  const activeTab =
    allTabs.find((item) => item.v === tab) ??
    (tab === "about" ? { v: "about", label: "About" } : allTabs[0]);
  const queryTerms = settingsQuery.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const normalizedQuery = queryTerms.join(" ");
  const meaningfulTerms = queryTerms.filter((term) => !SETTINGS_SEARCH_STOP_WORDS.has(term));
  const searchQuery = (meaningfulTerms.length ? meaningfulTerms : queryTerms).join(" ");
  const matchesSettingsQuery = (item: TabDef) =>
    settingsSearchMatches(
      item,
      searchQuery,
      `${SETTINGS_DESCRIPTIONS[item.v] ?? ""} ${SETTINGS_SEARCH_TOPICS[item.v] ?? ""}`,
    );
  const filteredGroups = normalizedQuery
    ? groups
        .map((group) => ({
          ...group,
          tabs: group.tabs.filter(matchesSettingsQuery),
        }))
        .filter((group) => group.tabs.length > 0)
    : groups;
  const searchResults = normalizedQuery ? filteredGroups.flatMap((group) => group.tabs) : [];
  const hasSettingsMatches = searchResults.length > 0;
  const highlightedMatch = (value: string) =>
    settingsSearchParts(value, normalizedQuery).map((part, index) =>
      part.match ? <mark key={index}>{part.text}</mark> : part.text,
    );
  const selectTab = (value: string) => {
    if (value === "logout") {
      setLogoutConfirmOpen(true);
      return;
    }
    pendingMobileFocusRef.current = "content";
    setTab(value);
    if (page) onSectionChange?.(settingsSectionForTab(value));
    setMobileHome(false);
    setSettingsQuery("");
    setMobileFocusRequest((request) => request + 1);
  };
  useEffect(() => {
    const pendingFocus = pendingMobileFocusRef.current;
    if (!pendingFocus) return;
    pendingMobileFocusRef.current = null;
    if (pendingFocus === "navigation" && mobileHome) {
      // Returning to the phone menu must not summon the on-screen keyboard.
      navigationHeadingRef.current?.focus({ preventScroll: true });
    } else if (pendingFocus === "content" && !mobileHome) {
      contentHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [mobileFocusRequest, mobileHome, tab]);

  useEffect(() => {
    if (open && contentScrollRef.current) contentScrollRef.current.scrollTop = 0;
  }, [open, tab, mobileHome]);

  const closeForNavigation = () => {
    if (!page) onOpenChange(false);
  };

  const pageBack = page && (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="kova-settings-page-control kova-settings-return"
      aria-label="Back to app"
      onClick={() => onOpenChange(false)}
    >
      <ArrowLeft aria-hidden="true" />
      <span>Back to app</span>
    </Button>
  );
  const pageClose = page && (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="kova-settings-page-control"
      aria-label="Close settings"
      onClick={() => onOpenChange(false)}
    >
      <X aria-hidden="true" />
    </Button>
  );

  const content = (
    <>
      <Surface
        closeLabel="Close settings"
        data-ui-reference="chatgpt.settings"
        data-settings-open={open ? "true" : undefined}
        className={`kova-settings-dialog kova-settings-reference ${loggedIn ? "is-authenticated" : "is-guest"} border border-border overflow-hidden flex flex-col gap-0 p-0`}
        onOpenAutoFocus={() => {
          // Capture once per opening, before the dialog moves focus. Navigating
          // Settings sections must not replace the original external invoker.
          returnFocusRef.current =
            returnFocusTarget ??
            (document.activeElement instanceof HTMLElement ? document.activeElement : null);
          returnFocusContextRef.current = {
            url: window.location.href,
            ownerId: currentAuthUserKeyRef.current,
          };
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const previous = returnFocusRef.current;
          const context = returnFocusContextRef.current;
          returnFocusRef.current = null;
          returnFocusContextRef.current = null;
          if (
            !context ||
            context.url !== window.location.href ||
            context.ownerId !== currentAuthUserKeyRef.current
          )
            return;

          // Radix delivers this after unmount. A new page, modal or subsequent
          // interaction owns its own focus, even if the invoker still exists.
          const current = document.activeElement;
          const closingDialog = event.target;
          if (
            current?.isConnected &&
            current !== document.body &&
            !(closingDialog instanceof HTMLElement && closingDialog.contains(current))
          )
            return;
          const activeModal = document.querySelector<HTMLElement>(
            '[aria-modal="true"]:not([data-state="closed"]), dialog[open]',
          );
          if (activeModal && activeModal !== closingDialog) return;

          const restore = (target: HTMLElement | null) => {
            if (
              !target?.isConnected ||
              target === document.body ||
              target === document.documentElement ||
              !target.getClientRects().length ||
              target.closest('[inert], [aria-hidden="true"], [hidden]') ||
              target.matches(":disabled") ||
              window.getComputedStyle(target).visibility !== "visible"
            )
              return false;
            target.focus({ preventScroll: true });
            return document.activeElement === target;
          };
          // The sidebar can mount both account triggers. Skip the hidden one.
          if (
            !restore(previous) &&
            !Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Account menu"]')).some(
              restore,
            ) &&
            !restore(document.querySelector<HTMLElement>('[aria-label="Open menu"]')) &&
            !restore(document.querySelector<HTMLElement>('[aria-label="Toggle sidebar"]'))
          )
            restore(document.querySelector<HTMLElement>('[aria-label="Open sidebar"]'));
        }}
      >
        <DialogHeader
          className={
            loggedIn
              ? "sr-only"
              : "kova-settings-page-header px-5 sm:px-7 pt-5 pb-4 border-b border-border"
          }
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              {page ? (
                <h1 className="kova-settings-main-title text-xl font-semibold tracking-tight font-display">
                  {t("Settings")}
                </h1>
              ) : (
                <DialogTitle className="kova-settings-main-title text-xl font-semibold tracking-tight font-display">
                  {t("Settings")}
                </DialogTitle>
              )}
              <p className="text-xs text-muted-foreground mt-1">
                {loggedIn
                  ? "Preferences save automatically, except forms with Save changes."
                  : "Appearance and preferences for this browser."}
              </p>
            </div>
            {loggedIn && !page && (
              <div
                aria-live="polite"
                className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors duration-100 ${
                  savedPulse
                    ? "opacity-100 translate-y-0 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "opacity-0 -translate-y-1 border-transparent bg-transparent text-transparent pointer-events-none"
                }`}
              >
                <Check className="inline w-3 h-3 mr-1 -mt-0.5" />
                Updated
              </div>
            )}
          </div>
        </DialogHeader>

        {page && !loggedIn ? (
          <div className="kova-settings-page-toolbar">
            {pageBack}
            <div className="kova-settings-page-actions">
              {pageUtilities}
              {pageClose}
            </div>
          </div>
        ) : null}

        {!loggedIn ? (
          <SignedOutSettings
            settings={settings}
            setMode={setMode}
            onSignIn={() => clerk?.openSignIn()}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <Tabs
            value={tab}
            onValueChange={selectTab}
            orientation="vertical"
            dir={effectiveDirection()}
            activationMode="manual"
            className="flex-1 overflow-hidden flex flex-col md:flex-row"
          >
            {page ? (
              <label className="kova-settings-section-select">
                Section
                <SearchablePicker
                  aria-label="Section"
                  className="kova-native-select"
                  value={tab}
                  onValueChange={selectTab}
                  searchLabel="Search sections"
                  emptyText="No sections found."
                  restoreFocusOnSelect={false}
                  options={[
                    ...allTabs.map((item) => ({ value: item.v, label: item.label })),
                    ...(!allTabs.some((item) => item.v === tab)
                      ? [{ value: tab, label: activeTab.label }]
                      : []),
                  ]}
                />
              </label>
            ) : null}
            <aside
              className={`kova-settings-sidebar ${mobileHome ? "mobile-home" : "mobile-hidden"}`}
              aria-label="Settings navigation"
            >
              <div className="kova-settings-navigation-heading">
                {pageBack}
                <div className="kova-settings-nav-title">
                  <h2 ref={navigationHeadingRef} tabIndex={-1}>
                    {t("Settings")}
                  </h2>
                </div>
                {page ? <div className="kova-settings-navigation-close">{pageClose}</div> : null}
              </div>
              <div className="kova-settings-account-summary">
                <span className="kova-settings-account-avatar" aria-hidden="true">
                  <User2 />
                </span>
                <div>
                  <strong>{user?.fullName || "Your account"}</strong>
                  <span>
                    {tier === "pro" ? "Kova Pro" : tier === "plus" ? "Kova Plus" : "Kova Free"}
                  </span>
                </div>
              </div>
              <div
                className="kova-settings-search-wrap"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setSettingsQuery("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && settingsQuery) {
                    event.stopPropagation();
                    setSettingsQuery("");
                    settingsSearchRef.current?.focus();
                  }
                }}
              >
                <label className="kova-settings-search">
                  <Search aria-hidden="true" />
                  <span className="sr-only">{t("Search settings")}</span>
                  <input
                    ref={settingsSearchRef}
                    value={settingsQuery}
                    onChange={(event) => setSettingsQuery(event.target.value)}
                    placeholder={t("Search settings")}
                    aria-controls={normalizedQuery ? "kova-settings-search-results" : undefined}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && searchResults.length) {
                        event.preventDefault();
                        selectTab(searchResults[0].v);
                      }
                    }}
                  />
                </label>
                {normalizedQuery && (
                  <div
                    id="kova-settings-search-results"
                    className="kova-settings-search-results"
                    role="group"
                    aria-label="Matching settings"
                  >
                    {hasSettingsMatches ? (
                      searchResults.map((item) => {
                        const Icon = item.icon;
                        const hint = settingsSearchHint(
                          item,
                          normalizedQuery,
                          SETTINGS_DESCRIPTIONS[item.v],
                          SETTINGS_SEARCH_TOPICS[item.v],
                        );
                        return (
                          <button
                            key={item.v}
                            type="button"
                            className="kova-settings-search-result"
                            aria-label={item.label}
                            onPointerDown={(event) => event.preventDefault()}
                            onClick={() => selectTab(item.v)}
                          >
                            <Icon aria-hidden="true" />
                            <span>
                              <span>{highlightedMatch(t(item.label))}</span>
                              {hint && <small>{highlightedMatch(hint)}</small>}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <p className="kova-settings-no-results" role="status">
                        No settings found
                      </p>
                    )}
                  </div>
                )}
              </div>
              <TabsList className="kova-settings-nav" aria-orientation="vertical">
                {groups.map((group) => (
                  // The tablist must own its tabs directly, so the group wrapper and its
                  // visible title are presentational; each tab keeps its own accessible name.
                  <section key={group.title} role="presentation">
                    <p className="kova-settings-nav-group" role="presentation">
                      {t(group.title)}
                    </p>
                    {group.tabs.map(({ v, icon: Icon, label }) => (
                      <TabsTrigger
                        key={v}
                        value={v}
                        className="kova-settings-nav-item"
                        aria-label={label}
                        onClick={() => {
                          // An already-selected Radix tab does not emit onValueChange.
                          if (mobileHome && v === tab) selectTab(v);
                        }}
                      >
                        <span className="kova-settings-nav-icon">
                          <Icon aria-hidden="true" />
                        </span>
                        <span className="kova-settings-nav-copy">
                          <span>{t(label)}</span>
                        </span>
                        <span className="kova-settings-nav-chevron" aria-hidden="true">
                          ›
                        </span>
                      </TabsTrigger>
                    ))}
                  </section>
                ))}
              </TabsList>
            </aside>

            <SettingsNavigationResize
              width={settings.settingsNavigationWidth ?? 210}
              onChange={(width) => onChange({ ...settings, settingsNavigationWidth: width })}
            />

            <div
              ref={contentScrollRef}
              className={`kova-settings-content ${mobileHome ? "mobile-hidden" : "mobile-content"}`}
            >
              <header className="kova-settings-content-header">
                <button
                  type="button"
                  className="kova-settings-back"
                  aria-label="Back to settings"
                  onClick={() => {
                    pendingMobileFocusRef.current = "navigation";
                    setMobileHome(true);
                    setMobileFocusRequest((request) => request + 1);
                  }}
                >
                  <ArrowLeft aria-hidden="true" />
                </button>
                <div className="kova-settings-section-copy">
                  <h2 id={currentSectionHeadingId} ref={contentHeadingRef} tabIndex={-1}>
                    {activeTab.label}
                  </h2>
                  <p>{SETTINGS_DESCRIPTIONS[tab]}</p>
                </div>
                <span role="status" className="kova-settings-saved">
                  {savedPulse && (
                    <>
                      <Check aria-hidden="true" />
                      Updated
                    </>
                  )}
                </span>
                {page ? (
                  <div className="kova-settings-page-actions">
                    {pageUtilities}
                    {pageClose}
                  </div>
                ) : null}
              </header>
              <p className="kova-settings-mobile-intro">{SETTINGS_DESCRIPTIONS[tab]}</p>
              {/* DIRECT ACCOUNT SETTINGS */}
              <TabsContent value="voice" aria-labelledby={currentSectionHeadingId}>
                <VoiceConnectionStatus />
              </TabsContent>
              {/* GENERAL */}
              <TabsContent value="cloud-browser" aria-labelledby={currentSectionHeadingId}>
                {userKey && <CloudBrowserSettings key={userKey} ownerId={userKey} />}
              </TabsContent>
              <TabsContent aria-labelledby={currentSectionHeadingId} value="general">
                <section className="kova-settings-general-overview">
                  <h3 className="text-sm font-semibold">Chat behavior</h3>
                  <div className="kova-settings-reference-group kova-settings-general-options">
                    <div className="kova-settings-reference-row kova-desktop-only">
                      <div>
                        <label htmlFor="settings-send-shortcut" className="text-sm font-medium">
                          Send shortcut
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Choose whether Enter sends a message or starts a new line.
                        </p>
                      </div>
                      <Select
                        value={sharedSendOnEnter ? "enter" : "modifier"}
                        onValueChange={(value) => {
                          const enabled = value === "enter";
                          setSharedSendOnEnter(user?.id ?? null, enabled);
                          onChange({ ...settings, sendOnEnter: enabled });
                        }}
                      >
                        <SelectTrigger
                          id="settings-send-shortcut"
                          aria-label="Send shortcut"
                          className="kova-settings-reference-select"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="enter">Enter</SelectItem>
                          <SelectItem value="modifier">⌘/Ctrl + Enter</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="kova-settings-reference-row">
                      <div>
                        <label htmlFor="settings-response-length" className="text-sm font-medium">
                          Response length
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Choose the default length for new responses.
                        </p>
                      </div>
                      <Select
                        value={settings.responseLength}
                        onValueChange={(v) =>
                          onChange({
                            ...settings,
                            responseLength: v as Settings["responseLength"],
                          })
                        }
                      >
                        <SelectTrigger
                          id="settings-response-length"
                          aria-label="Preferred response length"
                          className="kova-settings-reference-select"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="short">Concise</SelectItem>
                          <SelectItem value="medium">Standard (default)</SelectItem>
                          <SelectItem value="long">Detailed</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <ToggleRow
                      title="Live web search"
                      hint="Allow fresh web results for time-sensitive questions."
                      checked={settings.webSearch}
                      onCheckedChange={(value) => onChange({ ...settings, webSearch: value })}
                    />
                  </div>
                </section>
                <section className="space-y-4">
                  <h3 className="text-sm font-semibold">Response defaults</h3>
                  <p className="text-sm text-muted-foreground">
                    These preferences save for this account on this device. Explicit instructions in
                    the current chat take precedence over default length, tone, and format.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <label htmlFor="settings-response-format">Format</label>
                      <Select
                        value={settings.responseFormat}
                        onValueChange={(value) =>
                          onChange({
                            ...settings,
                            responseFormat: value as Settings["responseFormat"],
                          })
                        }
                      >
                        <SelectTrigger id="settings-response-format">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="automatic">Automatic</SelectItem>
                          <SelectItem value="plain">Plain text</SelectItem>
                          <SelectItem value="markdown">Markdown</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <label htmlFor="settings-response-tone">Tone</label>
                      <Select
                        value={settings.responseTone}
                        onValueChange={(value) =>
                          onChange({
                            ...settings,
                            responseTone: value as Settings["responseTone"],
                          })
                        }
                      >
                        <SelectTrigger id="settings-response-tone">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="direct">Direct</SelectItem>
                          <SelectItem value="formal">Formal</SelectItem>
                          <SelectItem value="conversational">Conversational</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <h3 className="text-sm font-semibold">Custom instructions and personality</h3>
                  <div>
                    <label className="mb-2 block">Additional response style</label>
                    <Select
                      value={settings.mood}
                      onValueChange={(v) => onChange({ ...settings, mood: v as Mood })}
                    >
                      <SelectTrigger aria-label="Additional response style">
                        <SelectValue>
                          {MOODS.find((mood) => mood.value === settings.mood)?.label}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {MOODS.map((m) => (
                          <SelectItem key={m.value} value={m.value}>
                            <div className="flex flex-col">
                              <span>{m.label}</span>
                              <span className="text-xs text-muted-foreground">{m.hint}</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {MOODS.find((mood) => mood.value === settings.mood)?.hint}
                    </p>
                  </div>
                  <p id="settings-instruction-scope" className="text-sm text-muted-foreground">
                    Applies to normal chats for this account in this browser. These instructions are
                    separate from project instructions, which you edit in the project. Temporary
                    Chat excludes custom instructions and personality preferences. Explicit
                    instructions in your current chat take precedence.
                  </p>
                  <div>
                    <label htmlFor="settings-custom-instructions" className="mb-2 block">
                      Custom instructions for this account on this device
                    </label>
                    <textarea
                      id="settings-custom-instructions"
                      rows={4}
                      aria-describedby="settings-instruction-scope"
                      placeholder="e.g. Answer in clear bullets. Use simple language. Skip disclaimers."
                      value={settings.customInstructions}
                      onChange={(e) =>
                        onChange({
                          ...settings,
                          customInstructions: e.target.value,
                        })
                      }
                      className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm resize-y min-h-[90px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-extra-facts" className="mb-2 block">
                      Anything KovaGPT should know about you
                    </label>
                    <textarea
                      id="settings-extra-facts"
                      rows={4}
                      placeholder="e.g. I'm a student in Chicago. I prefer metric. I'm learning Python."
                      value={settings.extraFacts}
                      onChange={(e) => onChange({ ...settings, extraFacts: e.target.value })}
                      className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm resize-y min-h-[90px]"
                    />
                  </div>
                </section>

                <section className="space-y-3">
                  <PersonalitySliders userKey={userKey} principalResolved={isLoaded} />
                </section>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Device activity hints</h3>
                  <p className="text-sm text-muted-foreground">
                    These browser counters are not your account allowance. Open Usage for
                    server-verified counts.
                  </p>
                  <div className="kova-settings-reference-group text-sm">
                    <div className="kova-settings-reference-row">
                      <span className="text-muted-foreground">Images generated</span>
                      <span>{localUsage.images}</span>
                    </div>
                    <div className="kova-settings-reference-row">
                      <span className="text-muted-foreground">Images uploaded</span>
                      <span>{localUsage.uploads}</span>
                    </div>
                  </div>
                </section>
                <WorkspaceDefaults userKey={userKey} principalResolved={isLoaded} />
              </TabsContent>

              {/* PROFILE */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="personalization">
                <ProfileSettings
                  user={user}
                  principalResolved={isLoaded}
                  settings={settings}
                  onChange={onChange}
                />
              </TabsContent>

              {/* MEMORY */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="memory">
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Brain className="w-4 h-4" />
                    {!page ? <h3 className="text-sm font-semibold">Memory</h3> : null}
                    <span className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded-full bg-foreground/10 text-foreground">
                      {tier === "pro" ? "Extended" : tier === "plus" ? "Enhanced" : "Basic"}
                    </span>
                  </div>

                  <>
                    <ToggleRow
                      title="Use saved memory"
                      hint="Use your saved preferences and conversation notes in future chats. Temporary chats never read or write memory. This browser has its own setting."
                      checked={settings.rememberAcross}
                      onCheckedChange={(value) => {
                        if (value) allowMemoryWrites(userKey);
                        else blockMemoryWrites(userKey);
                        configureMemoryWrites({
                          principal: userKey,
                          enabled: value && isSignedIn,
                        });
                        onChange({
                          ...settings,
                          rememberAcross: value,
                          ...(!value ? { automaticMemory: false } : {}),
                        });
                      }}
                    />
                    <ToggleRow
                      title="Update memory from conversations"
                      hint="Save a brief summary of each synced conversation, starting with its first completed exchange. Temporary chats are excluded. You can review, edit, or delete summaries. Editing stops automatic replacement."
                      checked={settings.automaticMemory === true}
                      onCheckedChange={(value) => {
                        if (value) {
                          allowMemoryWrites(userKey);
                          configureMemoryWrites({ principal: userKey, enabled: isSignedIn });
                        }
                        onChange({
                          ...settings,
                          automaticMemory: value,
                          ...(value ? { rememberAcross: true } : {}),
                        });
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      Turning off Use saved memory stops Kova from reading saved memory or saving
                      new summaries from chats sent in this browser. It does not delete summaries
                      already saved to your account. Non-personalized Temporary Chat does not use
                      saved memory. Personalized Temporary Chat can read saved context, but neither
                      mode adds new saved memories.
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {tier === "pro"
                        ? "Pro has the largest memory and brings more relevant notes into each chat."
                        : tier === "plus"
                          ? "Plus keeps more detailed notes and remembers more context than Free."
                          : "Free includes basic memory. Plus and Pro expand detail and capacity."}
                    </p>
                    <MemoryOverview
                      ownerId={userKey}
                      automaticMemory={settings.rememberAcross && settings.automaticMemory === true}
                    />
                  </>
                </section>

                <section className="rounded-lg border border-border p-4 space-y-3">
                  <div>
                    <div className="text-sm font-medium">Saved cross-chat memory</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Permanently delete saved account memories and same-chat summaries. Chats,
                      drafts, and preferences saved in this browser are not deleted. Memory is
                      turned off in this browser before deletion so a pending summary cannot
                      recreate the deleted data.
                    </p>
                  </div>
                  <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <Link
                      to="/memory"
                      onClick={closeForNavigation}
                      className="kova-button inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Open Memory Center
                    </Link>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setClearMemoryConfirmOpen(true)}
                      disabled={clearMemoryBusy || !isSignedIn}
                    >
                      <Trash2 className="w-4 h-4" />
                      {clearMemoryBusy ? "Deleting…" : "Delete saved memory"}
                    </Button>
                  </div>
                </section>
              </TabsContent>

              <TabsContent aria-labelledby={currentSectionHeadingId} value="linked">
                {!loggedIn ? (
                  <SignInGate label="Connections" />
                ) : (
                  <section className="space-y-4">
                    <p className="text-xs text-muted-foreground">
                      Open a connection to see its status, change permissions, reconnect, or
                      disconnect on the Connections page.
                    </p>
                    <ul className="grid min-w-0 gap-2">
                      {MASTER_PLUGIN_REVIEW_CATALOG.filter(
                        (entry) => entry.availability === "implemented",
                      ).map((entry) => (
                        <li
                          key={entry.connector.id}
                          className="flex min-w-0 items-center justify-between gap-3 rounded-2xl bg-muted/40 px-3 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className="spec400-plugin-logo"
                              data-logo={entry.connector.id}
                              aria-hidden="true"
                            >
                              {entry.brandAsset.src ? (
                                <img src={entry.brandAsset.src} alt="" />
                              ) : (
                                <Link2 />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {entry.connector.label}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">
                                {entry.connector.category}
                              </div>
                            </div>
                          </div>
                          <Button asChild variant="outline" className="shrink-0 rounded-full">
                            <Link
                              to="/apps"
                              search={{ plugin: entry.connector.id } as never}
                              onClick={closeForNavigation}
                            >
                              Manage
                            </Link>
                          </Button>
                        </li>
                      ))}
                    </ul>
                    <Button
                      asChild
                      variant="outline"
                      className="h-auto min-h-11 max-w-full whitespace-normal rounded-full py-2 text-center"
                    >
                      <Link to="/apps" onClick={closeForNavigation}>
                        Manage apps and permissions
                      </Link>
                    </Button>
                  </section>
                )}
              </TabsContent>

              {/* LIBRARY */}
              {/* Library and Finances tabs intentionally removed from Settings. */}

              {/* EMAIL */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="email">
                <h3 className="text-sm font-semibold">Email address</h3>
                <div className="rounded-2xl border border-border bg-card/60 p-5">
                  <div className="text-sm font-semibold">Primary email</div>
                  <div className="text-sm text-muted-foreground mt-1">
                    {user?.primaryEmailAddress?.emailAddress ?? "No email on file"}
                  </div>
                </div>
                {userKey && <EmailChangeForm key={userKey} ownerId={userKey} />}
              </TabsContent>

              {/* USAGE */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="usage">
                <Tabs defaultValue="overview">
                  <TabsList aria-label="Usage views" className="mb-4 rounded-full">
                    <TabsTrigger value="overview" className="rounded-full">
                      Overview
                    </TabsTrigger>
                    <TabsTrigger value="analytics" className="rounded-full">
                      Analytics
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="overview">
                    <section className="space-y-3">
                      <div
                        ref={usageStatusRef}
                        className="kova-settings-usage-summary"
                        role="region"
                        aria-label="Usage status"
                        tabIndex={-1}
                        aria-busy={usageLoading}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <h3>Current usage</h3>
                          {(usage || subSummary) && (
                            <span className="kova-settings-current-plan capitalize">
                              {usage?.tier ?? subSummary?.effectiveTier}
                            </span>
                          )}
                        </div>
                        {!userKey ? (
                          <p className="text-sm text-muted-foreground">
                            Sign in to see your usage.
                          </p>
                        ) : (!usageLoaded || usageLoading) && !usage ? (
                          <div className="text-sm text-muted-foreground" role="status">
                            Loading usage…
                          </div>
                        ) : usage ? (
                          <PlanUsageBars usage={usage} />
                        ) : (
                          <div className="kova-settings-inline-error" role="alert">
                            <p>Usage data isn't available right now.</p>
                            <button type="button" onClick={retryUsage}>
                              Retry usage
                            </button>
                          </div>
                        )}
                      </div>
                    </section>
                    {userKey && usage && (
                      <UsageLimitResets
                        key={userKey}
                        ownerId={userKey}
                        tier={usage.tier}
                        onReset={() => setUsageRetry((value) => value + 1)}
                      />
                    )}
                    {userKey && !isIOSApp && (
                      <UsageCredits
                        tier={usage?.tier ?? subSummary?.effectiveTier}
                        onOpenGiftCards={() => selectTab("gift-cards")}
                      />
                    )}
                    {userKey && <UsageWallet key={userKey} ownerId={userKey} />}
                    <section className="kova-settings-section">
                      <h3>How limits work</h3>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Free and Plus have a 5-hour chat limit and a weekly limit. Pro has a weekly
                        chat limit. Each meter shows its next reset or refresh.
                      </p>
                      {!isIOSApp && (
                        <Link
                          to="/pricing"
                          onClick={closeForNavigation}
                          className="mt-4 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
                        >
                          Compare Kova plans
                        </Link>
                      )}
                    </section>
                  </TabsContent>
                  <TabsContent value="analytics">
                    {userKey ? (
                      <Suspense fallback={<p role="status">Loading usage analytics…</p>}>
                        <UsageAnalytics key={userKey} ownerId={userKey} />
                      </Suspense>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Sign in to see your usage history.
                      </p>
                    )}
                  </TabsContent>
                </Tabs>
              </TabsContent>

              <TabsContent aria-labelledby={currentSectionHeadingId} value="gift-cards">
                {isIOSApp ? (
                  <p className="text-sm text-muted-foreground">
                    Gift cards are not available in the iOS app.
                  </p>
                ) : (
                  <>
                    <GiftCardSettings key={userKey ?? "guest"} ownerId={userKey ?? undefined} />
                    {userKey && <UsageWallet key={userKey} ownerId={userKey} gift />}
                  </>
                )}
              </TabsContent>

              {/* BILLING */}
              <TabsContent
                aria-labelledby={currentSectionHeadingId}
                value="billing"
                className="kova-billing-details kova-adapted-controls"
              >
                <BillingWorkspace
                  nativeReadOnly={isIOSApp}
                  nativeSummary={
                    <section className="space-y-4" aria-label="iOS subscription status">
                      <IOSSubscriptionPanel
                        ownerId={loggedIn ? userKey : null}
                        planStatus={nativePlanStatus}
                        onPlanChanged={() => {
                          void handleRestore();
                        }}
                      />
                      {loggedIn && usage && <PlanUsageBars usage={usage} />}
                    </section>
                  }
                  key={`${userKey}:${open}`}
                  timeFormat={settings.timeFormat}
                  summary={subSummary}
                  loading={subscriptionLoading}
                  error={subscriptionError}
                  loggedIn={loggedIn}
                  portalLoading={portalLoading}
                  inheritedSubscription={inheritedSubscription}
                  onManage={handleManageBilling}
                  onNavigate={closeForNavigation}
                  onViewChange={() => {
                    billingScopeRef.current.view += 1;
                  }}
                >
                  <section
                    className="kova-billing-section kova-billing-plan-section"
                    aria-labelledby="billing-plan-heading"
                    aria-busy={subscriptionLoading}
                  >
                    <div className="kova-billing-plan-summary">
                      <div>
                        <h3 id="billing-plan-heading" className="kova-billing-plan-title">
                          {subscriptionLoading
                            ? "Checking your plan"
                            : subscriptionError || subSummary?.billingConflict
                              ? "Plan needs review"
                              : displayedSubscriptionTier
                                ? `KovaGPT ${displayedSubscriptionTier === "free" ? "Free" : displayedSubscriptionTier === "plus" ? "Plus" : "Pro"}`
                                : "Your KovaGPT plan"}
                        </h3>
                        {subscriptionLoading ? (
                          <div className="kova-billing-copy">Checking billing status…</div>
                        ) : subscriptionError ? (
                          <div className="kova-billing-copy text-destructive">
                            Billing details unavailable.
                          </div>
                        ) : subSummary?.billingSetupIncomplete ? (
                          <div className="kova-billing-copy text-destructive" role="alert">
                            Billing setup is incomplete. Plan changes are unavailable until the
                            billing records and Stripe configuration are verified.
                          </div>
                        ) : subSummary?.billingConflict ? (
                          <div className="kova-billing-copy text-destructive" role="alert">
                            Multiple or unrecognized active subscriptions were detected. Contact
                            support@kovagpt.com to review the billing records.
                          </div>
                        ) : displayedSubscriptionTier ? (
                          <div className="kova-billing-copy">
                            You're on the{" "}
                            {displayedSubscriptionTier === "free"
                              ? "Free"
                              : displayedSubscriptionTier === "plus"
                                ? "Plus"
                                : "Pro"}{" "}
                            plan
                            {familyTierUpgrade ? " through Family Sharing" : ""}
                            {subSummary?.trialing ? " (free trial)" : ""}
                            {subSummary?.status === "past_due" ? " - payment past due" : ""}
                            {subSummary?.status === "unpaid" ? " - payment failed" : ""}
                            {subSummary?.status === "incomplete" ? " - awaiting first payment" : ""}
                            .
                          </div>
                        ) : !loggedIn ? (
                          <p className="kova-billing-copy">
                            Sign in to see your plan and billing details.
                          </p>
                        ) : null}
                        {ownSubscriptionWithFamilyUpgrade && (
                          <div className="kova-billing-copy kova-billing-plan-note">
                            Your own {subSummary?.tier === "pro" ? "Pro" : "Plus"} subscription is
                            still billed and can be managed below.
                          </div>
                        )}
                        {subSummary?.currentPeriodEnd &&
                          !subscriptionLoading &&
                          !subscriptionError &&
                          !subSummary.billingConflict &&
                          new Date(subSummary.currentPeriodEnd).getTime() > Date.now() &&
                          (subSummary.cancelAtPeriodEnd ||
                            ["active", "trialing"].includes(subSummary.status ?? "")) &&
                          !inheritedSubscription && (
                            <div className="kova-billing-copy kova-billing-plan-note">
                              {subSummary.managedByApple
                                ? `Access through ${formatDisplayDateTime(subSummary.currentPeriodEnd, settings.timeFormat, { dateStyle: "medium", timeStyle: "short" })}. Renewal settings are managed by Apple.`
                                : subSummary.cancelAtPeriodEnd
                                  ? `Cancels on ${formatDisplayDateTime(subSummary.currentPeriodEnd, settings.timeFormat, { dateStyle: "medium", timeStyle: "short" })}. You keep access until then.`
                                  : subSummary.trialing
                                    ? `Trial ends ${formatDisplayDateTime(subSummary.currentPeriodEnd, settings.timeFormat, { dateStyle: "medium", timeStyle: "short" })} - billing starts then unless you cancel.`
                                    : `Renews on ${formatDisplayDateTime(subSummary.currentPeriodEnd, settings.timeFormat, { dateStyle: "medium", timeStyle: "short" })}.`}
                            </div>
                          )}
                      </div>
                      {!subscriptionLoading &&
                        !subscriptionError &&
                        displayedSubscriptionTier === "free" &&
                        !subSummary?.billingConflict &&
                        !subSummary?.managedByApple &&
                        !subSummary?.hasBillingAccount && (
                          <Link
                            to="/pricing"
                            onClick={closeForNavigation}
                            className="kova-billing-view-plans inline-flex items-center gap-2 text-sm"
                          >
                            View plans <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          </Link>
                        )}
                    </div>
                    <BillingSubscriptionFacts
                      timeFormat={settings.timeFormat}
                      summary={subSummary}
                      loading={subscriptionLoading}
                      error={subscriptionError}
                      loggedIn={loggedIn}
                      portalLoading={portalLoading}
                      inheritedSubscription={inheritedSubscription}
                      onManage={handleManageBilling}
                    />
                  </section>

                  <section
                    className="kova-billing-section kova-billing-usage-section"
                    aria-labelledby="billing-usage-heading"
                    aria-busy={usageLoading}
                  >
                    <div className="kova-billing-section-heading">
                      <h3 id="billing-usage-heading">Current usage</h3>
                    </div>
                    {!loggedIn ? (
                      <p className="text-xs text-muted-foreground">Sign in to see your usage.</p>
                    ) : (!usageLoaded || usageLoading) && !usage ? (
                      <p className="text-xs text-muted-foreground">Loading usage…</p>
                    ) : usage ? (
                      <PlanUsageBars usage={usage} />
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Usage data isn't available right now. If you need help understanding your
                        limits, contact{" "}
                        <a
                          href="mailto:support@kovagpt.com"
                          className="underline hover:text-foreground"
                        >
                          support@kovagpt.com
                        </a>
                        .
                      </p>
                    )}
                  </section>

                  <section
                    className="kova-billing-section kova-billing-management"
                    aria-labelledby="billing-management-heading"
                  >
                    <div className="kova-billing-management-row">
                      <div className="kova-billing-management-copy">
                        <h3 id="billing-management-heading">Payment</h3>
                        <p
                          id="billing-management-status"
                          role={subscriptionError ? "alert" : undefined}
                          className={`kova-billing-management-status ${subscriptionError ? "text-destructive" : "text-muted-foreground"}`}
                        >
                          {subscriptionError
                            ? subscriptionError
                            : subscriptionLoading
                              ? "Checking the billing account linked to this KovaGPT account."
                              : subSummary?.billingConflict
                                ? "A billing conflict was detected. Contact support@kovagpt.com so the subscriptions can be reconciled."
                                : subSummary?.managedByApple
                                  ? "Apple manages your subscription and renewal. Any previous Stripe receipts remain in Invoices."
                                  : inheritedSubscription
                                    ? "This shared plan is managed by the Family Sharing owner."
                                    : subSummary?.hasBillingAccount &&
                                        subSummary.billingPortalAvailable
                                      ? "Manage payment methods, invoices, account details, and cancellation. Opens the external Stripe billing portal in this tab."
                                      : subSummary?.hasBillingAccount
                                        ? "A Stripe billing account is linked, but the self-service portal is not configured. Contact support@kovagpt.com for billing help."
                                        : "No Stripe billing account is linked to this KovaGPT account."}
                        </p>
                      </div>
                      {subSummary?.managedByApple ? (
                        <a
                          href="https://apps.apple.com/account/subscriptions"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-2 underline"
                          onClick={closeForNavigation}
                        >
                          Manage Apple subscription{" "}
                          <ExternalLink aria-hidden="true" className="h-4 w-4" />
                        </a>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleManageBilling}
                          className="kova-billing-manage-button"
                          disabled={
                            portalLoading ||
                            subscriptionLoading ||
                            !!subscriptionError ||
                            !subSummary?.hasBillingAccount ||
                            !subSummary.billingPortalAvailable ||
                            inheritedSubscription
                          }
                          aria-describedby="billing-management-status"
                        >
                          <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          {portalLoading ? "Opening…" : "Manage subscription"}
                        </Button>
                      )}
                    </div>
                    <div className="kova-billing-management-row">
                      <span className="kova-billing-row-label">Billing status</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRestore}
                        className="kova-billing-refresh-button aria-disabled:opacity-50 aria-disabled:cursor-wait"
                        aria-disabled={subscriptionLoading || portalLoading}
                        aria-busy={subscriptionLoading}
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        {subscriptionLoading ? "Checking…" : "Refresh billing status"}
                      </Button>
                    </div>
                  </section>

                  {subSummary?.hasBillingAccount &&
                    !subSummary.managedByApple &&
                    !inheritedSubscription &&
                    displayedSubscriptionTier !== "free" && (
                      <section className="kova-billing-secondary-section">
                        <h3>Cancel subscription</h3>
                        <p className="text-xs text-muted-foreground">
                          {subSummary.billingPortalAvailable
                            ? "Review cancellation in the external Stripe billing portal above. Check the actual access-end date and any charges before confirming. Resume subscription is only available if Stripe offers it."
                            : "The self-service billing portal is not configured. Contact support@kovagpt.com for cancellation or other billing help."}
                        </p>
                      </section>
                    )}

                  <section className="kova-billing-secondary-section">
                    <h3>Account and data deletion</h3>
                    {subSummary?.managedByApple && (
                      <p className="text-sm text-muted-foreground">
                        Deleting your Kova account does not cancel your Apple subscription. Cancel
                        renewal in Apple subscription settings to stop future charges.
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Use Data controls to schedule deletion after a 30-day recovery window.
                      Scheduling and recovery keep your subscription and discount unchanged, so
                      cancel your plan here separately. For help or a specific privacy request,
                      contact{" "}
                      <a
                        href="mailto:support@kovagpt.com"
                        className="underline hover:text-foreground"
                      >
                        support@kovagpt.com
                      </a>{" "}
                      from the email connected to your account. Some billing, security, and backup
                      records may be retained when required by law or operational policy.
                    </p>
                  </section>

                  <nav className="kova-billing-help-links" aria-label="Billing help and policies">
                    <Link
                      to="/getting-started"
                      onClick={closeForNavigation}
                      className="underline hover:text-foreground"
                    >
                      Getting started
                    </Link>
                    <Link
                      to="/contact-support"
                      onClick={closeForNavigation}
                      className="underline hover:text-foreground"
                    >
                      Contact support
                    </Link>
                    <Link
                      to="/privacy"
                      onClick={closeForNavigation}
                      className="underline hover:text-foreground"
                    >
                      Privacy policy
                    </Link>
                    <Link
                      to="/terms"
                      onClick={closeForNavigation}
                      className="underline hover:text-foreground"
                    >
                      Terms of service
                    </Link>
                    <Link
                      to="/refund"
                      onClick={closeForNavigation}
                      className="underline hover:text-foreground"
                    >
                      Refund policy
                    </Link>
                  </nav>

                  <p className="kova-billing-security-note">
                    <Lock aria-hidden="true" />
                    Payments are securely handled by Stripe. We never see or store your card number.
                  </p>
                </BillingWorkspace>
              </TabsContent>

              {/* APPEARANCE */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="appearance">
                <AppearanceSettings settings={settings} onChange={onChange} />
                <section
                  className="kova-localization kova-inbox-appearance"
                  aria-labelledby="inbox-appearance-heading"
                >
                  <h3 id="inbox-appearance-heading">Inbox appearance</h3>
                  <div className="kova-preference-row">
                    <label id="inbox-appearance-density" className="font-medium">
                      Message density
                    </label>
                    <Select
                      value={settings.inboxDensity === "compact" ? "compact" : "comfortable"}
                      onValueChange={(value) =>
                        onChange({
                          ...settings,
                          inboxDensity: value === "compact" ? "compact" : "comfortable",
                        })
                      }
                    >
                      <SelectTrigger aria-labelledby="inbox-appearance-density">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="comfortable">Comfortable</SelectItem>
                        <SelectItem value="compact">Compact</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <ToggleRow
                    title="Show message previews"
                    checked={settings.inboxShowPreview !== false}
                    onCheckedChange={(checked) =>
                      onChange({ ...settings, inboxShowPreview: checked })
                    }
                  />
                  <ToggleRow
                    title="Show unread messages first"
                    checked={settings.inboxUnreadFirst === true}
                    onCheckedChange={(checked) =>
                      onChange({ ...settings, inboxUnreadFirst: checked })
                    }
                  />
                </section>
                <LocalizationSettings />
              </TabsContent>

              {/* NOTIFICATIONS */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="notifications">
                <PwaSettings ownerId={isLoaded ? userKey : null} />
                <AccountEmailPreferences ownerId={isLoaded ? userKey : null} />
              </TabsContent>

              {/* PARENTAL */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="parental">
                <FamilyControlsUnavailable />
              </TabsContent>

              {/* KEYBOARD SHORTCUTS */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="shortcuts">
                <p className="text-xs text-muted-foreground">
                  Customize shortcuts for common actions. Click a combo to record a new one.
                </p>
                <ShortcutsEditor userKey={userKey} principalResolved={isLoaded} />
              </TabsContent>

              {/* LOCATION */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="location">
                <p className="text-xs text-muted-foreground">
                  Location-based personalization is not connected to chat or Maps yet.
                </p>
                <LocationControlsUnavailable />
              </TabsContent>

              {/* SAFETY & SECURITY */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="security">
                <Link
                  to="/trusted-contacts"
                  onClick={closeForNavigation}
                  className="block rounded-2xl border border-border bg-card/60 p-5 text-sm font-semibold hover:bg-accent"
                >
                  Manage trusted contacts
                </Link>
                <div className="rounded-2xl border border-border bg-card/60 p-5">
                  <div className="text-sm font-semibold">Signed in as</div>
                  <div className="text-sm text-muted-foreground mt-1">
                    {user?.primaryEmailAddress?.emailAddress ?? user?.firstName ?? "your account"}
                  </div>
                </div>
                {loggedIn ? (
                  <MfaPanel />
                ) : (
                  <div className="text-sm text-muted-foreground">
                    Sign in to manage two-factor authentication and active sessions.
                  </div>
                )}
              </TabsContent>

              {/* DATA CONTROL */}
              <TabsContent
                aria-labelledby={currentSectionHeadingId}
                value="data"
                className="kova-settings-data-panel"
              >
                <h3 className="text-sm font-semibold">Privacy and data</h3>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => selectTab("memory")}>
                    Saved memory
                  </Button>
                  <Button variant="outline" onClick={() => selectTab("security")}>
                    Security
                  </Button>
                  <Button variant="outline" onClick={() => selectTab("storage")}>
                    Storage
                  </Button>
                </div>

                <PublicShareLinks />
                <div
                  role="note"
                  className="rounded-lg border border-border bg-muted/30 p-4 space-y-2"
                >
                  <div className="text-sm font-medium">AI data controls</div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Model-training preferences are not available in Settings. Review the{" "}
                    <Link
                      to="/privacy"
                      onClick={closeForNavigation}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      Privacy Policy
                    </Link>{" "}
                    to understand how chats may be processed by KovaGPT and its AI providers.
                  </p>
                </div>
                <AccountExportPanel
                  ownerId={isLoaded && isSignedIn ? userKey : null}
                  enabled={open && tab === "data"}
                />
                <SecurityRow
                  title="Export this device's data"
                  body="Download chats and preferences stored on this device. Cloud account records are not included."
                  actionLabel="Download"
                  onAction={() => {
                    try {
                      const payload = {
                        format: "kovagpt-device-export",
                        version: DEVICE_EXPORT_VERSION,
                        exportedAt: new Date().toISOString(),
                        scope: "this-device",
                        settings,
                        conversations: loadConversations(userKey),
                        archivedConversations: loadArchivedConversations(userKey),
                      };
                      const blob = new Blob([JSON.stringify(payload, null, 2)], {
                        type: "application/json",
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `kovagpt-export-${new Date().toISOString().slice(0, 10)}.json`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(url);
                      toast.success("Export downloaded.");
                    } catch {
                      toast.error("Could not build export. Try again.");
                    }
                  }}
                />
                <input
                  ref={importFileRef}
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  aria-label="Choose KovaGPT export"
                  onChange={async (event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (!file) return;
                    try {
                      const imported = parseDeviceDataExport(await file.text());
                      const conversations = mergeConversations(loadConversations(userKey), [
                        ...imported.conversations,
                        ...imported.archivedConversations,
                        ...loadArchivedConversations(userKey),
                      ]);
                      if (
                        !(await saveConversations(userKey, conversations)) ||
                        !(await saveArchivedConversations(userKey, []))
                      )
                        throw new Error(
                          "Chat import could not be saved. Check chat sync and retry.",
                        );
                      window.dispatchEvent(new Event("kova:conversations-imported"));
                      toast.success(
                        `Imported ${imported.conversations.length + imported.archivedConversations.length} chats.`,
                      );
                    } catch (error) {
                      toast.error(
                        error instanceof Error ? error.message : "Could not import data.",
                      );
                    }
                  }}
                />
                <SecurityRow
                  title="Import chat history"
                  body="Merge chats from a KovaGPT device-data export. Existing newer chats are kept."
                  actionLabel="Choose file"
                  onAction={() => importFileRef.current?.click()}
                />
                <SecurityRow
                  title={
                    deletionScheduled
                      ? "Account deletion scheduled"
                      : deletionPending
                        ? "Account deletion pending"
                        : "Delete account"
                  }
                  body={
                    deletionScheduled
                      ? `Recovery deadline: ${deletionDeadline}. Your data remains intact during the 30-day recovery window. Billing continues unchanged; use Subscriptions to cancel separately.`
                      : deletionPending
                        ? "Deletion is pending or its status is unverified. Check its status before assuming recovery or final cleanup. No local data is removed by a status check."
                        : "Schedule deletion after a 30-day recovery window. Your subscription and discount remain unchanged; use Subscriptions to cancel separately. Final deletion removes your account and private data. Legally required billing, security, and backup records may be retained."
                  }
                  actionLabel={
                    deletionRecoverable
                      ? "Recover account"
                      : deletionPending
                        ? "Check deletion status"
                        : "Schedule deletion"
                  }
                  danger
                  onAction={(event) => {
                    if (
                      !open ||
                      tab !== "data" ||
                      !isLoaded ||
                      !userKey ||
                      deleteAccountBusy ||
                      currentAuthUserKeyRef.current !== userKey
                    )
                      return;
                    deleteAccountReturnRef.current = {
                      target: event.currentTarget,
                      url: window.location.href,
                      ownerId: userKey,
                    };
                    setDeleteConfirmation("");
                    setDeleteAccountOpen(true);
                  }}
                />
              </TabsContent>

              {/* STORAGE */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="storage">
                <StorageDashboard signedIn={loggedIn} />
                {loggedIn && userKey && <SettingsFiles key={userKey} owner={userKey} />}
                <div className="rounded-xl border border-border bg-card/60 p-5 space-y-3">
                  <h3 className="text-sm font-semibold">Local device data</h3>
                  <p className="text-xs text-muted-foreground">
                    Removes this account's chats, drafts, handoffs, work data, image history, and
                    preferences saved in this browser. Older saved data that isn't tied to any
                    account is removed too, so no one else who signs in here can see it. Other
                    accounts' data on this browser, display settings for this device, and your cloud
                    data stay as they are.
                  </p>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={localResetBusy || deleteAccountOpen || !isLoaded}
                    onClick={openLocalResetConfirmation}
                  >
                    <Trash2 className="w-4 h-4" />
                    {localResetBusy ? "Resetting…" : "Reset this profile's local data"}
                  </Button>
                </div>
              </TabsContent>

              {/* FAMILY CENTER */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="family">
                {!loggedIn ? (
                  <SignInGate label="Family Sharing" />
                ) : (
                  <FamilySharingPanel
                    plansLink={
                      isIOSApp ? null : (
                        <Link
                          to="/pricing"
                          onClick={closeForNavigation}
                          className="mt-2 inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4"
                        >
                          Compare Kova plans
                        </Link>
                      )
                    }
                  />
                )}
              </TabsContent>

              {/* REPORT ISSUE */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="report">
                <p className="text-xs text-muted-foreground">
                  Found a bug or something off? Send it to our team and we'll take a look.
                </p>
                <Button size="sm" asChild className="kova-settings-support-link self-start">
                  <Link to="/help" hash="support-form" onClick={closeForNavigation}>
                    <Bug className="w-4 h-4" />
                    Open bug report form
                  </Link>
                </Button>
              </TabsContent>

              {/* HELP CENTER */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="help">
                <Button size="sm" asChild className="kova-settings-support-link self-start">
                  <Link to="/help" onClick={closeForNavigation}>
                    <LifeBuoy className="w-4 h-4" />
                    Open help center
                  </Link>
                </Button>
              </TabsContent>

              {/* ABOUT */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="about">
                <p className="text-sm text-muted-foreground">
                  KovaGPT is built by Zachary Block. Our mission is to make a helpful, kind, and
                  trustworthy AI available to everyone.
                </p>
                <div className="text-xs text-muted-foreground space-y-1 pt-2">
                  <div>Version 1.0</div>
                  <div>
                    <Link to="/privacy" onClick={closeForNavigation} className="underline">
                      Privacy policy
                    </Link>
                    {" • "}
                    <Link to="/terms" onClick={closeForNavigation} className="underline">
                      Terms of service
                    </Link>
                  </div>
                </div>
              </TabsContent>

              {/* LOG OUT */}
              <TabsContent aria-labelledby={currentSectionHeadingId} value="logout">
                <p className="text-sm text-muted-foreground">
                  You'll be signed out of KovaGPT on this device.
                </p>
                <Button variant="destructive" size="sm" onClick={() => setLogoutConfirmOpen(true)}>
                  <LogOut className="w-4 h-4" />
                  Log out
                </Button>
              </TabsContent>
            </div>
          </Tabs>
        )}
      </Surface>
      <LogoutConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        onConfirm={handleLogout}
      />
      <AlertDialog
        open={localResetConfirmOpen && localResetConfirmationRef.current !== null}
        onOpenChange={(next) => {
          if (!next) {
            localResetConfirmationRef.current = null;
            setLocalResetConfirmOpen(false);
          }
        }}
      >
        <AlertDialogContent
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            localResetCancelRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const previous = localResetReturnRef.current;
            restoreDialogFocus(
              previous?.target,
              previous?.url,
              !previous ||
                previous.generation !== localResetScopeRef.current.generation ||
                previous.ownerId !== currentAuthUserKeyRef.current,
            );
            localResetReturnRef.current = null;
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Reset this profile's local data?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes this account's chats, drafts, handoffs, work data, image
              history, and preferences from this browser, along with older saved data that isn't
              tied to any account. Other accounts' data on this browser, display settings for this
              device, and your cloud data stay as they are. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={localResetCancelRef}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={confirmLocalReset}>
              Reset local data
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={clearMemoryConfirmOpen}
        onOpenChange={(next) => {
          if (!clearMemoryBusy) setClearMemoryConfirmOpen(next);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete saved cross-chat memory?</AlertDialogTitle>
            <AlertDialogDescription>
              Memory will first be turned off in this browser and any summary already in progress
              will finish before deletion runs. This permanently deletes every conversation summary
              stored for your account. Browser-saved chats are not deleted. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearMemoryBusy}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={handleClearSavedMemory}
              disabled={clearMemoryBusy}
            >
              {clearMemoryBusy ? "Deleting…" : "Delete saved memory"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={
          deleteAccountOpen &&
          open &&
          tab === "data" &&
          isLoaded &&
          deleteAccountReturnRef.current?.ownerId === userKey
        }
        onOpenChange={(next) => {
          if (deleteAccountBusy) return;
          setDeleteAccountOpen(next);
          if (!next) setDeleteConfirmation("");
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const previous = deleteAccountReturnRef.current;
            restoreDialogFocus(
              previous?.target,
              previous?.url,
              !open ||
                tab !== "data" ||
                !previous ||
                previous.ownerId !== currentAuthUserKeyRef.current,
            );
            deleteAccountReturnRef.current = null;
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deletionDialogView.recoverable
                ? "Recover your account?"
                : deletionDialogView.pending
                  ? "Account deletion status"
                  : "Schedule account deletion?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletionDialogView.recoverable
                ? `Recover before ${deletionDialogView.deadline} to keep the same account and data. Your subscription and discount are unchanged; recovery does not cancel billing.`
                : deletionDialogView.pending
                  ? "The recovery deadline may have passed or deletion status needs verification. A status check does not recover the account, start cleanup or change billing."
                  : "Your account and data stay recoverable for 30 days before final deletion. Scheduling does not cancel billing or change your discount; cancel separately in Subscriptions if desired. Legally required billing, security, and backup records may be retained. Type DELETE to schedule."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!deletionDialogView.pending && (
            <Input
              value={deleteConfirmation}
              onChange={(event) => setDeleteConfirmation(event.target.value)}
              placeholder="Type DELETE"
              aria-label="Type DELETE to confirm"
              autoComplete="off"
              disabled={!deletionDialogCurrent || deleteAccountBusy}
            />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!deletionDialogCurrent || deleteAccountBusy}>
              {deletionDialogView.pending ? "Close" : "Cancel"}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={
                !deletionDialogCurrent
                  ? undefined
                  : deletionDialogView.recoverable
                    ? handleRecoverAccount
                    : deletionDialogView.pending
                      ? handleCheckDeletion
                      : handleDeleteAccount
              }
              disabled={
                !deletionDialogCurrent ||
                (!deletionDialogView.pending && deleteConfirmation !== "DELETE") ||
                deleteAccountBusy
              }
            >
              {deleteAccountBusy
                ? "Working…"
                : deletionDialogView.recoverable
                  ? "Recover account"
                  : deletionDialogView.pending
                    ? "Check deletion status"
                    : "Schedule deletion"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return page ? (
    content
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {content}
    </Dialog>
  );
}

function SignInGate({ label }: { label: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
      <Lock className="w-5 h-5 mx-auto mb-2 opacity-60" />
      Sign in to use {label}.
    </div>
  );
}

function SecurityRow({
  title,
  body,
  actionLabel,
  onAction,
  danger,
}: {
  title: string;
  body: string;
  actionLabel: string;
  onAction: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  danger?: boolean;
}) {
  return (
    <div
      className={`kova-settings-reference-row flex flex-wrap items-start justify-between gap-3 py-4 transition-colors ${
        danger ? "kova-settings-danger-row" : ""
      }`}
    >
      <div className="min-w-0 flex-1 basis-48">
        <div className={`text-sm font-medium ${danger ? "text-destructive" : ""}`}>{title}</div>
        <div className="text-xs text-muted-foreground mt-1">{body}</div>
      </div>
      <Button
        size="sm"
        variant={danger ? "destructive" : "outline"}
        onClick={onAction}
        className={danger ? "shadow-sm" : ""}
      >
        {actionLabel}
      </Button>
    </div>
  );
}

function ToggleRow({
  title,
  hint,
  checked,
  onCheckedChange,
}: {
  title: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  const controlId = useId();
  const hintId = hint ? `${controlId}-hint` : undefined;
  return (
    <div className="kova-settings-row flex items-start justify-between">
      <div className="min-w-0">
        <label htmlFor={controlId} className="text-sm font-medium">
          {title}
        </label>
        {hint && (
          <div id={hintId} className="text-xs text-muted-foreground mt-0.5">
            {hint}
          </div>
        )}
      </div>
      <Switch
        id={controlId}
        aria-describedby={hintId}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

type WorkspaceDefaultValues = {
  project: string;
  work: string;
  prompt: string;
  research: string;
  artifact: string;
};

const DEFAULT_WORKSPACE_DEFAULTS: WorkspaceDefaultValues = {
  project: "Balanced",
  work: "Review before completion",
  prompt: "General",
  research: "Balanced sources",
  artifact: "Edit",
};

function WorkspaceDefaults({
  userKey,
  principalResolved,
}: {
  userKey: string | null;
  principalResolved: boolean;
}) {
  const [defaults, setDefaults] = useState<WorkspaceDefaultValues>(DEFAULT_WORKSPACE_DEFAULTS);

  useEffect(() => {
    if (!principalResolved) {
      setDefaults(DEFAULT_WORKSPACE_DEFAULTS);
      return;
    }
    const stored = loadPrincipalStoredRecord(WORKSPACE_DEFAULTS_KEY_BASE, userKey, {
      migrateLegacyGuest: userKey === null,
    });
    setDefaults(
      stored
        ? ({ ...DEFAULT_WORKSPACE_DEFAULTS, ...stored } as WorkspaceDefaultValues)
        : DEFAULT_WORKSPACE_DEFAULTS,
    );
  }, [principalResolved, userKey]);

  const update = (key: string, value: string) => {
    const next = { ...defaults, [key]: value };
    setDefaults(next);
    if (!principalResolved) return;
    try {
      savePrincipalStoredRecord(WORKSPACE_DEFAULTS_KEY_BASE, userKey, next);
    } catch {
      /* ignore */
    }
  };
  const fields = [
    ["project", "Project defaults", ["Balanced", "Concise instructions", "Detailed instructions"]],
    ["work", "Work defaults", ["Review before completion", "Approval gates", "Manual steps"]],
    ["prompt", "Prompt defaults", ["General", "Writing", "Research", "Analysis", "Coding"]],
    [
      "research",
      "Research defaults",
      ["Balanced sources", "Primary sources", "Academic sources", "Recent sources"],
    ],
    ["artifact", "Artifact defaults", ["Edit", "Preview", "Split view"]],
  ] as const;
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Workspace preferences</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Defaults are saved on this device and never imply an action ran.
        </p>
      </div>
      {fields.map(([key, label, options]) => (
        <div key={key} className="grid gap-1.5">
          <label htmlFor={`workspace-default-${key}`} className="text-xs text-muted-foreground">
            {label}
          </label>
          <Select value={defaults[key]} onValueChange={(value) => update(key, value)}>
            <SelectTrigger id={`workspace-default-${key}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
    </section>
  );
}

// FinancesPanel removed - the Finances tab is no longer part of Settings.

// Limited settings panel shown to signed-out visitors. Includes only privacy
// preferences and appearance. All copy is KovaGPT-branded (not copied from
// any other provider).
function SignedOutSettings({
  settings,
  setMode,
  onSignIn,
  onClose,
}: {
  settings: Settings;
  setMode: (m: ThemeMode) => void;
  onSignIn: () => void;
  onClose: () => void;
}) {
  const [section, setSection] = useState<"general" | "data" | "help">("general");

  return (
    <div className="kova-settings-surface flex max-h-[78vh] min-h-0 flex-1 flex-col overflow-hidden bg-[var(--surface-modal)] md:flex-row">
      <nav
        aria-label="Settings sections"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-border p-2 md:w-56 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:p-3"
      >
        {(
          [
            ["general", "General", Cog],
            ["data", "Data controls", Database],
            ["help", "Help & legal", LifeBuoy],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => setSection(value)}
            aria-current={section === value}
            className={`flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
              section === value
                ? "bg-accent text-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="kova-settings-guest-content min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {section === "general" ? (
          <section className="space-y-4">
            <h3>General</h3>
            <div className="kova-settings-reference-group">
              <div className="kova-settings-reference-row">
                <span className="text-sm">Appearance</span>
                <div className="w-44">
                  <Select
                    value={settings.mode ?? "system"}
                    onValueChange={(v) => setMode(v as ThemeMode)}
                  >
                    <SelectTrigger
                      aria-label="Appearance"
                      className="kova-settings-reference-select"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="system">System</SelectItem>
                      <SelectItem value="light">Light</SelectItem>
                      <SelectItem value="dark">Dark</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="kova-settings-reference-row">
                <div className="min-w-0">
                  <div className="text-sm">Account</div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sign in to use account-backed chats, memory, and paid features. Browser
                    preferences stay on this device.
                  </p>
                </div>
                <Button onClick={onSignIn} className="h-9 rounded-full px-5 text-sm">
                  Sign in
                </Button>
              </div>
            </div>
          </section>
        ) : section === "data" ? (
          <div className="space-y-5">
            <h3>Data controls</h3>

            <div className="rounded-xl border border-border/60 bg-card/40 p-4">
              <div className="text-sm font-medium">How signed-out data is stored</div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Signed-out chats stay in this tab until you refresh or close it. Your appearance
                preference remains in this browser, but nothing here is synced to an account. Read
                the{" "}
                <Link
                  to="/privacy"
                  onClick={onClose}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Privacy Policy
                </Link>{" "}
                for the data-processing terms that apply.
              </p>
            </div>
          </div>
        ) : (
          <section className="kova-settings-help-links" aria-labelledby="guest-help-title">
            <h2 id="guest-help-title" className="text-lg font-semibold">
              Help & legal
            </h2>
            <p className="text-sm text-muted-foreground">
              Get answers, review plans, or read how KovaGPT works.
            </p>
            <Link to="/help" onClick={onClose}>
              Help center <ExternalLink aria-hidden="true" />
            </Link>
            <Link to="/pricing" onClick={onClose}>
              Plans and subscriptions <ExternalLink aria-hidden="true" />
            </Link>
            <Link to="/terms" onClick={onClose}>
              Terms of Service <ExternalLink aria-hidden="true" />
            </Link>
            <Link to="/privacy" onClick={onClose}>
              Privacy Policy <ExternalLink aria-hidden="true" />
            </Link>
          </section>
        )}
      </div>
    </div>
  );
}

function FamilyControlsUnavailable() {
  return (
    <div className="rounded-lg border border-dashed border-border p-4" role="note">
      <p className="text-sm font-medium">Family controls are not available yet</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        KovaGPT does not currently enforce an account-level family content policy or a PIN lock. Use
        your device and network parental controls in the meantime.
      </p>
    </div>
  );
}

// ---------- Keyboard shortcuts editor ----------

function ShortcutsEditor({
  userKey,
  principalResolved,
}: {
  userKey: string | null;
  principalResolved: boolean;
}) {
  type Shortcut = import("@/lib/shortcuts").Shortcut;
  type Retry =
    | { kind: "reset" }
    | { kind: "load" }
    | { kind: "record"; id: string }
    | { kind: "save"; id: string; combo: string };
  type Action =
    { kind: "reset" } | { kind: "save"; id: string; combo?: string; event?: KeyboardEvent };
  const principal = principalResolved ? browserStoragePrincipal(userKey) : null;
  const principalRef = useRef(principal);
  principalRef.current = principal;
  const activeRef = useRef(true);
  const operationRef = useRef(0);
  const busyRef = useRef(false);
  const headingRef = useRef<HTMLParagraphElement>(null);
  const [pending, setPending] = useState(false);
  const [loadRetry, setLoadRetry] = useState(0);
  const [failure, setFailure] = useState<{
    principal: string;
    message: string;
    retry: Retry;
  } | null>(null);
  const [list, setList] = useState<Shortcut[]>([]);
  const [listPrincipal, setListPrincipal] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const ready = principal !== null && listPrincipal === principal;
  const visibleList = useMemo(() => (ready ? list : []), [list, ready]);
  const visibleFailure = failure?.principal === principal ? failure : null;

  useEffect(() => {
    let cancelled = false;
    activeRef.current = true;
    operationRef.current += 1;
    busyRef.current = false;
    setPending(false);
    setFailure(null);
    setRecordingId(null);
    (async () => {
      try {
        const mod = await import("@/lib/shortcuts");
        if (!cancelled && principalRef.current === principal) {
          setList(principal ? mod.loadShortcuts(userKey) : []);
          setListPrincipal(principal);
        }
      } catch {
        if (!cancelled && principal && principalRef.current === principal)
          setFailure({
            principal,
            message: "Keyboard shortcuts could not be loaded. Try loading them again.",
            retry: { kind: "load" },
          });
      }
    })();
    return () => {
      cancelled = true;
      activeRef.current = false;
      operationRef.current += 1;
    };
  }, [principal, userKey, loadRetry]);

  useEffect(() => {
    if (!principalResolved || !principal) return;
    const reset = (event: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(event, userKey)) return;
      operationRef.current += 1;
      busyRef.current = false;
      setPending(false);
      setFailure(null);
      setList([]);
      setListPrincipal(null);
      setRecordingId(null);
      setLoadRetry((value) => value + 1);
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    return () => window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
  }, [principal, principalResolved, userKey]);

  const perform = useCallback(
    async (action: Action) => {
      if (
        !ready ||
        !principal ||
        !activeRef.current ||
        principalRef.current !== principal ||
        busyRef.current
      )
        return;
      const operation = ++operationRef.current;
      const current = () =>
        activeRef.current &&
        principalRef.current === principal &&
        operationRef.current === operation;
      busyRef.current = true;
      setPending(true);
      setFailure(null);
      setRecordingId(null);
      // This retained status target survives a failed-action button disappearing.
      headingRef.current?.focus({ preventScroll: true });
      const shortcut =
        action.kind === "save" ? visibleList.find((item) => item.id === action.id) : null;
      let retry: Retry =
        action.kind === "reset" ? { kind: "reset" } : { kind: "record", id: action.id };
      try {
        const mod = await import("@/lib/shortcuts");
        if (!current()) return;
        if (action.kind === "reset") {
          if (!mod.resetShortcuts(userKey))
            throw new Error(
              "Keyboard shortcuts could not be reset in this browser. Your current shortcuts are still shown.",
            );
          setList(mod.DEFAULT_SHORTCUTS);
          toast.success("Shortcuts reset");
        } else {
          if (!shortcut) return;
          const combo =
            action.combo ??
            (action.event ? mod.shortcutComboFromKeyboardEvent(action.event) : null);
          if (!combo)
            throw new Error(
              `That key cannot be used for “${shortcut.label}”. Record another shortcut.`,
            );
          const conflict = visibleList.find(
            (item) => item.id !== action.id && item.combo === combo,
          );
          if (conflict)
            throw new Error(
              `“${shortcut.label}” cannot use ${combo}; it is already assigned to “${conflict.label}”. Record another shortcut.`,
            );
          retry = { kind: "save", id: action.id, combo };
          const next = visibleList.map((item) =>
            item.id === action.id ? { ...item, combo } : item,
          );
          if (!mod.saveShortcuts(userKey, next))
            throw new Error(
              `The “${shortcut.label}” shortcut could not be saved in this browser. Your previous shortcut is still shown.`,
            );
          setList(next);
        }
      } catch (cause) {
        if (current())
          setFailure({
            principal,
            retry,
            message:
              cause instanceof Error &&
              (cause.message.includes("Keyboard shortcuts") ||
                cause.message.includes(shortcut?.label ?? "\0"))
                ? cause.message
                : `Could not ${action.kind === "reset" ? "reset keyboard shortcuts" : `save the “${shortcut?.label ?? "selected"}” shortcut`}. Try again.`,
          });
      } finally {
        if (current()) {
          busyRef.current = false;
          setPending(false);
        }
      }
    },
    [principal, ready, userKey, visibleList],
  );

  useEffect(() => {
    if (!recordingId) return;
    const onKey = (event: KeyboardEvent) => {
      if (!ready || busyRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (["Shift", "Control", "Meta", "Alt"].includes(event.key)) return;
      void perform({ kind: "save", id: recordingId, event });
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKey, {
        capture: true,
      } as unknown as EventListenerOptions);
  }, [recordingId, ready, perform]);

  const record = (id: string) => {
    if (!ready || pending || !activeRef.current || principalRef.current !== principal) return;
    headingRef.current?.focus({ preventScroll: true });
    setFailure(null);
    setRecordingId(id);
  };
  return (
    <div className="space-y-2" aria-busy={!ready || pending}>
      <p
        ref={headingRef}
        tabIndex={-1}
        className={pending ? "text-sm text-muted-foreground" : "sr-only"}
      >
        {pending ? "Saving keyboard shortcuts…" : "Keyboard shortcut preferences"}
      </p>
      {visibleFailure && (
        <div role="alert" className="space-y-2 rounded-lg border border-destructive/40 p-3 text-sm">
          <p className="text-destructive">{visibleFailure.message}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                if (!activeRef.current || principalRef.current !== principal) return;
                const retry = visibleFailure.retry;
                if (retry.kind === "load") {
                  headingRef.current?.focus({ preventScroll: true });
                  setLoadRetry((value) => value + 1);
                } else if (retry.kind === "record") record(retry.id);
                else void perform(retry);
              }}
            >
              {visibleFailure.retry.kind === "reset"
                ? "Retry reset"
                : visibleFailure.retry.kind === "save"
                  ? "Retry save"
                  : visibleFailure.retry.kind === "load"
                    ? "Retry loading shortcuts"
                    : "Record again"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (!activeRef.current || principalRef.current !== principal) return;
                headingRef.current?.focus({ preventScroll: true });
                setFailure(null);
              }}
            >
              Dismiss error
            </Button>
          </div>
        </div>
      )}
      <div className="rounded-lg border border-border divide-y divide-border">
        {ready ? (
          visibleList.map((shortcut) => (
            <ShortcutRow
              key={shortcut.id}
              id={shortcut.id}
              label={shortcut.label}
              description={shortcut.description}
              combo={shortcut.combo}
              recording={recordingId === shortcut.id}
              onRecord={() => record(shortcut.id)}
              onCancel={() => setRecordingId(null)}
            />
          ))
        ) : (
          <p role="status" className="px-3 py-4 text-sm text-muted-foreground">
            Loading shortcuts…
          </p>
        )}
      </div>
      <div>
        <Button
          size="sm"
          variant="outline"

          disabled={!ready || pending}
          onClick={() => void perform({ kind: "reset" })}
        >
          Reset to defaults
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Shortcuts stay in this browser when storage is available.
      </p>
    </div>
  );
}

function ShortcutRow({
  label,
  description,
  combo,
  recording,
  onRecord,
  onCancel,
}: {
  id: string;
  label: string;
  description: string;
  combo: string;
  recording: boolean;
  onRecord: () => void;
  onCancel: () => void;
}) {
  const [display, setDisplay] = useState(combo);
  useEffect(() => {
    let alive = true;
    (async () => {
      const mod = await import("@/lib/shortcuts");
      if (alive) setDisplay(mod.displayCombo(combo));
    })();
    return () => {
      alive = false;
    };
  }, [combo]);
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">{description}</div>
      </div>
      <button
        type="button"
        aria-label={`${recording ? "Stop recording" : "Change"} shortcut for ${label}`}
        aria-pressed={recording}
        onClick={recording ? onCancel : onRecord}
        className={`min-h-11 text-xs px-3 py-1.5 rounded-md border font-mono min-w-[8rem] text-center transition ${
          recording
            ? "border-primary bg-primary/10 text-primary animate-pulse"
            : "border-border hover:bg-accent"
        }`}
      >
        {recording ? "Press keys…" : display}
      </button>
    </div>
  );
}

// ---------- Location availability ----------

function LocationControlsUnavailable() {
  return (
    <div className="rounded-lg border border-dashed border-border p-4" role="note">
      <div className="flex gap-3">
        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium">Device location is not requested</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            KovaGPT will not request, save, or send your device coordinates from Settings. You can
            still type a city or place into chat when location context is useful.
          </p>
        </div>
      </div>
    </div>
  );
}
