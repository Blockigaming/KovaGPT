import { useEffect, useState, type MouseEvent } from "react";
import { ChevronRight, Plug, Plus, Search } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { connectorConnectFlow, type ConnectorItem } from "@/lib/connectors-catalog";
import { useTier } from "@/hooks/useTier";
import { useConnectedAccounts } from "@/hooks/use-connected-accounts";
import {
  CONNECTION_FLOWS,
  canReadConnection,
  readablePluginOperations,
} from "@/integrations/connection-flows.mjs";
import { getGoogleStatus } from "@/lib/google-client";
import { getGitHubChatReadAccess, getGitHubManagement } from "@/lib/github.functions";
import { MASTER_PLUGIN_REVIEW_CATALOG, PLUGIN_BRAND_ASSET_URLS } from "@/lib/plugin-review-catalog";
import {
  composerPluginConnection,
  rankConnectedComposerPlugins,
  type ComposerConnectionSnapshot,
  type ComposerSavedConversation,
} from "@/lib/composer-plugin-usage.mjs";

/** Inspection only: opening a plugin never grants access or executes an action. */
export function useComposerPluginConnections(userId: string | null, authLoaded: boolean) {
  const accounts = useConnectedAccounts(userId, authLoaded && Boolean(userId));
  const readGitHub = useServerFn(getGitHubManagement);
  const readGitHubAccess = useServerFn(getGitHubChatReadAccess);
  const [snapshot, setSnapshot] = useState<ComposerConnectionSnapshot | null>(null);
  useEffect(() => {
    if (!userId || !authLoaded) {
      setSnapshot(null);
      return;
    }
    let active = true;
    setSnapshot({ principal: userId, loading: true });
    void Promise.allSettled([getGoogleStatus(userId), readGitHub(), readGitHubAccess()]).then(
      ([google, github, access]) => {
        if (!active) return;
        setSnapshot({
          principal: userId,
          loading: false,
          google: google.status === "fulfilled" ? google.value : undefined,
          github: github.status === "fulfilled" ? github.value : undefined,
          githubReadAccess: access.status === "fulfilled" ? access.value?.readable : undefined,
        });
      },
    );
    return () => {
      active = false;
    };
  }, [userId, authLoaded, readGitHub, readGitHubAccess]);
  const plan = useTier();
  return { accounts, snapshot, paid: plan.status === "ready" && plan.tier !== "free" };
}

export function ComposerPluginList({
  userId,
  authLoaded,
  connections,
  onSelect,
  onNavigate,
  conversations,
  selectedPluginIds = [],
  onRequireSignIn,
  inline = false,
  navigationBlocked = false,
  browseLabel = "Connect plugins",
  showAvailable = false,
}: {
  userId: string | null;
  authLoaded: boolean;
  connections: ReturnType<typeof useComposerPluginConnections>;
  onSelect?: (plugin: { id: string; label: string }) => void;
  onNavigate: () => void;
  /** Only the current, principal-ready account’s saved conversations. */
  conversations: readonly ComposerSavedConversation[];
  /** Plugins currently attached to the draft as removable context tokens. */
  selectedPluginIds?: readonly string[];
  onRequireSignIn?: () => void;
  inline?: boolean;
  navigationBlocked?: boolean;
  browseLabel?: string;
  showAvailable?: boolean;
}) {
  const { accounts, snapshot, paid } = connections;
  const [pluginQuery, setPluginQuery] = useState("");
  const blockedNavigationTitle = "Finish or clear your current message before opening plugins.";
  const handleNavigate = (event: MouseEvent<HTMLAnchorElement>) => {
    if (navigationBlocked) {
      event.preventDefault();
      return;
    }
    onNavigate();
  };
  const normalizedQuery = pluginQuery.trim().toLocaleLowerCase();
  const plugins = MASTER_PLUGIN_REVIEW_CATALOG.map(({ connector }) => connector).filter(
    (plugin) =>
      connectorConnectFlow(plugin) !== null &&
      (normalizedQuery === "" || plugin.label.toLocaleLowerCase().includes(normalizedQuery)),
  );
  const connection = (id: string) => {
    if (!paid && (id === "gmail" || id === "google-docs"))
      return { connected: false, label: "Requires Plus or Pro", action: "Review" };
    if (Object.hasOwn(CONNECTION_FLOWS, id)) {
      const connected =
        authLoaded &&
        userId &&
        !accounts.loading &&
        !accounts.error &&
        readablePluginOperations(id).some(
          (operation) =>
            accounts.data?.configuredProviders.some(
              (provider) => provider.id === CONNECTION_FLOWS[operation].provider,
            ) && accounts.data.accounts.some((account) => canReadConnection(account, operation)),
        );
      return { connected: Boolean(connected), label: "Connected", action: "Review" };
    }
    return composerPluginConnection(id, { userId, authLoaded, snapshot });
  };
  const connected = rankConnectedComposerPlugins(
    authLoaded && userId ? conversations : [],
    plugins.filter((plugin) => connection(plugin.id).connected).map((plugin) => plugin.id),
  );

  const rowContent = (plugin: ConnectorItem) => (
    <>
      <img
        src={PLUGIN_BRAND_ASSET_URLS[plugin.id === "outlook-calendar" ? "outlook" : plugin.id]}
        className="kova-composer-plugin-logo"
        alt=""
      />
      <span>{plugin.label}</span>
      {inline ? (
        <small>{CONNECTION_FLOWS[plugin.id]?.description ?? plugin.description}</small>
      ) : null}
    </>
  );
  const row = (plugin: ConnectorItem) =>
    onSelect ? (
      <button
        key={plugin.id}
        type="button"
        className="kova-composer-plugin w-full text-left"
        aria-pressed={selectedPluginIds.includes(plugin.id)}
        onClick={() => onSelect({ id: plugin.id, label: plugin.label })}
      >
        {rowContent(plugin)}
      </button>
    ) : (
      <Link
        key={plugin.id}
        to="/apps"
        search={{ plugin: plugin.id }}
        preload={false}
        className="kova-composer-plugin"
        onClick={handleNavigate}
        aria-disabled={navigationBlocked || undefined}
        title={
          navigationBlocked
            ? blockedNavigationTitle
            : `Review ${plugin.label} connection and permissions`
        }
      >
        {rowContent(plugin)}
      </Link>
    );
  if (inline)
    return connected.length ? (
      <div className="kova-composer-plugins" aria-label="Your connected plugins">
        {connected.map(({ id }) => row(plugins.find((plugin) => plugin.id === id)!))}
      </div>
    ) : null;

  return (
    <section className="kova-composer-plugins" aria-label="Your connected plugins">
      <label className="kova-composer-menu-search">
        <Search aria-hidden="true" />
        <span className="sr-only">Search plugins</span>
        <input
          type="search"
          aria-label="Search plugins"
          placeholder="Search plugins…"
          value={pluginQuery}
          onChange={(event) => setPluginQuery(event.target.value)}
          className="w-full bg-transparent text-sm"
        />
      </label>
      <div className="kova-composer-plugin-list">
        {connected.length === 0 &&
        authLoaded &&
        (!userId || snapshot?.principal === userId) &&
        !snapshot?.loading &&
        !accounts.loading ? (
          <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
            {normalizedQuery ? "No matching connected plugins." : "No connected plugins."}
          </p>
        ) : null}
        {connected.map(({ id }) => row(plugins.find((plugin) => plugin.id === id)!))}
        {showAvailable &&
          userId &&
          plugins
            .filter((plugin) => !connected.some(({ id }) => id === plugin.id))
            .map((plugin) => (
              <Link
                key={plugin.id}
                to="/apps"
                search={{ plugin: plugin.id }}
                preload={false}
                className="kova-composer-plugin"
                onClick={handleNavigate}
                aria-disabled={navigationBlocked || undefined}
                aria-label={`Connect ${plugin.label} in plugins`}
              >
                {rowContent(plugin)}
                <Plus aria-hidden="true" className="ml-auto" />
              </Link>
            ))}
      </div>
      {userId ? (
        <Link
          to="/apps"
          preload={false}
          className="kova-composer-action"
          onClick={handleNavigate}
          aria-disabled={navigationBlocked || undefined}
          title={navigationBlocked ? blockedNavigationTitle : undefined}
        >
          <Plug aria-hidden="true" />
          <span>{browseLabel}</span>
          <ChevronRight aria-hidden="true" className="ml-auto" />
        </Link>
      ) : onRequireSignIn ? (
        <button
          type="button"
          className="kova-composer-action"
          onClick={onRequireSignIn}
          disabled={!authLoaded}
        >
          <Plug aria-hidden="true" /> Connect plugins
        </button>
      ) : null}
    </section>
  );
}
