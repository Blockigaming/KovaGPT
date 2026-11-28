import { Link } from "@tanstack/react-router";
import { Plug } from "lucide-react";
import { useComposerPluginConnections } from "@/components/ComposerPluginList";
import { MASTER_PLUGIN_REVIEW_CATALOG } from "@/lib/plugin-review-catalog";
import { CONNECTION_FLOWS, canReadConnection } from "@/integrations/connection-flows.mjs";
import { composerPluginConnection } from "@/lib/composer-plugin-usage.mjs";

export function SettingsConnectedConnections({
  ownerId,
  onNavigate,
}: {
  ownerId: string | null;
  onNavigate: () => void;
}) {
  const { accounts, snapshot } = useComposerPluginConnections(ownerId, Boolean(ownerId));
  const accountData = accounts.data;
  const connected = MASTER_PLUGIN_REVIEW_CATALOG.filter((entry) => {
    const id = entry.connector.id;
    if (["gmail", "google-drive", "google-calendar", "github"].includes(id)) {
      return composerPluginConnection(id, {
        userId: ownerId,
        authLoaded: Boolean(ownerId),
        snapshot,
      }).connected;
    }
    if (accounts.loading || accounts.error || !accountData) return false;
    const ids =
      id === "notion"
        ? [id, "notion-private"]
        : id === "ms-teams"
          ? [id, "ms-teams-messages"]
          : [id];
    return ids.some((key) => {
      const flow = CONNECTION_FLOWS[key];
      if (!flow) {
        return (
          ["oura", "whoop"].includes(key) &&
          accountData.configuredProviders.some((provider) => provider.id === key) &&
          accountData.accounts.some(
            (account) =>
              account.provider_id === key &&
              account.status === "connected" &&
              !account.deleted_at &&
              (!account.token_expires_at || Date.parse(account.token_expires_at) > Date.now()),
          )
        );
      }
      return (
        accountData.configuredProviders.some((provider) => provider.id === flow.provider) &&
        accountData.accounts.some((account) => canReadConnection(account, key))
      );
    });
  });
  const loading = accounts.loading || !snapshot || snapshot.loading;
  return (
    <section className="space-y-4">
      <h3 className="text-sm font-semibold">Connected connections</h3>
      {loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Checking connections…
        </p>
      )}
      {accounts.error && (
        <p role="alert" className="text-xs text-muted-foreground">
          Some connection statuses could not be verified.
        </p>
      )}
      {!loading && !connected.length && (
        <p className="text-sm text-muted-foreground">No verified connected connections.</p>
      )}
      <ul className="grid min-w-0 gap-2">
        {connected.map((entry) => (
          <li
            key={entry.connector.id}
            className="flex min-w-0 items-center gap-3 rounded-2xl bg-muted/40 p-3"
          >
            {entry.brandAsset.src ? (
              <img src={entry.brandAsset.src} alt="" className="h-8 w-8 shrink-0 object-contain" />
            ) : (
              <Plug aria-hidden="true" className="h-8 w-8 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{entry.connector.label}</div>
              <div className="text-xs text-muted-foreground">Verified &amp; Connected</div>
            </div>
            <Link
              to="/apps"
              search={{ plugin: entry.connector.id } as never}
              onClick={onNavigate}
              className="kova-settings-action-pill shrink-0 text-sm"
            >
              Manage
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/apps" onClick={onNavigate} className="kova-settings-action-pill text-sm">
        Open connections page
      </Link>
    </section>
  );
}
