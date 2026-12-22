import { DeveloperSecurityPanel } from "@/components/DeveloperSecurityPanel";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useUser, SignInButton } from "@/components/auth/ClerkSafe";
import type { ReactNode } from "react";
import {
  BookOpen,
  BarChart3,
  ChevronLeft,
  CreditCard,
  Folder,
  FlaskConical,
  KeyRound,
  Layers3,
  Grid2X2,
  List,
  Menu,
  Settings,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NovaLogo } from "@/components/NovaLogo";
import "@/styles/developer-console.css";
import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";
import { DeveloperMembersPanel } from "@/components/DeveloperMembersPanel";
import { DeveloperFundingPanel } from "@/components/DeveloperFundingPanel";
import { DeveloperCreditWallet } from "@/components/DeveloperCreditWallet";
import { developerConsoleErrorText } from "@/lib/developer-console-errors.mjs";
import { DeveloperFilesPanel } from "@/components/DeveloperFilesPanel";
import { DeveloperPlayground } from "@/components/DeveloperPlayground";
import { DeveloperMcpConnectionsPanel } from "@/components/DeveloperMcpConnectionsPanel";
import { DeveloperResourcePanel } from "@/components/DeveloperResourcePanel";
import {
  developerResourceSections,
  type DeveloperResourceSection,
} from "@/lib/pricing/developer-resource-console.mjs";
import { DeveloperModelCatalog } from "@/components/DeveloperModelCatalog";
import { DeveloperRequestTrace } from "@/components/DeveloperRequestTrace";
import {
  developerUsageDimensions,
  type DeveloperUsageSummary,
} from "@/lib/pricing/developer-usage-summary.mjs";
type Row = Record<string, string | number | boolean | null | string[]>;
const CSV_FIELDS = [
  "id",
  "account_id",
  "project_id",
  "api_key_id",
  "public_model",
  "capability",
  "created_at",
  "settled_at",
  "settlement_state",
  "input_tokens",
  "cached_input_tokens",
  "image_input_tokens",
  "output_tokens",
  "reasoning_tokens",
  "web_search_calls",
  "moderation_requests",
  "transcription_seconds",
  "speech_character_credits",
  "translation_seconds",
  "realtime_text_input_tokens",
  "realtime_cached_text_tokens",
  "realtime_audio_input_tokens",
  "realtime_cached_audio_tokens",
  "realtime_text_output_tokens",
  "realtime_audio_output_tokens",
  "container_1g_sessions",
  "browser_sessions_60s",
  "final_customer_charge",
  "maximum_reserved_charge",
  "currency",
] as const;
function downloadUsageCsv(rows: Row[], filename: string) {
  const cell = (value: unknown) => {
    let text = String(value ?? "");
    if (/^[=+@-]/.test(text.trimStart()) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const csv = [
    CSV_FIELDS.join(","),
    ...rows.map((row) => CSV_FIELDS.map((field) => cell(row[field])).join(",")),
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type ConsoleData = {
  enabled: boolean;
  workspaceV2?: boolean;
  organizationSettings?: boolean;
  archiveEnabled?: boolean;
  serviceAccountsEnabled?: boolean;
  serviceAccounts?: Row[];
  moderationEnabled?: boolean;
  transcriptionEnabled?: boolean;
  speechEnabled?: boolean;
  realtimeEnabled?: boolean;
  translationEnabled?: boolean;
  mcpReadEnabled?: boolean;
  decisionsEnabled?: boolean;
  analysisEnabled?: boolean;
  computerEnabled?: boolean;
  browserEnabled?: boolean;
  consumerCreditSharing?: boolean;
  accounts: Row[];
  projects: Row[];
  keys: Row[];
  limits: Row[];
  usage: Row[];
  balances: Row[];
  limitsPage: number;
  limitsHasMore: boolean;
  usagePage?: number;
  usageHasMore?: boolean;
};
const WORKSPACE_SECTIONS = [
  "overview",
  "playground",
  "projects",
  "keys",
  "models",
  "files",
  "uploads",
  "agents",
  "skills",
  "prompts",
  "conversations",
  "vector-stores",
  "batches",
  "automations",
  "response-jobs",
  "research-runs",
  "mcp-connections",
  "webhooks",
  "usage",
  "costs",
  "logs",
  "billing",
  "limits",
  "settings",
] as const;
type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

export const Route = createFileRoute("/developers/console")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    section?: WorkspaceSection;
    funding?: "returned" | "canceled";
    trace?: string;
  } => ({
    section: WORKSPACE_SECTIONS.find((section) => section === search.section),
    trace:
      typeof search.trace === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        search.trace,
      )
        ? search.trace.toLowerCase()
        : undefined,
    funding:
      search.funding === "returned" || search.funding === "canceled" ? search.funding : undefined,
  }),
  component: DeveloperConsole,
  head: () => ({
    meta: [
      { title: "Developer console | KovaGPT" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
function DeveloperWorkspace({
  children,
  authenticated = false,
  section = "overview",
  context,
}: {
  children: ReactNode;
  authenticated?: boolean;
  section?: WorkspaceSection;
  context?: ReactNode;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  useEffect(() => setMobileNavOpen(false), [section]);
  const navigation = [
    {
      label: "Workspace",
      items: [
        { label: "Overview", anchor: "overview", icon: Grid2X2 },
        { label: "Playground", anchor: "playground", icon: FlaskConical },
        { label: "Models", anchor: "models", icon: Layers3 },
        { label: "Files", anchor: "files", icon: Folder },
        { label: "Uploads", anchor: "uploads", icon: Folder },
        { label: "Agents", anchor: "agents", icon: Layers3 },
        { label: "Skills", anchor: "skills", icon: BookOpen },
        { label: "Prompts", anchor: "prompts", icon: BookOpen },
        { label: "Conversations", anchor: "conversations", icon: List },
        { label: "Vector stores", anchor: "vector-stores", icon: Layers3 },
        { label: "Batches", anchor: "batches", icon: List },
        { label: "Automations", anchor: "automations", icon: Settings },
        { label: "Background responses", anchor: "response-jobs", icon: List },
        { label: "Research runs", anchor: "research-runs", icon: List },
        { label: "MCP connections", anchor: "mcp-connections", icon: List },
        { label: "Webhooks", anchor: "webhooks", icon: SlidersHorizontal },
      ],
    },
    {
      label: "Analytics",
      items: [
        { label: "Usage", anchor: "usage", icon: BarChart3 },
        { label: "Costs", anchor: "costs", icon: CreditCard },
        { label: "Logs", anchor: "logs", icon: List },
      ],
    },
    {
      label: "Manage",
      items: [
        { label: "Projects", anchor: "projects", icon: Users },
        { label: "API keys", anchor: "keys", icon: KeyRound },
        { label: "Billing", anchor: "billing", icon: CreditCard },
        { label: "Limits", anchor: "limits", icon: SlidersHorizontal },
        { label: "Settings", anchor: "settings", icon: Settings },
      ],
    },
  ] as const;
  return (
    <div
      data-developer-workspace
      className="min-h-dvh min-w-0 w-full bg-background font-sans text-foreground [overflow-wrap:anywhere]"
    >
      <header className="sticky top-0 z-30 flex min-h-14 min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11 shrink-0 md:hidden"
            aria-label={mobileNavOpen ? "Close developer navigation" : "Open developer navigation"}
            aria-expanded={mobileNavOpen}
            aria-controls="developer-workspace-navigation"
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>
          <Link
            to="/developers"
            className="flex shrink-0 items-center gap-2 text-lg font-semibold tracking-tight"
          >
            <NovaLogo decorative className="size-6" />
            <span>KovaGPT</span>
          </Link>
          <span aria-hidden="true" className="text-muted-foreground">
            /
          </span>
          <span className="min-w-0 text-sm text-muted-foreground">
            API<span className="hidden sm:inline"> Platform</span>
          </span>
        </div>
        {context && (
          <div className="order-last w-full min-w-0 pb-3 lg:order-none lg:w-auto lg:flex-1 lg:pb-0">
            {context}
          </div>
        )}
        <Link
          to="/"
          aria-label="Back to KovaGPT"
          className="kova-button inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">KovaGPT</span>
        </Link>
      </header>
      <div className="grid min-h-[calc(100dvh-3.5rem)] w-full min-w-0 grid-cols-[minmax(0,1fr)] md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[256px_minmax(0,1fr)]">
        <aside
          id="developer-workspace-navigation"
          className={`min-w-0 rounded-b-[var(--kova-radius-panel)] border-b border-border bg-sidebar px-3 py-4 md:block md:rounded-none md:border-b-0 md:border-r md:bg-background md:px-3 md:py-4 ${mobileNavOpen ? "block" : "hidden"}`}
        >
          <nav
            aria-label="Developer workspace"
            className="flex max-h-[70dvh] flex-col gap-1 overflow-y-auto overscroll-contain md:sticky md:top-36 md:max-h-[calc(100dvh-10rem)] lg:top-20 lg:max-h-[calc(100dvh-6rem)]"
          >
            {navigation.map((group) => {
              const items = group.items.filter(
                (item) => authenticated || item.anchor === "overview",
              );
              if (items.length === 0) return null;
              return (
                <div key={group.label} className="mb-3 flex min-w-0 flex-col gap-0.5">
                  {authenticated && (
                    <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">
                      {group.label}
                    </p>
                  )}
                  {items.map(({ label, anchor, icon: Icon }) => (
                    <Link
                      key={anchor}
                      to="/developers/console"
                      search={{ section: anchor }}
                      onClick={() => setMobileNavOpen(false)}
                      aria-current={section === anchor ? "page" : undefined}
                      className={`flex min-h-11 items-center gap-2.5 rounded-[var(--kova-radius-sidebar)] px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-8 ${section === anchor ? "bg-sidebar-active font-medium text-foreground" : "text-muted-foreground hover:bg-sidebar-hover hover:text-foreground"}`}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {label}
                    </Link>
                  ))}
                </div>
              );
            })}
            <Link
              to="/developers/$docSlug"
              params={{ docSlug: "docs" }}
              className="flex min-h-10 items-center gap-2.5 rounded-[var(--kova-radius-sidebar)] px-3 text-sm text-muted-foreground hover:bg-sidebar-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BookOpen className="size-4 shrink-0" aria-hidden="true" /> Documentation
            </Link>
          </nav>
        </aside>
        <main
          id="main-content"
          tabIndex={-1}
          data-ui-reference="chatgpt-settings-form"
          className="w-full min-w-0 max-w-full space-y-5 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 [&_button]:max-w-full [&_button]:whitespace-normal"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
function DeveloperConsole() {
  const { isSignedIn, user } = useUser();
  const search = Route.useSearch();
  const section = search.trace
    ? "logs"
    : (search.section ?? (search.funding ? "billing" : "overview"));
  if (isSignedIn && user?.id)
    return (
      <OwnedDeveloperConsole
        key={user.id}
        userId={user.id}
        section={section}
        trace={search.trace}
      />
    );
  return (
    <DeveloperWorkspace>
      <section id="overview" className="space-y-4 rounded-xl border border-border p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Developer workspace</h1>
        <p className="text-sm text-muted-foreground">
          Sign in with your existing KovaGPT account to manage your API projects.
        </p>
        <SignInButton mode="modal">
          <Button>Sign in to continue</Button>
        </SignInButton>
      </section>
    </DeveloperWorkspace>
  );
}
function OwnedDeveloperConsole({
  userId,
  section,
  trace,
}: {
  userId: string;
  section: WorkspaceSection;
  trace?: string;
}) {
  const isSignedIn = true;
  const ownerRef = useRef<string | null>(userId);
  const [limitsPage, setLimitsPage] = useState(0);
  const limitsPageRef = useRef(limitsPage);
  limitsPageRef.current = limitsPage;
  const loadVersion = useRef(0);
  const [data, setData] = useState<ConsoleData | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [secret, setSecret] = useState("");
  const [serviceAccountId, setServiceAccountId] = useState("");
  const [lifetimeDays, setLifetimeDays] = useState("89");
  const validLifetime =
    Number.isInteger(Number(lifetimeDays)) &&
    Number(lifetimeDays) >= 1 &&
    Number(lifetimeDays) <= 89;
  const [serviceAudit, setServiceAudit] = useState<{ account: string; events: Row[] } | null>(null);
  const [projectName, setProjectName] = useState("");
  const [renameId, setRenameId] = useState("");
  const projectCreateId = useRef<string | null>(null);
  const [account, setAccount] = useState(""),
    [project, setProject] = useState(""),
    [name, setName] = useState(""),
    [currency, setCurrency] = useState("USD");
  useEffect(() => setServiceAccountId(""), [account, project]);
  const [requestLimit, setRequestLimit] = useState(""),
    [daily, setDaily] = useState(""),
    [monthly, setMonthly] = useState(""),
    [concurrent, setConcurrent] = useState("1"),
    [scopes, setScopes] = useState<string[]>(["chat"]);
  const [modelFilter, setModelFilter] = useState("");
  const [modelDraft, setModelDraft] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [endDateFilter, setEndDateFilter] = useState("");
  const [usageProject, setUsageProject] = useState("");
  const [usageKey, setUsageKey] = useState("");
  const [usagePage, setUsagePage] = useState(0);
  const [loadedUsageQuery, setLoadedUsageQuery] = useState<string | null>(null);
  const usageParams = new URLSearchParams({ usagePage: String(usagePage) });
  for (const [key, value] of [
    ["usageAccount", account],
    ["usageProject", usageProject],
    ["usageKey", usageKey],
    ["usageModel", modelFilter.trim()],
    ["usageService", serviceFilter.trim()],
    ["usageStatus", statusFilter],
    ["usageFrom", dateFilter],
    ["usageThrough", endDateFilter],
  ]) {
    if (value) usageParams.set(key, value);
  }
  const usageQuery = usageParams.toString();
  usageParams.delete("usagePage");
  const summaryQuery = usageParams.toString();
  const [summary, setSummary] = useState<{
    query: string;
    data: DeveloperUsageSummary;
    readAt: string;
  } | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const summaryAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    setSummary(null);
    setSummaryError("");
    setSummaryBusy(false);
    return () => {
      summaryAbort.current?.abort();
      summaryAbort.current = null;
    };
  }, [summaryQuery, userId]);
  const loadSummary = async () => {
    if (summaryAbort.current || !dateFilter || !endDateFilter) return;
    const controller = new AbortController();
    summaryAbort.current = controller;
    setSummaryBusy(true);
    setSummaryError("");
    try {
      const response = await fetchWithTimeoutAuthenticated(
        `/api/developer/console?${summaryQuery}&usageSummary=1`,
        { signal: controller.signal, headers: { "X-Kova-Expected-User": userId } },
        45_000,
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(
          result.error?.code === "developer_summary_range_too_large"
            ? "More than 5,000 matching records. Narrow the date range or choose a project."
            : result.error?.code === "developer_summary_range_invalid"
              ? "Select a date range of 93 days or less."
              : developerConsoleErrorText(result, "Could not load analytics."),
        );
      if (!controller.signal.aborted && summaryAbort.current === controller) {
        setSummary({ query: summaryQuery, data: result.summary, readAt: result.summaryReadAt });
      }
    } catch (cause) {
      if (!controller.signal.aborted && summaryAbort.current === controller)
        setSummaryError(cause instanceof Error ? cause.message : "Could not load analytics.");
    } finally {
      if (summaryAbort.current === controller) {
        summaryAbort.current = null;
        setSummaryBusy(false);
      }
    }
  };
  const currentSummary = summary?.query === summaryQuery ? summary : null;
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState("");
  const exportAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    setExportBusy(false);
    setExportError("");
    return () => {
      exportAbort.current?.abort();
      exportAbort.current = null;
    };
  }, [summaryQuery, userId]);
  const exportRange = async () => {
    if (exportAbort.current || !dateFilter || !endDateFilter) return;
    const controller = new AbortController();
    exportAbort.current = controller;
    setExportBusy(true);
    setExportError("");
    try {
      const response = await fetchWithTimeoutAuthenticated(
        `/api/developer/console?${summaryQuery}&usageExport=1`,
        {
          signal: controller.signal,
          headers: { "X-Kova-Expected-User": userId },
        },
        45_000,
      );
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.exportRows))
        throw new Error(
          result.error?.code === "developer_summary_range_too_large"
            ? "More than 5,000 matching records. Choose a narrower date range."
            : developerConsoleErrorText(result, "Export could not be completed."),
        );
      if (!controller.signal.aborted && exportAbort.current === controller)
        downloadUsageCsv(result.exportRows, `kova-api-usage-${dateFilter}-${endDateFilter}.csv`);
    } catch (cause) {
      if (!controller.signal.aborted && exportAbort.current === controller)
        setExportError(cause instanceof Error ? cause.message : "Export failed.");
    } finally {
      if (exportAbort.current === controller) {
        exportAbort.current = null;
        setExportBusy(false);
      }
    }
  };
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const owner = ownerRef.current;
      if (owner !== userId) return;
      const version = ++loadVersion.current;
      const response = await fetchWithTimeoutAuthenticated(
        `/api/developer/console?limitsPage=${limitsPageRef.current}&${usageQuery}`,
        { signal, headers: { "X-Kova-Expected-User": userId } },
      );
      const value = await response.json().catch(() => null);
      if (!response.ok || !value)
        throw new Error(
          developerConsoleErrorText(value, "Could not load your developer workspace."),
        );
      if (!signal?.aborted && owner === ownerRef.current && version === loadVersion.current) {
        setData(value);
        setLoadedUsageQuery(usageQuery);
      }
    },
    [userId, usageQuery],
  );
  useEffect(() => {
    ownerRef.current = userId;
    const controller = new AbortController();
    setError("");
    load(controller.signal).catch((cause) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => {
      ownerRef.current = null;
      controller.abort();
    };
  }, [userId, load, limitsPage]);
  const mutate = async (body: Record<string, unknown>) => {
    const owner = ownerRef.current;
    setBusy(true);
    setError("");
    setSecret("");
    try {
      const response = await fetchWithTimeoutAuthenticated("/api/developer/console", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Kova-Expected-User": userId },
        body: JSON.stringify(body),
      });
      const value = await response.json().catch(() => null);
      if (!response.ok || !value)
        throw new Error(developerConsoleErrorText(value, "The change could not be confirmed."));
      if (owner !== ownerRef.current) return;
      if (value.secret) setSecret(value.secret);
      if (
        ["create_account", "create_project", "ensure_workspace"].includes(String(body.operation)) &&
        typeof value.accountId === "string"
      ) {
        setAccount(value.accountId);
        if (typeof value.projectId === "string") setProject(value.projectId);
      }
      if (body.operation === "create_project" || body.operation === "rename_project") {
        setProjectName("");
        setRenameId("");
        projectCreateId.current = null;
      }
      await load();
    } catch (cause) {
      if (owner === ownerRef.current)
        setError(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      if (owner === ownerRef.current) setBusy(false);
    }
  };
  const limits = () => ({
    request: Number(requestLimit),
    daily: Number(daily),
    monthly: Number(monthly),
    concurrent: Number(concurrent),
  });
  useEffect(() => {
    if (section !== "keys" && section !== "limits") setSecret("");
  }, [section]);
  const autoSelected = useRef(false);
  const provisioning = useRef(false);
  const [setupAttempt, setSetupAttempt] = useState(0);
  const shouldProvision = data?.workspaceV2 === true && data.accounts.length === 0;
  useEffect(() => {
    if (!shouldProvision || provisioning.current) return;
    const controller = new AbortController();
    provisioning.current = true;
    setBusy(true);
    setError("");
    void (async () => {
      try {
        const response = await fetchWithTimeoutAuthenticated("/api/developer/console", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json", "X-Kova-Expected-User": userId },
          body: JSON.stringify({ operation: "ensure_workspace" }),
        });
        const value = await response.json();
        if (
          !response.ok ||
          typeof value.accountId !== "string" ||
          typeof value.projectId !== "string"
        )
          throw new ErrordeveloperConsoleErrorText(
            value,
            "Workspace setup could not be confirmed.",
          );
        if (!controller.signal.aborted && ownerRef.current === userId) {
          setAccount(value.accountId);
          setProject(value.projectId);
          setBusy(false);
        }
      } catch (cause) {
        if (!controller.signal.aborted && ownerRef.current === userId)
          setError(cause instanceof Error ? cause.message : "Workspace setup failed.");
      } finally {
        if (!controller.signal.aborted) {
          provisioning.current = false;
          setBusy(false);
        }
      }
    })();
    return () => {
      controller.abort();
      provisioning.current = false;
    };
    // The setup RPC is idempotent; it may safely repeat after an interrupted login.
  }, [shouldProvision, userId, setupAttempt]);
  useEffect(() => {
    if (!data || autoSelected.current) return;
    autoSelected.current = true;
    if (data.accounts.length !== 1) return;
    const id = String(data.accounts[0].account_id);
    setAccount(id);
    const projects = data.projects.filter((row) => row.account_id === id);
    if (projects.length === 1) setProject(String(projects[0].id));
  }, [data]);
  const selected = data?.balances.find((row) => row.id === account);
  const usageReady = loadedUsageQuery === usageQuery;
  const visibleUsage = usageReady ? (data?.usage ?? []) : [];
  const clearUsageFilters = () => {
    setModelFilter("");
    setModelDraft("");
    setServiceFilter("");
    setStatusFilter("");
    setDateFilter("");
    setEndDateFilter("");
    setUsageProject("");
    setUsageKey("");
    setUsagePage(0);
  };
  const settledByCurrency = new Map<string, number>();
  for (const row of visibleUsage) {
    if (row.final_customer_charge == null) continue;
    const amount = Number(row.final_customer_charge);
    const currency = String(row.currency);
    if (Number.isFinite(amount))
      settledByCurrency.set(currency, (settledByCurrency.get(currency) ?? 0) + amount);
  }
  const tokenDimensions = [
    "input_tokens",
    "cached_input_tokens",
    "image_input_tokens",
    "output_tokens",
  ] as const;
  const tokenTotals = Object.fromEntries(
    tokenDimensions.map((dimension) => [
      dimension,
      visibleUsage.reduce((total, row) => {
        const value = row[dimension];
        return (
          total +
          (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0)
        );
      }, 0),
    ]),
  );
  const measuredRequests = visibleUsage.filter((row) =>
    tokenDimensions.some((dimension) => typeof row[dimension] === "number"),
  ).length;
  const activityByDay = new Map<string, number>();
  for (const row of visibleUsage) {
    const day = String(row.created_at).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) activityByDay.set(day, (activityByDay.get(day) ?? 0) + 1);
  }
  const activity = [...activityByDay].sort(([a], [b]) => a.localeCompare(b));
  const peak = Math.max(1, ...activity.map(([, count]) => count));
  const fieldClass = "mt-1 block w-full min-w-0";
  return (
    <DeveloperWorkspace
      authenticated
      section={section}
      context={
        <section
          aria-label="Account and project selection"
          className="mx-auto grid w-full min-w-0 max-w-[560px] grid-cols-2 gap-2 sm:gap-3"
        >
          <div className="min-w-0">
            <label className="sr-only" htmlFor="developer-console-account">
              Account
            </label>
            <Select
              disabled={busy || !data}
              value={account || "__none__"}
              onValueChange={(value) => {
                setAccount(value === "__none__" ? "" : value);
                setRenameId("");
                setProjectName("");
                projectCreateId.current = null;
                setProject("");
                setSecret("");
                clearUsageFilters();
              }}
            >
              <SelectTrigger id="developer-console-account" className="bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Select account</SelectItem>
                {data?.accounts.map((row) => (
                  <SelectItem key={String(row.account_id)} value={String(row.account_id)}>
                    {row.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0">
            <label className="sr-only" htmlFor="developer-console-project">
              Project
            </label>
            <Select
              disabled={busy || !account}
              value={project || "__none__"}
              onValueChange={(value) => {
                setProject(value === "__none__" ? "" : value);
                setSecret("");
                setRenameId("");
                setProjectName("");
                projectCreateId.current = null;
              }}
            >
              <SelectTrigger id="developer-console-project" className="bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Select project</SelectItem>
                {data?.projects
                  .filter((row) => row.account_id === account)
                  .map((row) => (
                    <SelectItem key={String(row.id)} value={String(row.id)}>
                      {row.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        </section>
      }
    >
      <section id="overview" hidden={section !== "overview"} className="scroll-mt-20 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Overview</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Build and manage your applications with Kova.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link to="/developers/console" search={{ section: "keys" }}>
                API keys
              </Link>
            </Button>
            <Button asChild>
              <Link to="/developers/console" search={{ section: "playground" }}>
                Open playground
              </Link>
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {(
            [
              ["Credit accounts", data?.accounts.length],
              ["Projects", data?.projects.length],
              [
                "API keys",
                data?.keys.filter(
                  (key) =>
                    !key.revoked_at &&
                    key.enabled === true &&
                    Date.parse(String(key.expires_at)) > Date.now(),
                ).length,
              ],
              ["Requests on current page", usageReady ? visibleUsage.length : undefined],
            ] as const
          ).map(([label, value]) => (
            <div
              key={label}
              className="min-w-0 rounded-[var(--kova-radius-card)] border border-border bg-background p-4"
            >
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{value ?? "—"}</p>
            </div>
          ))}
        </div>
        {selected && (
          <div className="space-y-2 rounded-lg border border-border p-4">
            <h2 className="font-semibold">Selected account</h2>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Available credit</dt>
                <dd>
                  {selected.available_amount} {selected.currency} minor units
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reserved credit</dt>
                <dd>
                  {selected.reserved_amount} {selected.currency} minor units
                </dd>
              </div>
            </dl>
            <Link
              to="/developers/console"
              search={{ section: "billing" }}
              className="inline-flex min-h-11 items-center underline text-sm"
            >
              View billing
            </Link>
          </div>
        )}
        <nav aria-label="Workspace shortcuts" className="flex flex-wrap gap-4 text-sm">
          {(
            [
              ["Projects", "projects"],
              ["Usage", "usage"],
              ["Request diagnostics", "logs"],
              ["Spending limits", "limits"],
            ] as const
          ).map(([label, target]) => (
            <Link
              key={target}
              to="/developers/console"
              search={{ section: target }}
              className="inline-flex min-h-11 items-center underline"
            >
              {label}
            </Link>
          ))}
        </nav>
      </section>
      {!isSignedIn ? (
        <SignInButton mode="modal">
          <Button>Sign in to continue</Button>
        </SignInButton>
      ) : (
        <>
          {error && (
            <p role="alert" className="text-destructive md:col-span-2">
              {error}
            </p>
          )}
          {data && data.accounts.length === 0 && section === "overview" && (
            <section className="min-w-0 rounded-xl border border-border p-4">
              <h2 className="font-semibold">Set up your developer workspace</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                You are already signed in to KovaGPT. Your developer credit account has not been
                created yet.
              </p>
              {data.workspaceV2 ? (
                <Button
                  disabled={busy}
                  className="mt-4"
                  onClick={() => setSetupAttempt((attempt) => attempt + 1)}
                >
                  {busy ? "Preparing workspace…" : "Retry workspace setup"}
                </Button>
              ) : (
                <Button
                  disabled={busy}
                  className="mt-4"
                  onClick={() =>
                    void mutate({
                      operation: "create_account",
                      name: "Personal workspace",
                      currency: "USD",
                    })
                  }
                >
                  Create workspace
                </Button>
              )}
            </section>
          )}
          {data && !data.enabled && (
            <p role="status" className="md:col-span-2">
              Paid API execution is not enabled. You can prepare your workspace and limits.
            </p>
          )}
          {section === "playground" && (
            <DeveloperPlayground
              key={userId + ":" + account + ":" + project}
              enabled={data?.enabled === true && Boolean(project)}
              keyIds={(data?.keys ?? [])
                .filter(
                  (key) =>
                    key.account_id === account &&
                    key.project_id === project &&
                    key.enabled === true &&
                    !key.revoked_at &&
                    Date.parse(String(key.expires_at)) > Date.now(),
                )
                .map((key) => String(key.id))}
            />
          )}
          {section === "mcp-connections" && project && (
            <DeveloperMcpConnectionsPanel
              key={userId + ":" + project}
              userId={userId}
              projectId={project}
            />
          )}
          {Object.hasOwn(developerResourceSections, section) && (
            <DeveloperResourcePanel
              key={userId + ":" + account + ":" + project + ":" + section}
              section={section as DeveloperResourceSection}
              enabled={
                data?.enabled === true &&
                Boolean(project) &&
                (section !== "mcp-connections" || data?.mcpReadEnabled === true)
              }
              keys={(data?.keys ?? [])
                .filter(
                  (key) =>
                    key.account_id === account &&
                    key.project_id === project &&
                    key.enabled === true &&
                    (section !== "mcp-connections" ||
                      (Array.isArray(key.capabilities) && key.capabilities.includes("mcp_read"))) &&
                    !key.revoked_at &&
                    Date.parse(String(key.expires_at)) > Date.now(),
                )
                .map((key) => ({ id: String(key.id), name: String(key.name) }))}
            />
          )}
          {section === "models" && (
            <DeveloperModelCatalog
              key={userId + ":" + account + ":" + project}
              enabled={data?.enabled === true && Boolean(project)}
              keys={(data?.keys ?? [])
                .filter(
                  (key) =>
                    key.project_id === project &&
                    key.enabled === true &&
                    !key.revoked_at &&
                    Date.parse(String(key.expires_at)) > Date.now(),
                )
                .map((key) => String(key.id))}
            />
          )}
          {section === "settings" && (
            <section className="min-w-0 space-y-6">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Settings</h1>
              <article className="space-y-3 border-b border-border pb-6">
                <h2 className="font-semibold">Account</h2>
                <p className="text-sm text-muted-foreground">
                  This workspace uses your existing KovaGPT sign-in. Manage your main account on
                  KovaGPT.
                </p>
                <Link
                  to="/"
                  search={{ settings: "profile" }}
                  className="inline-flex min-h-10 items-center text-sm underline"
                >
                  Manage KovaGPT profile
                </Link>
              </article>
              {data?.organizationSettings && account && (
                <article className="space-y-3 border-b border-border pb-6">
                  <h2 className="font-semibold">Organization</h2>
                  <p className="text-sm text-muted-foreground">
                    Change the selected organization's display name. Billing identity and
                    permissions are unchanged.
                  </p>
                  <form
                    key={
                      account +
                      ":" +
                      String(data.accounts.find((row) => row.account_id === account)?.name ?? "")
                    }
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void mutate({
                        operation: "rename_organization",
                        accountId: account,
                        name: new FormData(event.currentTarget).get("organizationName"),
                      });
                    }}
                  >
                    <label className="min-w-0 flex-1 space-y-1 text-sm">
                      Display name
                      <Input
                        name="organizationName"
                        required
                        maxLength={80}
                        defaultValue={String(
                          data.accounts.find((row) => row.account_id === account)?.name ?? "",
                        )}
                        disabled={busy}
                      />
                    </label>
                    <Button type="submit" disabled={busy}>
                      Save name
                    </Button>
                  </form>
                </article>
              )}
              {data?.archiveEnabled && account && (
                <article className="space-y-3 border-b border-border pb-6">
                  <h2 className="font-semibold">Organization lifecycle</h2>
                  <p className="text-sm text-muted-foreground">
                    Archiving retires all API keys and blocks new credentials, projects and
                    membership changes. Billing history and stored resources are preserved.
                    Restoration never reactivates retired keys.
                  </p>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      const archived = Boolean(
                        data.accounts.find((row) => row.account_id === account)?.archived_at,
                      );
                      if (
                        !archived &&
                        !window.confirm(
                          "Archive this organization and permanently revoke its API keys?",
                        )
                      )
                        return;
                      void mutate({
                        operation: "archive_workspace",
                        accountId: account,
                        archived: !archived,
                      });
                    }}
                  >
                    {data.accounts.find((row) => row.account_id === account)?.archived_at
                      ? "Restore organization"
                      : "Archive organization"}
                  </Button>
                </article>
              )}
              {account && (
                <DeveloperSecurityPanel
                  key={`${userId}:${account}:${project}`}
                  userId={userId}
                  account={account}
                  project={
                    data?.projects.some((row) => row.id === project && row.account_id === account)
                      ? project
                      : ""
                  }
                />
              )}
              <article className="space-y-3 border-b border-border pb-6">
                <h2 className="font-semibold">Spending and security</h2>
                <p className="text-sm text-muted-foreground">
                  Manage spending ceilings and scoped credentials.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link
                    to="/developers/console"
                    search={{ section: "limits" }}
                    className="inline-flex min-h-10 items-center text-sm underline"
                  >
                    Spending limits
                  </Link>
                  <Link
                    to="/developers/console"
                    search={{ section: "keys" }}
                    className="inline-flex min-h-10 items-center text-sm underline"
                  >
                    API keys
                  </Link>
                  <Link
                    to="/developers/connections"
                    className="inline-flex min-h-10 items-center text-sm underline"
                  >
                    MCP connections
                  </Link>
                </div>
              </article>
              {data?.workspaceV2 && (
                <article className="min-w-0 space-y-3 border-b border-border pb-6">
                  <h2 className="font-semibold">KovaGPT usage credits</h2>
                  <p className="text-sm text-muted-foreground">
                    Your preference is saved to your account. Consumer credit spending is not active
                    until the shared ledger integration is released.
                  </p>
                  <label className="flex min-w-0 items-start gap-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      checked={data.consumerCreditSharing === true}
                      disabled={busy}
                      className="mt-0.5 size-5 shrink-0"
                      onChange={(event) =>
                        void mutate({
                          operation: "set_credit_sharing",
                          enabled: event.target.checked,
                        })
                      }
                    />
                    <span className="min-w-0">
                      Allow purchased API credits to fund additional KovaGPT usage when available
                      (off by default).
                    </span>
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Included Pro API credits are excluded. This preference does not purchase credits
                    or enable auto-reload.
                  </p>
                </article>
              )}
              <article className="space-y-3 border-b border-border pb-6">
                <h2 className="font-semibold">Data sharing</h2>
                <p className="text-sm text-muted-foreground">
                  Kova does not offer free API tokens in exchange for training data. The planned Pro
                  monthly API allowance is not tied to data sharing.
                </p>
              </article>
            </section>
          )}
          {section === "projects" && (
            <DeveloperMembersPanel key={userId} userId={userId} account={account} />
          )}
          {section === "projects" && (
            <section className="min-w-0 space-y-5 border-b border-border pb-6">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Projects</h1>
              <p className="text-sm text-muted-foreground">
                Projects belong to your developer credit accounts.
              </p>
              {data?.projects.length ? (
                <ul className="divide-y divide-border">
                  {data.projects.map((row) => (
                    <li
                      key={String(row.id)}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <p className="font-medium">
                          {row.name}
                          {row.archived_at ? " (archived)" : ""}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {data.accounts.find((item) => item.account_id === row.account_id)?.name}
                        </p>
                      </div>
                      <div className="flex max-w-full flex-wrap gap-2">
                        <Button
                          variant="outline"
                          onClick={() => {
                            setAccount(String(row.account_id));
                            setProject(String(row.id));
                            setRenameId("");
                            setProjectName("");
                            projectCreateId.current = null;
                            setSecret("");
                            clearUsageFilters();
                          }}
                        >
                          Select project
                        </Button>
                        {data.archiveEnabled && (
                          <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              if (
                                !row.archived_at &&
                                !window.confirm(
                                  "Archive this project and permanently revoke its API keys?",
                                )
                              )
                                return;
                              void mutate({
                                operation: "archive_workspace",
                                accountId: row.account_id,
                                projectId: row.id,
                                archived: !row.archived_at,
                              });
                            }}
                          >
                            {row.archived_at ? "Restore project" : "Archive project"}
                          </Button>
                        )}
                        {data.workspaceV2 && (
                          <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              setAccount(String(row.account_id));
                              setProject(String(row.id));
                              setRenameId(String(row.id));
                              setProjectName(String(row.name));
                              projectCreateId.current = null;
                              clearUsageFilters();
                            }}
                          >
                            Rename
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {data ? "No projects yet." : "Loading projects…"}
                </p>
              )}
            </section>
          )}
          {section === "projects" && data?.workspaceV2 && account && (
            <form
              className="min-w-0 space-y-5 border-b border-border pb-6"
              onSubmit={(event) => {
                event.preventDefault();
                if (!projectCreateId.current) projectCreateId.current = crypto.randomUUID();
                void mutate({
                  operation: renameId ? "rename_project" : "create_project",
                  accountId: account,
                  projectId: renameId || projectCreateId.current,
                  name: projectName,
                });
              }}
            >
              <h2 className="font-semibold">{renameId ? "Rename project" : "Create project"}</h2>
              <label className="block space-y-1 text-sm">
                Project name
                <Input
                  required
                  maxLength={80}
                  value={projectName}
                  disabled={busy}
                  onChange={(event) => {
                    setProjectName(event.target.value);
                    projectCreateId.current = null;
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || !projectName.trim()}>
                  {renameId ? "Save name" : "Create project"}
                </Button>
                {renameId && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setRenameId("");
                      setProjectName("");
                      projectCreateId.current = null;
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )}
          <form
            hidden={section !== "projects"}
            className="min-w-0 space-y-5 border-b border-border pb-6"
            onSubmit={(event) => {
              event.preventDefault();
              void mutate({ operation: "create_account", name, currency });
            }}
          >
            <h2 className="text-lg font-semibold">Create a credit account</h2>
            <label className="block">
              Account name
              <Input
                required
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block">
              Billing currency (three-letter code)
              <Input
                required
                pattern="[A-Z]{3}"
                maxLength={3}
                value={currency}
                onChange={(event) => setCurrency(event.target.value.toUpperCase())}
                className={fieldClass}
              />
            </label>
            <Button disabled={busy} type="submit">
              Create empty account
            </Button>
          </form>
          <section
            id="keys"
            hidden={section !== "keys" && section !== "limits"}
            className="min-w-0 scroll-mt-20 space-y-6"
          >
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
              {section === "keys" ? "API keys" : "Spending limits"}
            </h1>
            {section === "keys" && data?.serviceAccountsEnabled && account && project && (
              <section className="space-y-3 border-b border-border pb-4">
                <h2 className="font-semibold">Service accounts</h2>
                <p className="text-sm text-muted-foreground">
                  Project-scoped machine identities use the same wallet, key scopes and spending
                  limits.
                </p>
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void mutate({
                      operation: "create_service",
                      accountId: account,
                      projectId: project,
                      name: new FormData(event.currentTarget).get("name"),
                    });
                  }}
                >
                  <label>
                    Service account name
                    <Input name="name" required maxLength={80} disabled={busy} />
                  </label>
                  <Button type="submit" disabled={busy}>
                    Create service account
                  </Button>
                </form>
                {data.serviceAccounts
                  ?.filter((row) => row.account_id === account && row.project_id === project)
                  .map((row) => (
                    <div key={String(row.id)} className="flex flex-wrap items-center gap-2">
                      <span>
                        {row.name} · {row.revoked_at ? "revoked" : "active"}
                      </span>
                      <Button
                        variant="outline"
                        disabled={busy || Boolean(row.revoked_at)}
                        onClick={() => {
                          if (window.confirm("Revoke this service account and all its keys?"))
                            void mutate({
                              operation: "revoke_service",
                              accountId: account,
                              serviceAccountId: row.id,
                            });
                        }}
                      >
                        Revoke all keys
                      </Button>
                    </div>
                  ))}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    try {
                      const response = await fetchWithTimeoutAuthenticated(
                        `/api/developer/console?serviceAudit=${encodeURIComponent(account)}`,
                        { headers: { "X-Kova-Expected-User": userId } },
                      );
                      const value = await response.json();
                      if (!response.ok)
                        throw new ErrordeveloperConsoleErrorText(
                          value,
                          "Could not load audit history.",
                        );
                      setServiceAudit({ account, events: value.events });
                    } catch (cause) {
                      setError(
                        cause instanceof Error ? cause.message : "Could not load audit history.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Load credential audit
                </Button>
                {serviceAudit?.account === account && (
                  <ul className="text-sm">
                    {serviceAudit.events.map((event, i) => (
                      <li key={i}>
                        {event.created_at} · {event.event_type} · {event.target_id}
                      </li>
                    ))}
                    {!serviceAudit.events.length && <li>No credential audit events.</li>}
                  </ul>
                )}
                <label>
                  Issue new key for
                  <select
                    className="block rounded-md bg-background p-2"
                    value={serviceAccountId}
                    onChange={(event) => setServiceAccountId(event.target.value)}
                  >
                    <option value="">Personal key</option>
                    {data.serviceAccounts
                      ?.filter(
                        (row) =>
                          row.account_id === account &&
                          row.project_id === project &&
                          !row.revoked_at,
                      )
                      .map((row) => (
                        <option key={String(row.id)} value={String(row.id)}>
                          {row.name}
                        </option>
                      ))}
                  </select>
                </label>
              </section>
            )}
            {section === "keys" && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Manage API keys for the selected account and project.
                </p>
                <label className="block text-sm">
                  New or rotated key lifetime (days)
                  <Input
                    type="number"
                    min={1}
                    max={89}
                    step={1}
                    value={lifetimeDays}
                    onChange={(event) => setLifetimeDays(event.target.value)}
                  />
                </label>
                <ul className="divide-y divide-border border-y border-border">
                  {data?.keys
                    .filter((row) => row.account_id === account)
                    .map((row) => (
                      <li
                        key={String(row.id)}
                        className="flex flex-wrap items-center justify-between gap-3 py-4"
                      >
                        <span>
                          {row.name} · …{row.secret_suffix} ·{" "}
                          {row.service_account_id ? "service account · " : ""}{" "}
                          {row.revoked_at
                            ? "revoked"
                            : `expires ${String(row.expires_at).slice(0, 10)}`}
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            disabled={busy || Boolean(row.revoked_at)}
                            variant="outline"
                            onClick={() =>
                              void mutate({
                                operation: "revoke_key",
                                accountId: account,
                                keyId: row.id,
                              })
                            }
                          >
                            Revoke
                          </Button>
                          <Button
                            disabled={busy || Boolean(row.revoked_at) || !project || !validLifetime}
                            variant="outline"
                            onClick={() =>
                              void mutate({
                                operation: "issue_key",
                                accountId: account,
                                projectId: row.service_account_id ? row.project_id : project,
                                serviceAccountId: row.service_account_id ?? null,
                                name: row.name,
                                scopes: row.service_account_id ? row.capabilities : scopes,
                                limits: limits(),
                                rotateKeyId: row.id,
                                lifetimeDays: Number(lifetimeDays),
                              })
                            }
                          >
                            Rotate
                          </Button>
                        </div>
                      </li>
                    ))}
                </ul>
                {!data?.keys.some((row) => row.account_id === account) && (
                  <p className="py-4 text-sm text-muted-foreground">No API keys yet.</p>
                )}
              </div>
            )}
            {secret && (
              <div role="status" className="space-y-3 rounded-lg border border-border p-4">
                <p>
                  Save this key in your server’s secret manager. It is shown once. Check its
                  expiration in the key list.
                </p>
                <Textarea readOnly aria-label="New API key" value={secret} className={fieldClass} />
                <Button onClick={() => setSecret("")}>Hide key</Button>
              </div>
            )}
            <details key={section} open={section === "limits" ? true : undefined}>
              <summary className="cursor-pointer rounded-full border border-border px-5 py-3 text-sm font-medium hover:bg-muted">
                {section === "keys" ? "Create API key" : "Configure spending limits"}
              </summary>
              <div className="mt-5 space-y-5">
                <p>
                  Enter spending limits in the account currency’s minor units. Organization,
                  project, and key limits all apply. Budget notifications, when enabled, are
                  delivered in-app at 80% or 100% of daily or monthly limits and at the concurrency
                  ceiling.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["Per request", requestLimit, setRequestLimit],
                    ["Per UTC day", daily, setDaily],
                    ["Per UTC month", monthly, setMonthly],
                    ["Concurrent requests", concurrent, setConcurrent],
                  ].map(([label, value, setter]) => (
                    <label key={String(label)} className="flex flex-col justify-end">
                      {String(label)}
                      <Input
                        className={fieldClass}
                        type="number"
                        required
                        min="0.00000001"
                        step="any"
                        value={String(value)}
                        onChange={(event) =>
                          (setter as (value: string) => void)(event.target.value)
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy || !account}
                    onClick={() =>
                      void mutate({
                        operation: "set_limits",
                        accountId: account,
                        scope: "organization",
                        limits: limits(),
                      })
                    }
                  >
                    Save organization limits
                  </Button>
                  <Button
                    disabled={busy || !project}
                    onClick={() =>
                      void mutate({
                        operation: "set_limits",
                        accountId: account,
                        scope: "project",
                        scopeId: project,
                        limits: limits(),
                      })
                    }
                  >
                    Save project limits
                  </Button>
                </div>
                <fieldset>
                  <legend>New key capabilities</legend>
                  {[
                    "chat",
                    "streaming",
                    "image_generation",
                    "embeddings",
                    "files",
                    "moderation",
                    "decisions",
                    "file_analysis",
                    "computer_use",
                    "cloud_browser",
                    "audio_transcription",
                    "audio_speech",
                    "realtime",
                    "audio_translation",
                    "mcp_read",
                  ]
                    .filter(
                      (scope) =>
                        (scope !== "moderation" || data?.moderationEnabled) &&
                        (scope !== "decisions" || data?.decisionsEnabled) &&
                        (scope !== "file_analysis" || data?.analysisEnabled) &&
                        (scope !== "computer_use" || data?.computerEnabled) &&
                        (scope !== "cloud_browser" || data?.browserEnabled) &&
                        (scope !== "audio_transcription" || data?.transcriptionEnabled) &&
                        (scope !== "audio_speech" || data?.speechEnabled) &&
                        (scope !== "realtime" || data?.realtimeEnabled) &&
                        (scope !== "audio_translation" || data?.translationEnabled) &&
                        (scope !== "mcp_read" || data?.mcpReadEnabled),
                    )
                    .map((scope) => (
                      <label key={scope} className="mr-5 inline-flex min-h-11 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={scopes.includes(scope)}
                          onChange={(event) =>
                            setScopes(
                              event.target.checked
                                ? [...scopes, scope]
                                : scopes.filter((item) => item !== scope),
                            )
                          }
                        />
                        {scope}
                      </label>
                    ))}
                </fieldset>
                <label className="block">
                  Key name
                  <Input
                    maxLength={80}
                    className={fieldClass}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <Button
                  disabled={busy || !project || !name.trim() || !validLifetime}
                  onClick={() =>
                    void mutate({
                      operation: "issue_key",
                      accountId: account,
                      projectId: project,
                      serviceAccountId: serviceAccountId || null,
                      lifetimeDays: Number(lifetimeDays),
                      name,
                      scopes,
                      limits: limits(),
                    })
                  }
                >
                  Create key with these limits
                </Button>
              </div>
            </details>
          </section>
          <section id="files" hidden={section !== "files"} className="scroll-mt-4 space-y-3">
            {section === "files" && project ? (
              <DeveloperFilesPanel
                key={`${userId}:${project}`}
                userId={userId}
                projectId={project}
                uploadKeys={(data?.keys ?? [])
                  .filter(
                    (key) =>
                      key.project_id === project &&
                      key.account_id === account &&
                      key.enabled === true &&
                      !key.revoked_at &&
                      Date.parse(String(key.expires_at)) > Date.now() &&
                      Array.isArray(key.capabilities) &&
                      key.capabilities.includes("files"),
                  )
                  .map((key) => ({ id: String(key.id), name: String(key.name) }))}
              />
            ) : (
              <div className="rounded-xl border p-5">
                <h2 className="text-lg font-semibold">Files</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Select a project in the top navigation to manage its files.
                </p>
              </div>
            )}
          </section>
          <section id="billing" hidden={section !== "billing"} className="scroll-mt-20 space-y-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Billing</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Manage prepaid API credits and payment history for the selected account.
              </p>
            </div>
            {selected?.suspended_at && (
              <p role="status" className="text-sm text-destructive">
                This credit account is suspended.
              </p>
            )}
            {section === "billing" && account ? (
              <>
                <DeveloperCreditWallet
                  key={`${userId}:${account}`}
                  userId={userId}
                  accountId={account}
                  revision={JSON.stringify(selected ?? null)}
                />
                <DeveloperFundingPanel
                  key={`${userId}:${account}`}
                  userId={userId}
                  accountId={account}
                  onBalanceChanged={load}
                />
              </>
            ) : (
              <div className="rounded-xl border p-5">
                <p className="mt-2 text-sm text-muted-foreground">
                  Select a credit account to manage API funding.
                </p>
              </div>
            )}
          </section>
          <section
            id="limits"
            hidden={section !== "limits"}
            className="min-w-0 scroll-mt-20 space-y-5"
          >
            <h2 className="text-lg font-semibold">Stored spending limits</h2>
            <div className="grid gap-2 md:hidden" aria-label="Mobile spending limits">
              {data?.limits.map((row) => (
                <article
                  key={`${row.account_id}:${row.scope_type}:${row.scope_id}`}
                  className="min-w-0 space-y-2 rounded-lg border border-border p-3"
                >
                  <p className="break-words text-sm font-medium">
                    {data.accounts.find((a) => a.account_id === row.account_id)?.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {row.scope_type} · {String(row.scope_id).slice(0, 8)}
                  </p>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    {(
                      [
                        ["Per request", row.request_limit],
                        ["Per day", row.daily_limit],
                        ["Per month", row.monthly_limit],
                        ["Concurrent", row.concurrent_limit],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="min-w-0">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="break-words font-medium tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
            <div className="hidden max-w-full min-w-0 overflow-x-auto md:block">
              <table className="w-full min-w-[520px] text-left text-sm [&_td]:p-2 [&_th]:whitespace-nowrap [&_th]:p-2">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Scope</th>
                    <th>Per request</th>
                    <th>Per day</th>
                    <th>Per month</th>
                    <th>Concurrent</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.limits.map((row) => (
                    <tr key={`${row.account_id}:${row.scope_type}:${row.scope_id}`}>
                      <td>{data.accounts.find((a) => a.account_id === row.account_id)?.name}</td>
                      <td>
                        {row.scope_type} · {String(row.scope_id).slice(0, 8)}
                      </td>
                      <td>{row.request_limit}</td>
                      <td>{row.daily_limit}</td>
                      <td>{row.monthly_limit}</td>
                      <td>{row.concurrent_limit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={limitsPage === 0 || busy}
                onClick={() => setLimitsPage((page) => Math.max(0, page - 1))}
              >
                Previous limits
              </Button>
              <span>Page {limitsPage + 1}</span>
              <Button
                variant="outline"
                disabled={!data?.limitsHasMore || busy}
                onClick={() => setLimitsPage((page) => page + 1)}
              >
                Next limits
              </Button>
            </div>
          </section>
          <section
            id="usage"
            hidden={section !== "usage" && section !== "costs" && section !== "logs"}
            className="min-w-0 scroll-mt-20 space-y-6"
          >
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
              {section === "logs" ? "Request logs" : section === "costs" ? "Costs" : "Usage"}
            </h1>
            <p className="text-sm text-muted-foreground">
              Filter your API request history. Page totals cover up to 100 records; generate a
              date-range summary to see all matching records within the supported range.
            </p>
            {section === "logs" && (
              <DeveloperRequestTrace
                key={userId + ":" + (trace ?? "search")}
                userId={userId}
                requestId={trace}
              />
            )}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-1 text-sm">
                <span>Model ID</span>
                <div className="flex min-w-0 flex-wrap gap-2 sm:flex-nowrap">
                  <Input
                    className="min-w-0 flex-1"
                    value={modelDraft}
                    onChange={(event) => setModelDraft(event.target.value)}
                    placeholder="All models"
                  />
                  <Button
                    variant="outline"
                    onClick={() => {
                      setModelFilter(modelDraft.trim());
                      setUsagePage(0);
                    }}
                  >
                    Apply
                  </Button>
                </div>
              </label>
              <label className="space-y-1 text-sm">
                <span>Service</span>
                <select
                  value={serviceFilter}
                  onChange={(event) => {
                    setServiceFilter(event.target.value);
                    setUsagePage(0);
                  }}
                  className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                >
                  <option value="">All services</option>
                  {[
                    "chat",
                    "streaming",
                    "image_generation",
                    "embeddings",
                    "files",
                    "moderation",
                    "decisions",
                    "file_analysis",
                    "computer_use",
                    "cloud_browser",
                    "audio_transcription",
                    "audio_speech",
                    "realtime",
                    "audio_translation",
                  ].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>Status</span>
                <select
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setUsagePage(0);
                  }}
                  className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                >
                  <option value="">All statuses</option>
                  {[
                    "reserved",
                    "dispatched",
                    "settled",
                    "uncertain",
                    "reconciliation_required",
                    "rejected",
                  ].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>Project</span>
                <select
                  value={usageProject}
                  onChange={(event) => {
                    setUsageProject(event.target.value);
                    setUsageKey("");
                    setUsagePage(0);
                  }}
                  className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                >
                  <option value="">All projects</option>
                  {data?.projects
                    .filter((row) => !account || row.account_id === account)
                    .map((row) => (
                      <option key={String(row.id)} value={String(row.id)}>
                        {row.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>API key</span>
                <select
                  value={usageKey}
                  onChange={(event) => {
                    setUsageKey(event.target.value);
                    setUsagePage(0);
                  }}
                  className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                >
                  <option value="">All keys (including revoked)</option>
                  {data?.keys
                    .filter(
                      (row) =>
                        (!account || row.account_id === account) &&
                        (!usageProject || row.project_id === usageProject),
                    )
                    .map((row) => (
                      <option key={String(row.id)} value={String(row.id)}>
                        {row.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>From (UTC)</span>
                <Input
                  type="date"
                  value={dateFilter}
                  max={endDateFilter || undefined}
                  onChange={(event) => {
                    setDateFilter(event.target.value);
                    setUsagePage(0);
                  }}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span>Through (UTC)</span>
                <Input
                  type="date"
                  value={endDateFilter}
                  min={dateFilter || undefined}
                  onChange={(event) => {
                    setEndDateFilter(event.target.value);
                    setUsagePage(0);
                  }}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              {[7, 30, 90].map((days) => (
                <Button
                  key={days}
                  variant="outline"
                  onClick={() => {
                    const today = new Date();
                    setEndDateFilter(today.toISOString().slice(0, 10));
                    today.setUTCDate(today.getUTCDate() - days + 1);
                    setDateFilter(today.toISOString().slice(0, 10));
                    setUsagePage(0);
                  }}
                >
                  Last {days} days
                </Button>
              ))}
              <Button variant="outline" onClick={clearUsageFilters}>
                Clear filters
              </Button>
              <Button
                variant="outline"
                disabled={!usageReady || !visibleUsage.length}
                onClick={() =>
                  downloadUsageCsv(visibleUsage, `kova-api-usage-page-${usagePage + 1}.csv`)
                }
              >
                Export current page
              </Button>
              <Button
                variant="outline"
                disabled={!dateFilter || !endDateFilter || dateFilter > endDateFilter || exportBusy}
                onClick={() => void exportRange()}
              >
                {exportBusy ? "Exporting…" : "Export date range"}
              </Button>
            </div>
            {exportError && (
              <p role="alert" className="text-sm text-destructive">
                {exportError}
              </p>
            )}
            {(section === "usage" || section === "costs") && (
              <section className="min-w-0 space-y-3 rounded-lg border border-border p-3 sm:p-4">
                <h2 className="font-semibold">Date-range analytics</h2>
                <p className="text-xs text-muted-foreground">
                  Choose dates (up to 93 days and 5,000 matching records). This is an observed usage
                  summary, not a financial ledger statement.
                </p>
                <Button
                  disabled={
                    !dateFilter || !endDateFilter || summaryBusy || dateFilter > endDateFilter
                  }
                  onClick={() => void loadSummary()}
                >
                  {summaryBusy ? "Calculating…" : "Calculate date-range analytics"}
                </Button>
                {summaryError && (
                  <p role="alert" className="text-sm text-destructive">
                    {summaryError}
                  </p>
                )}
                {currentSummary && (
                  <div className="min-w-0 space-y-3">
                    <p className="text-xs text-muted-foreground">
                      Read as of {new Date(currentSummary.readAt).toLocaleString()}
                    </p>
                    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                      <div className="min-w-0 rounded-[var(--kova-radius-card)] bg-muted/40 p-4">
                        <p className="text-xs text-muted-foreground">Matching requests</p>
                        <p className="text-2xl font-semibold tabular-nums">
                          {currentSummary.data.requests.toLocaleString()}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-[var(--kova-radius-card)] bg-muted/40 p-4">
                        <p className="text-xs text-muted-foreground">
                          Recorded final charges (minor units)
                        </p>
                        {currentSummary.data.charges.map((row) => (
                          <p key={row.currency} className="font-semibold tabular-nums">
                            {row.amount} {row.currency}
                          </p>
                        ))}
                        {!currentSummary.data.charges.length && <p>—</p>}
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {currentSummary.data.measuredRequests.toLocaleString()} requests with measured
                      tokens
                    </p>
                    <dl className="grid gap-2 sm:grid-cols-2">
                      {Object.entries(developerUsageDimensions).map(([key, label]) => {
                        const meter = currentSummary.data.dimensions?.[key];
                        return (
                          <div key={key} className="rounded-lg border p-3">
                            <dt className="text-xs text-muted-foreground">{label}</dt>
                            <dd className="tabular-nums">
                              {meter?.measured
                                ? meter.total.toLocaleString(undefined, {
                                    maximumFractionDigits: 3,
                                  })
                                : "Not measured"}
                            </dd>
                            {!!meter?.measured && (
                              <dd className="text-xs text-muted-foreground">
                                {meter.measured} measured requests
                              </dd>
                            )}
                          </div>
                        );
                      })}
                    </dl>
                    {(["days", "models", "services", "statuses"] as const).map((group) => {
                      const rows = currentSummary.data[group];
                      const max = Math.max(1, ...rows.map((row) => row.requests));
                      return (
                        <section
                          key={group}
                          className="min-w-0 space-y-2 rounded-lg border border-border p-3"
                        >
                          <h3 className="text-sm font-medium capitalize">{group}</h3>
                          <div className="max-h-72 space-y-2 overflow-auto">
                            {rows.map((row) => (
                              <div
                                key={row.label}
                                className="grid min-w-0 gap-1 border-b border-border/40 pb-2 text-xs last:border-0"
                              >
                                <div className="flex min-w-0 flex-wrap justify-between gap-1">
                                  <span className="min-w-0 break-all">{row.label}</span>
                                  <span className="tabular-nums">
                                    {row.requests.toLocaleString()} requests
                                  </span>
                                </div>
                                <div className="h-2 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full bg-foreground/70"
                                    style={{ width: `${(row.requests / max) * 100}%` }}
                                  />
                                </div>
                                <p className="text-muted-foreground">
                                  {Object.entries(developerUsageDimensions)
                                    .flatMap(([key, label]) => {
                                      const meter = row.dimensions?.[key];
                                      return meter?.measured
                                        ? [
                                            `${label}: ${meter.total.toLocaleString(undefined, { maximumFractionDigits: 3 })}`,
                                          ]
                                        : [];
                                    })
                                    .join(" · ") || "No measured usage"}
                                  {row.charges.length
                                    ? ` · ${row.charges.map((charge) => `${charge.amount} ${charge.currency} minor units`).join(" · ")}`
                                    : ""}
                                </p>
                              </div>
                            ))}
                            {!rows.length && (
                              <p className="text-xs text-muted-foreground">No matching requests.</p>
                            )}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
            {(section === "usage" || section === "costs") && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border p-4">
                  <p className="text-sm text-muted-foreground">Requests on this page</p>
                  <p className="text-2xl font-semibold tracking-tight sm:text-[28px]">
                    {usageReady ? visibleUsage.length : "—"}
                  </p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-sm text-muted-foreground">
                    Recorded final charges (minor units)
                  </p>
                  {settledByCurrency.size ? (
                    [...settledByCurrency].map(([currency, amount]) => (
                      <p key={currency} className="text-xl font-semibold tabular-nums">
                        {amount.toLocaleString(undefined, { maximumFractionDigits: 8 })} {currency}
                      </p>
                    ))
                  ) : (
                    <p className="text-sm text-muted-foreground">No final charges in this view.</p>
                  )}
                </div>
              </div>
            )}
            {section === "usage" && usageReady && (
              <section className="min-w-0 space-y-3 rounded-lg border border-border p-3">
                <h2 className="text-sm font-medium">Recorded token usage (current page)</h2>
                <p className="text-xs text-muted-foreground">
                  {measuredRequests} of {visibleUsage.length} requests have authoritative token
                  measurements. Cached tokens are separated from uncached input tokens.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["Uncached input", "input_tokens"],
                      ["Cached input", "cached_input_tokens"],
                      ["Image input", "image_input_tokens"],
                      ["Output", "output_tokens"],
                    ] as const
                  ).map(([label, field]) => (
                    <div key={field} className="min-w-0 rounded-md bg-muted/40 p-2.5">
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <p className="mt-1 text-lg font-semibold tabular-nums">
                        {measuredRequests ? tokenTotals[field].toLocaleString() : "—"}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {section === "usage" && usageReady && activity.length > 0 && (
              <section
                className="min-w-0 rounded-lg border border-border p-3"
                aria-label="Requests by UTC day, current page"
              >
                <h2 className="text-sm font-medium">Requests by day (current page)</h2>
                <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                  {activity.map(([day, count]) => (
                    <div
                      key={day}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs"
                    >
                      <span className="tabular-nums">{day}</span>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-foreground/70"
                          style={{ width: `${(count / peak) * 100}%` }}
                        />
                      </div>
                      <span className="tabular-nums">{count}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {!usageReady && !error && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading usage…
              </p>
            )}
            {usageReady && !visibleUsage.length && (
              <p className="text-sm text-muted-foreground">No matching API calls on this page.</p>
            )}
            <div className="grid gap-2 md:hidden" aria-label="Mobile request history">
              {visibleUsage.map((row) => (
                <article
                  key={String(row.id)}
                  className="min-w-0 space-y-2 rounded-lg border border-border p-3"
                >
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 break-all text-sm font-medium">{row.public_model}</p>
                    <span className="rounded-md bg-muted px-2 py-1 text-xs">
                      {row.settlement_state}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {row.capability} · {row.created_at}
                  </p>
                  <p className="text-sm tabular-nums">
                    {row.final_customer_charge ?? `Held: ${row.maximum_reserved_charge}`}{" "}
                    {row.currency} minor units
                  </p>
                  <Link
                    to="/developers/console"
                    search={{ section: "logs", trace: String(row.id) }}
                    className="inline-flex min-h-11 items-center underline text-sm"
                  >
                    Inspect request
                  </Link>
                </article>
              ))}
            </div>
            <div className="hidden max-w-full min-w-0 overflow-x-auto md:block">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr>
                    <th className="p-2">Model</th>
                    <th className="p-2">Service</th>
                    <th className="p-2">Time (UTC)</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Charge (minor units)</th>
                    <th className="p-2">Diagnostics</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleUsage.map((row) => (
                    <tr key={String(row.id)}>
                      <td className="p-2">{row.public_model}</td>
                      <td className="p-2">{row.capability}</td>
                      <td className="p-2">{row.created_at}</td>
                      <td className="p-2">{row.settlement_state}</td>
                      <td className="p-2">
                        {row.final_customer_charge ?? `Held: ${row.maximum_reserved_charge}`}{" "}
                        {row.currency}
                      </td>
                      <td className="p-2">
                        <Link
                          to="/developers/console"
                          search={{ section: "logs", trace: String(row.id) }}
                          className="inline-flex min-h-11 items-center underline"
                        >
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={usagePage === 0 || !usageReady}
                onClick={() => setUsagePage((page) => Math.max(0, page - 1))}
              >
                Previous
              </Button>
              <span className="text-sm">Page {usagePage + 1}</span>
              <Button
                variant="outline"
                disabled={!usageReady || !data?.usageHasMore || usagePage >= 10000}
                onClick={() => setUsagePage((page) => page + 1)}
              >
                Next
              </Button>
            </div>
          </section>
          <Link to="/developers/$docSlug" params={{ docSlug: "quickstart" }} className="underline">
            Read the API quickstart
          </Link>
        </>
      )}
    </DeveloperWorkspace>
  );
}
