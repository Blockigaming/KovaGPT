import { useEffect, useMemo, useState, type RefObject } from "react";
import {
  MessageCircle,
  Search,
  Settings,
  X,
  Folder,
  FileText,
  Image,
  Globe,
  Plug,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type Conversation } from "@/lib/chat-store";
import { searchConversations } from "@/lib/conversation-search";
import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";
import { useComposerPluginConnections } from "@/components/ComposerPluginList";
import {
  CONNECTION_FLOWS,
  canReadConnection,
  safeConnectionLink,
} from "@/integrations/connection-flows.mjs";
import { PLUGIN_BRAND_ASSET_URLS } from "@/lib/plugin-review-catalog";
import { DESKTOP_SEARCH_CONNECTORS, searchDesktopConnector } from "@/lib/desktop-search.functions";
import type { WorkspaceSearchItem } from "@/lib/workspace-search-policy.server.mjs";

const categories = ["All", "Chats", "Images", "Documents", "Pages", "Projects"] as const;
type Category = (typeof categories)[number];
type Source = {
  key: string;
  id: string;
  accountId: string;
  label: string;
  account?: string | null;
};
type Result = {
  key: string;
  title: string;
  snippet?: string;
  category: Category;
  href?: string;
  chatId?: string;
  source?: string;
};
function categoryFor(kind: string): Category {
  if (kind === "project") return "Projects";
  if (kind === "project_chat" || kind === "chat") return "Chats";
  if (kind === "image") return "Images";
  if (kind === "page" || kind === "website_draft") return "Pages";
  if (kind === "artifact" || kind === "file" || kind === "document" || kind === "project_file")
    return "Documents";
  return "All";
}
function iconFor(category: Category) {
  return category === "Chats"
    ? MessageCircle
    : category === "Projects"
      ? Folder
      : category === "Images"
        ? Image
        : category === "Pages"
          ? Globe
          : FileText;
}

export function DesktopChatSearch({
  owner,
  loaded,
  online,
  query,
  setQuery,
  inputRef,
  conversations,
  lastOpened,
  onSelect,
  onClose,
}: {
  owner: string | null;
  loaded: boolean;
  online: boolean;
  query: string;
  setQuery: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  conversations: Conversation[];
  lastOpened: string[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const searchConnector = useServerFn(searchDesktopConnector);
  const { accounts, snapshot } = useComposerPluginConnections(owner, loaded);
  const [category, setCategory] = useState<Category>("All");
  const [showSources, setShowSources] = useState(false);
  const [localEnabled, setLocalEnabled] = useState(true);
  const [enabled, setEnabled] = useState<string[]>([]);
  const sources = useMemo(() => {
    const list: Source[] = [];
    if (snapshot?.principal === owner && snapshot.google) {
      for (const account of snapshot.google.accounts ?? []) {
        if (!account.connected || account.state !== "connected") continue;
        if (account.has?.drive)
          list.push({
            key: "google-drive:" + account.id,
            id: "google-drive",
            accountId: account.id,
            label: "Google Drive",
            account: account.email,
          });
        if (account.has?.gmail)
          list.push({
            key: "gmail:" + account.id,
            id: "gmail",
            accountId: account.id,
            label: "Gmail",
            account: account.email,
          });
      }
    }
    if (!accounts.loading && !accounts.error && accounts.data) {
      for (const id of DESKTOP_SEARCH_CONNECTORS) {
        const flow = CONNECTION_FLOWS[id];
        if (!accounts.data.configuredProviders.some((p) => p.id === flow.provider)) continue;
        for (const account of accounts.data.accounts) {
          if (canReadConnection(account, id))
            list.push({
              key: id + ":" + account.id,
              id,
              accountId: account.id,
              label: flow.label,
              account: account.account_label,
            });
        }
      }
    }
    return list;
  }, [owner, snapshot, accounts.data, accounts.error, accounts.loading]);
  const normalized = query.trim();
  const selected = useMemo(
    () => sources.filter((source) => enabled.includes(source.key)),
    [sources, enabled],
  );
  const requestKey = JSON.stringify([owner, normalized, localEnabled, selected.map((s) => s.key)]);
  const [remote, setRemote] = useState<{ key: string; rows: Result[]; failures: number } | null>(
    null,
  );
  useEffect(() => {
    if (!owner || !online || normalized.length < 2 || (!localEnabled && !selected.length)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const post = async (path: string, body: object) => {
        const response = await fetchWithTimeoutAuthenticated(path, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Kova-Owner": owner },
          body: JSON.stringify(body),
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Search unavailable");
        return response.json();
      };
      const jobs: Promise<Result[]>[] = [];
      if (localEnabled)
        jobs.push(
          post("/api/workspace/search", {
            query: normalized.slice(0, 500),
            keywordOnly: true,
          }).then((data: { items: WorkspaceSearchItem[] }) =>
            data.items.map((item) => ({
              key: item.source_table + ":" + item.source_id,
              title: item.title,
              snippet: item.snippet,
              category: categoryFor(item.kind),
              href:
                item.href.startsWith("/") && !item.href.startsWith("//") ? item.href : undefined,
            })),
          ),
        );
      for (const source of selected) {
        const label = source.label;
        if (source.id === "google-drive")
          jobs.push(
            post("/api/google/drive", {
              action: "search",
              connectionId: source.accountId,
              query: normalized.slice(0, 300),
              maxResults: 10,
            }).then(
              (data: {
                files: { id: string; name: string; mimeType: string; webViewLink?: string }[];
              }) =>
                data.files.map((file) => ({
                  key: source.key + ":" + file.id,
                  title: file.name,
                  category: file.mimeType?.startsWith("image/") ? "Images" : "Documents",
                  href: safeConnectionLink(file.webViewLink) ?? undefined,
                  source: label,
                })),
            ),
          );
        else if (source.id === "gmail")
          jobs.push(
            post("/api/google/gmail", {
              action: "search",
              connectionId: source.accountId,
              query: normalized.slice(0, 300),
              maxResults: 10,
            }).then((data: { messages: { id: string; subject?: string; snippet?: string }[] }) =>
              data.messages.map((message) => ({
                key: source.key + ":" + message.id,
                title: message.subject || "(No subject)",
                snippet: message.snippet,
                category: "All",
                href:
                  "https://mail.google.com/mail/?authuser=" +
                  encodeURIComponent(source.account ?? "") +
                  "#all/" +
                  encodeURIComponent(message.id),
                source: label,
              })),
            ),
          );
        else
          jobs.push(
            searchConnector({
              data: {
                owner,
                accountId: source.accountId,
                connector: source.id as (typeof DESKTOP_SEARCH_CONNECTORS)[number],
                query: normalized.slice(0, 300),
              },
            }).then((data) =>
              data.results.map((item) => ({
                key: source.key + ":" + item.id,
                title: item.title,
                snippet: item.snippet,
                category:
                  source.id === "notion"
                    ? "Pages"
                    : ["box", "onedrive", "gamma"].includes(source.id)
                      ? "Documents"
                      : "All",
                href: safeConnectionLink(item.url) ?? undefined,
                source: label,
              })),
            ),
          );
      }
      void Promise.allSettled(jobs).then((results) => {
        if (controller.signal.aborted) return;
        setRemote({
          key: requestKey,
          rows: results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
          failures: results.filter((r) => r.status === "rejected").length,
        });
      });
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [owner, normalized, localEnabled, selected, requestKey, online, searchConnector]);
  const localRows: Result[] =
    owner && localEnabled && normalized
      ? searchConversations(conversations, normalized, { matchAny: true }).map(
          ({ conversation, snippet }) => ({
            key: conversation.id,
            title: conversation.title,
            chatId: conversation.id,
            snippet,
            category: "Chats",
          }),
        )
      : [];
  const current = remote?.key === requestKey ? remote : null;
  const rows = [...localRows, ...(current?.rows ?? [])].filter(
    (row) => category === "All" || category === row.category,
  );
  const pending = Boolean(
    owner && online && normalized.length >= 2 && (localEnabled || selected.length) && !current,
  );
  const opened = lastOpened
    .map((id) => conversations.find((chat) => chat.id === id))
    .filter((chat): chat is Conversation => Boolean(chat))
    .slice(0, 3);
  const recent = [...conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((chat) => !opened.some((item) => item.id === chat.id))
    .slice(0, 3);
  const chatRow = (chat: Conversation) => (
    <div key={chat.id} role="listitem">
      <button
        type="button"
        className="kova-desktop-search-row"
        aria-label={"Open chat " + chat.title}
        onClick={() => onSelect(chat.id)}
      >
        <MessageCircle aria-hidden="true" />
        <span>{chat.title}</span>
      </button>
    </div>
  );
  return (
    <>
      <div className="kova-desktop-search-field">
        <input
          ref={inputRef}
          type="search"
          aria-label="Search chats"
          placeholder="Search..."
          maxLength={500}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (!event.target.value.trim()) {
              setCategory("All");
              setShowSources(false);
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear chat search"
            onClick={() => {
              setQuery("");
              setCategory("All");
              setShowSources(false);
              inputRef.current?.focus();
            }}
          >
            Clear
          </button>
        )}
        <button
          type="button"
          className={query ? "kova-desktop-search-close is-divided" : "kova-desktop-search-close"}
          aria-label="Close chat search"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      {normalized && (
        <div className="kova-desktop-search-controls">
          <div className="kova-desktop-search-tabs" aria-label="Search categories">
            {categories.map((item) => (
              <button
                type="button"
                key={item}
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="kova-desktop-search-settings"
            aria-label="Search sources"
            aria-expanded={showSources}
            onClick={() => setShowSources(!showSources)}
          >
            <Settings aria-hidden="true" />
          </button>
          {showSources && (
            <div className="kova-desktop-search-sources" aria-label="Sources">
              <h2>Sources</h2>
              <button
                type="button"
                role="switch"
                aria-checked={localEnabled}
                onClick={() => setLocalEnabled(!localEnabled)}
              >
                <span>KovaGPT</span>
                <i aria-hidden="true" />
              </button>
              {sources.map((source) => (
                <button
                  key={source.key}
                  type="button"
                  role="switch"
                  aria-checked={enabled.includes(source.key)}
                  onClick={() =>
                    setEnabled((previous) =>
                      previous.includes(source.key)
                        ? previous.filter((key) => key !== source.key)
                        : [...previous, source.key],
                    )
                  }
                >
                  {PLUGIN_BRAND_ASSET_URLS[source.id] ? (
                    <img src={PLUGIN_BRAND_ASSET_URLS[source.id]} alt="" />
                  ) : (
                    <Plug aria-hidden="true" />
                  )}
                  <span>
                    {source.label}
                    {source.account ? " · " + source.account : ""}
                  </span>
                  <i aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="kova-desktop-search-results" aria-live="polite">
        {!loaded ? (
          <p>Loading chat history…</p>
        ) : !owner ? (
          <p>Log in to search saved chats.</p>
        ) : !normalized ? (
          <div role="list" aria-label="Chat search results">
            {opened.length > 0 && (
              <section role="group" aria-label="Last opened">
                <h2>Last opened</h2>
                {opened.map(chatRow)}
              </section>
            )}
            <section role="group" aria-label="Recent chats">
              <h2>Recent chats</h2>
              {recent.length ? recent.map(chatRow) : <p>No recent chats.</p>}
            </section>
          </div>
        ) : (
          <>
            {rows.map((row) => {
              const Icon = iconFor(row.category);
              const content = (
                <>
                  <Icon aria-hidden="true" />
                  <span>
                    <strong>{row.title}</strong>
                    {row.snippet && <small>{row.snippet}</small>}
                    {row.source && <small>{row.source}</small>}
                  </span>
                </>
              );
              if (row.href?.startsWith("https://"))
                return (
                  <a
                    key={row.key}
                    className="kova-desktop-search-row"
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {content}
                  </a>
                );
              if (row.chatId || row.href)
                return (
                  <button
                    type="button"
                    key={row.key}
                    className="kova-desktop-search-row"
                    aria-label={row.chatId ? "Open chat " + row.title : row.title}
                    onClick={() => {
                      if (row.chatId) onSelect(row.chatId);
                      else if (row.href) {
                        onClose();
                        void navigate({ to: row.href as never });
                      }
                    }}
                  >
                    {content}
                  </button>
                );
              return (
                <div key={row.key} className="kova-desktop-search-row">
                  {content}
                </div>
              );
            })}
            {!rows.length && (
              <div className="kova-desktop-search-empty" role="status">
                <Search aria-hidden="true" />
                {pending ? "Searching..." : current?.failures ? "Search unavailable" : "No results"}
              </div>
            )}
            {!!rows.length && pending && <p>Searching connected sources…</p>}
            {!!current?.failures && !!rows.length && <p>Some sources could not be searched.</p>}
            {!online && <p>Offline. Searching chats on this device.</p>}
          </>
        )}
      </div>
    </>
  );
}
